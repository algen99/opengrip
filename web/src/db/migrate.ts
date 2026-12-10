// Creating the database, or bringing one up to date (a restored backup), and checking a backup file before it replaces
// the current one. Shared by the database worker and the tests.
import type { Database } from "@sqlite.org/sqlite-wasm";
import schema from "./schema.sql?raw";
import weighin from "./weighin.sql?raw";

/** OpenGrip's databases are marked "OGW1" (0x4F475731). */
export const APPLICATION_ID = 0x4f475731;

const tableNames = (db: Database) =>
  new Set(db.selectValues("SELECT name FROM sqlite_master WHERE type='table'") as string[]);

/** Every table and index of schema.sql, created only where missing; each step does nothing the second time. Run inside
 *  one transaction. */
export function migrate(db: Database, token: () => string): void {
  db.transaction(() => {
    db.exec(schema.replace(/CREATE TABLE /g, "CREATE TABLE IF NOT EXISTS ").replace(/CREATE UNIQUE INDEX /g, "CREATE UNIQUE INDEX IF NOT EXISTS "));
    // WeighIn's tables: not in Production while WeighIn is previews only.
    if (__VARIANT__ !== "production") db.exec(weighin);
    db.exec("INSERT OR IGNORE INTO curve_settings VALUES (1, 0, '', 30)");
    db.exec({ sql: "INSERT OR IGNORE INTO curve_timer VALUES (1, ?, NULL)", bind: [token()] });
    db.exec(`PRAGMA application_id = ${APPLICATION_ID}`);
    db.exec("PRAGMA user_version = 1");
  });
}

/** Why a file cannot be restored, or null when it is an OpenGrip database. */
export function refusal(db: Database): string | null {
  let check: unknown;
  try {
    check = db.selectValue("PRAGMA quick_check");
  } catch (error) {
    return `it is not a database file (${(error as Error).message})`;
  }
  if (check !== "ok") return `the database is damaged (${String(check)})`;
  const id = Number(db.selectValue("PRAGMA application_id"));
  const names = tableNames(db);
  if (id !== APPLICATION_ID || !names.has("sessions") || !names.has("preferences")) return "it is a database, but not one from OpenGrip";
  return null;
}

/** Every table's rows (with rowid) and the sessions' AUTOINCREMENT counter: what the page keeps in memory. */
export function readAll(db: Database): { tables: Record<string, Record<string, unknown>[]>; sequence: number } {
  const tables: Record<string, Record<string, unknown>[]> = {};
  for (const name of db.selectValues("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'") as string[]) {
    tables[name] = db.selectObjects(`SELECT rowid AS _rowid, * FROM "${name}" ORDER BY rowid`);
  }
  const sequence = Number(db.selectValue("SELECT seq FROM sqlite_sequence WHERE name='sessions'") ?? 0);
  return { tables, sequence };
}
