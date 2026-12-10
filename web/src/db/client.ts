// The page's side of the database worker: one request, one reply, matched by id. Every batch of changes is noted in
// the browser's storage before it is sent, and forgotten once the database has committed it: a page closed or
// reloaded before then has it written at the next start (worker.Batch).
import type { Batch, Opened, Reply, Request } from "./worker";

const JOURNAL = "opengrip-journal";
function journal(): Batch[] {
  try { return JSON.parse(localStorage.getItem(JOURNAL) ?? "[]") as Batch[]; } catch { return []; }
}
function keep(batches: Batch[]): void {
  try {
    if (batches.length) localStorage.setItem(JOURNAL, JSON.stringify(batches));
    else localStorage.removeItem(JOURNAL);
  } catch { /* storage unavailable: the batch is only in flight */ }
}

export type { Opened };
type Ask = Request extends infer R ? (R extends { id: number } ? Omit<R, "id"> : never) : never;

export class Database {
  private worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
  private next = 1;
  private seq = 0;
  private waiting = new Map<number, (reply: Reply) => void>();

  constructor() {
    this.worker.onmessage = (event: MessageEvent<Reply>) => {
      this.waiting.get(event.data.id)?.(event.data);
      this.waiting.delete(event.data.id);
    };
  }

  private async ask(request: Ask, transfer: Transferable[] = []): Promise<Extract<Reply, { ok: true }>> {
    const id = this.next++;
    const reply = await new Promise<Reply>((resolve) => {
      this.waiting.set(id, resolve);
      this.worker.postMessage({ ...request, id }, transfer);
    });
    if (!reply.ok) throw Object.assign(new Error(reply.error), { busy: reply.busy });
    return reply;
  }

  /** Open (creating or updating the tables) and read every table, once. */
  async open(): Promise<Opened> {
    const pending = journal();
    const opened = (await this.ask({ type: "open", journal: pending })).opened!;
    this.started(opened);
    return opened;
  }

  /** The database as opened, restored or emptied: every batch noted before is in it (or belongs to the replaced one). */
  private started(opened: Opened): void {
    this.seq = Math.max(opened.seq, ...journal().map((b) => b.seq), 0);
    keep([]);
  }

  /** Write a batch of changes in one transaction. */
  async write(statements: [string, unknown[]][]): Promise<void> {
    if (!statements.length) return;
    const seq = ++this.seq;
    keep([...journal(), { seq, statements }]);
    await this.ask({ type: "write", seq, statements });
    keep(journal().filter((b) => b.seq > seq));
  }

  /** Replace everything with a backup file (checked first); returns the restored tables. */
  async restore(bytes: Uint8Array, name: string): Promise<Opened> {
    const opened = (await this.ask({ type: "restore", bytes, name }, [bytes.buffer])).opened!;
    this.started(opened);
    return opened;
  }

  /** The whole database file, for a backup download. */
  async exportFile(): Promise<Uint8Array> {
    return (await this.ask({ type: "export" })).bytes!;
  }

  /** Start over with an empty database. */
  async reset(): Promise<Opened> {
    const opened = (await this.ask({ type: "reset" })).opened!;
    this.started(opened);
    return opened;
  }
}
