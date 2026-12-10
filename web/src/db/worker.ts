// The database, in a worker so the page never waits for it: SQLite (WebAssembly) on the browser's private file
// system (OPFS), through the "opfs-sahpool" storage, which needs no special server headers. The page reads everything
// once at start ("open") and afterwards only sends changes ("write"), each batch in one transaction.
import sqlite3InitModule, { type Database } from "@sqlite.org/sqlite-wasm";
import type { Session } from "../data/session";
import { workoutsOf } from "../data/store";
import { migrate, readAll, refusal } from "./migrate";

export type Row = Record<string, unknown>;
export type Request =
  | { id: number; type: "open"; journal: Batch[] }
  | { id: number; type: "write"; seq: number; statements: [sql: string, params: unknown[]][] }
  | { id: number; type: "restore"; bytes: Uint8Array; name: string }
  | { id: number; type: "export" }
  | { id: number; type: "reset" };
export type Opened = { fresh: boolean; tables: Record<string, Row[]>; sequence: number; seq: number };
/** A batch of changes, numbered: the page notes it in the browser's storage before sending it, and the database
 *  records the number of the last batch it committed, so a batch the page could not finish writing is written at the
 *  next start, once. */
export type Batch = { seq: number; statements: [sql: string, params: unknown[]][] };
export type Reply =
  | { id: number; ok: true; opened?: Opened; bytes?: Uint8Array }
  | { id: number; ok: false; error: string; busy?: boolean };

const FILE = "/opengrip.sqlite3";
const CHECK = "/restore-check.sqlite3";
type Pool = Awaited<ReturnType<Awaited<ReturnType<typeof sqlite3InitModule>>["installOpfsSAHPoolVfs"]>>;
let pool: Pool | null = null;
let db: Database | null = null;
const token = () => crypto.randomUUID();
/** The storage's refusal while another page holds the database. */
const BUSY = /SAH|access handle|no ?modification ?allowed/i;

/** Check a database file in a scratch copy; returns null when it can replace the current one. */
function checkFile(bytes: Uint8Array): string | null {
  try {
    pool!.importDb(CHECK, bytes); // the storage itself refuses a file without SQLite's header
  } catch (error) {
    return `it is not a database file (${(error as Error).message})`;
  }
  const check = new pool!.OpfsSAHPoolDb(CHECK);
  try {
    const why = refusal(check);
    if (why) return why;
    migrate(check, token);
    const { tables } = readAll(check);
    // Curve convolution runs must be consistent, or the app could not group them.
    const records = (tables.sessions ?? []).map((row) => ({ id: Number(row.id), session: row as never as Session }))
      .sort((a, b) => (a.session.date_time < b.session.date_time ? -1 : a.session.date_time > b.session.date_time ? 1 : a.id - b.id));
    workoutsOf(records);
    return null;
  } catch (error) {
    return (error as Error).message;
  } finally {
    check.close();
    pool!.unlink(CHECK);
  }
}

async function open(journal: Batch[]): Promise<Opened> {
  const sqlite3 = await sqlite3InitModule();
  // Only one tab at a time can hold the pool: a second one fails here and the page says so. A page just reloaded or
  // replaced can find the previous one still letting go of it, so it tries again for up to 3 s first.
  for (let waited = 0; ; waited += 150) {
    try {
      // forceReinitIfPreviouslyFailed: in the library (its types leave it out), so a failed try is not kept.
      pool = await sqlite3.installOpfsSAHPoolVfs({ name: "opengrip", forceReinitIfPreviouslyFailed: true } as { name: string });
      break;
    } catch (error) {
      if (waited >= 3000 || !BUSY.test(String((error as Error).message ?? error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
  const fresh = !pool.getFileNames().includes(FILE);
  db = new pool.OpfsSAHPoolDb(FILE);
  migrate(db, token); // a new file gets every table; an older one is brought up to date
  const done = committed();
  for (const batch of journal.filter((b) => b.seq > done).sort((a, b) => a.seq - b.seq)) write(batch.statements, batch.seq);
  return { fresh, ...readAll(db), seq: committed() };
}

/** The number of the last batch of changes committed (app_journal, one row; 0 for a database without it). */
function committed(): number {
  db!.exec("CREATE TABLE IF NOT EXISTS app_journal (id INTEGER PRIMARY KEY CHECK(id=1), seq INTEGER NOT NULL)");
  return Number(db!.selectValue("SELECT seq FROM app_journal") ?? 0);
}

function write(statements: [string, unknown[]][], seq: number): void {
  if (!db) throw new Error("The database is not open.");
  const handle = db;
  handle.transaction(() => {
    for (const [sql, params] of statements) handle.exec({ sql, bind: params as never });
    handle.exec({ sql: "INSERT OR REPLACE INTO app_journal VALUES (1, ?)", bind: [seq] });
  });
}

/** Replace the database with a backup file, after checking it; the current records stay as they are otherwise. */
function restore(bytes: Uint8Array, name: string): Opened {
  const hint = /\.csv$/i.test(name) ? " This is a CSV file: choose the OpenGrip-backup-….sqlite3 file." : "";
  if (!bytes.length) {
    throw new Error(`"${name}" arrived empty: the browser could not read it. Choose it again, from the Files app or the ` +
                    "Downloads folder. Your current records are intact.");
  }
  const why = checkFile(bytes);
  if (why) throw new Error(`"${name}" (${bytes.length} bytes) could not be restored: ${why}.${hint} Your current records are intact.`);
  db!.close();
  pool!.importDb(FILE, bytes);
  db = new pool!.OpfsSAHPoolDb(FILE);
  migrate(db, token);
  return { fresh: false, ...readAll(db), seq: committed() };
}

/** Start over with an empty database (the "ref" preview's Reload reference data). */
function reset(): Opened {
  db!.close();
  pool!.unlink(FILE);
  db = new pool!.OpfsSAHPoolDb(FILE);
  migrate(db, token);
  return { fresh: true, ...readAll(db), seq: committed() };
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const request = event.data;
  try {
    let reply: Reply = { id: request.id, ok: true };
    if (request.type === "open") reply.opened = await open(request.journal);
    else if (request.type === "write") write(request.statements, request.seq);
    else if (request.type === "restore") reply.opened = restore(request.bytes, request.name);
    else if (request.type === "export") reply = { id: request.id, ok: true, bytes: pool!.exportFile(FILE) };
    else if (request.type === "reset") reply.opened = reset();
    postMessage(reply);
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error);
    postMessage({ id: request.id, ok: false, error: text, busy: request.type === "open" && BUSY.test(text) } satisfies Reply);
  }
};
