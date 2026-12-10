// CSV in the "excel" dialect, as imports are read and exports written: comma, '"' quoting with doubled quotes,
// minimal quoting, "\r\n" after every row.

export type CsvRow = { fields: string[]; line: number }; // line = physical lines read up to the end of the row

/** The rows of a CSV text: lines end after "\n" ("\r\n" stays one line; a lone "\r" ends a record but not a line).
 *  A quoted field may run over several lines. Not strict: after a closing quote, further characters up to the comma
 *  join the field. */
export function readCsv(text: string): CsvRow[] {
  const rows: CsvRow[] = [];
  let fields: string[] = [], field = "", state: "start" | "plain" | "quoted" | "quote" = "start";
  let line = 0, i = 0, started = false;
  const endField = () => { fields.push(field); field = ""; state = "start"; };
  const endRow = () => {
    if (started) {
      endField();
      rows.push({ fields, line });
    } else rows.push({ fields: [], line }); // a blank line: an empty row (readDicts skips it)
    fields = []; field = ""; state = "start"; started = false;
  };
  while (i < text.length) {
    const c = text[i];
    if (c === "\n" || c === "\r") {
      const crlf = c === "\r" && text[i + 1] === "\n";
      const width = crlf ? 2 : 1;
      if (c === "\n" || crlf) line++;
      if (state === "quoted") { field += text.slice(i, i + width); i += width; continue; }
      endRow();
      i += width;
      continue;
    }
    started = true;
    if (state === "start") {
      if (c === '"') state = "quoted";
      else if (c === ",") endField();
      else { field += c; state = "plain"; }
    } else if (state === "plain") {
      if (c === ",") endField();
      else field += c;
    } else if (state === "quoted") {
      if (c === '"') state = "quote";
      else field += c;
    } else if (state === "quote") {
      if (c === '"') { field += '"'; state = "quoted"; }
      else if (c === ",") endField();
      else { field += c; state = "plain"; }
    }
    i++;
  }
  if (started) {
    line++; // the last line, without a final newline, is still a line read
    endField();
    rows.push({ fields, line });
  }
  return rows;
}

/** Rows as records: the first row names the columns; rows without any field are skipped; a short row leaves the
 *  missing columns undefined, extra fields are ignored. */
export function readDicts(text: string): { fieldnames: string[]; rows: { values: Record<string, string | undefined>; line: number }[] } {
  const all = readCsv(text);
  const fieldnames = all[0]?.fields ?? [];
  const rows = all.slice(1).filter((r) => r.fields.length > 0).map((r) => ({
    values: Object.fromEntries(fieldnames.map((name, k) => [name, r.fields[k]])),
    line: r.line,
  }));
  return { fieldnames, rows };
}

/** Minimal quoting: a field is quoted when it holds a comma, a quote or a line break. */
function quote(field: string): string {
  return /[",\r\n]/.test(field) ? `"${field.replaceAll('"', '""')}"` : field;
}

export function writeCsv(rows: string[][]): string {
  return rows.map((row) => (row.length === 1 && row[0] === "" ? '""' : row.map(quote).join(",")) + "\r\n").join("");
}
