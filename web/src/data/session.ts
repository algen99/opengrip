// A recorded session (one row of the sessions table) and the CSV import's reading and checks.
import { fromIsoformat, utcIsoformat } from "./isodate";
import { readDicts } from "./csv";
import { parseNumber, parseWhole, secondsText, quotedText } from "./format";

export const FIELDS = ["session_number", "date_time", "side", "gripper", "reps", "rest", "weight", "max_hold"] as const;
export const EXTRA_FIELDS = ["rep1", "mode", "rep_times", "run_id"] as const;
export const LB_PER_KG = 2.2046226218487757;

export const MODE_LABELS: Record<string, string> = {
  normal: "Normal", early_stop: "Ended early", curve_fresh: "Curve convolution first hold",
  curve_tired: "Curve convolution later hold", sick_day: "Sick Day", nuclear: "Nuclear mode",
  bodyweight: "Bodyweight training", probe: "Damage probe", rir: "Reps in reserve", extra: "Extra session",
};

export type Session = {
  session_number: number;
  date_time: string; // UTC, "YYYY-MM-DDTHH:MM:SS.ffffff+00:00"
  side: string; // left, right or both
  gripper: string;
  reps: number;
  rest: number;
  weight: number; // lb
  max_hold: number; // s
  rep1: number | null; // s; null = unknown
  mode: string;
  rep_times: string; // comma-joined seconds
  run_id: string;
};

/** A stored session with its record id. */
export type Record_ = { id: number; session: Session };

export const firstHold = (s: Session): number | null => (s.reps === 1 ? s.max_hold : s.rep1);
/** The hold the fit uses. */
export const duration = (s: Session): number => firstHold(s) ?? s.max_hold;
/** Enters the fit as a full observation. */
export const eligible = (s: Session): boolean => (s.mode ? ["normal", "early_stop", "curve_fresh"].includes(s.mode) : s.reps > 1);
export const countsForPlan = (s: Session): boolean => eligible(s) || ["sick_day", "nuclear", "bodyweight", "extra"].includes(s.mode);
export const modeLabel = (s: Session): string => MODE_LABELS[s.mode] ?? (s.mode || "Unclassified");

const INVALID = "invalid session values (side is left, right or both, reps at least 1, rest 0 or more, " +
  "weight and holds above 0, the first hold no longer than max_hold)";

/** A required text field of a row; a short row leaves it missing, refused with a plain message. */
function need(values: Record<string, string | undefined>, name: string): string {
  const value = values[name];
  if (value === undefined) throw new Error(`${name} is missing`);
  return value;
}

/** The sessions of an imported CSV text: every row checked, in a fixed order; any error names the line. */
export function parseSessions(text: string, name: string): Session[] {
  const { fieldnames, rows } = readDicts(text);
  if (!FIELDS.every((f) => fieldnames.includes(f))) {
    throw new Error(`${name} is missing session columns: it needs ${FIELDS.join(", ")}`);
  }
  return rows.map(({ values, line }) => {
    try {
      const when = fromIsoformat(need(values, "date_time"));
      if (!when.offset) throw new Error("date_time requires a timezone");
      const repTimes = (values.rep_times ?? "").split(",").filter((t) => t).map(parseNumber);
      const rep1 = values.rep1 ? parseNumber(values.rep1) : (repTimes.length ? repTimes[0] : null);
      const rawMode = (values.mode ?? "").trim().toLowerCase();
      const session: Session = {
        session_number: parseWhole(need(values, "session_number")),
        date_time: utcIsoformat(when.micros),
        side: need(values, "side").trim().toLowerCase(),
        gripper: need(values, "gripper").trim().toLowerCase(),
        reps: parseWhole(need(values, "reps")),
        rest: parseWhole(need(values, "rest")),
        weight: parseNumber(need(values, "weight")),
        max_hold: parseNumber(need(values, "max_hold")),
        rep1,
        mode: rawMode,
        rep_times: repTimes.map(secondsText).join(","),
        run_id: (values.run_id ?? "").trim(),
      };
      const positive = (x: number) => Number.isFinite(x) && x > 0;
      if (!session.gripper || !["left", "right", "both"].includes(session.side) || session.session_number < 0
          || session.reps < 1 || session.rest < 0
          || ![session.weight, session.max_hold, duration(session)].every(positive) || duration(session) > session.max_hold
          || (session.reps === 1 && rep1 !== null && rep1 !== session.max_hold)) throw new Error(INVALID);
      if (session.max_hold > 3600) throw new Error("a hold longer than an hour");
      if (session.mode && !(session.mode in MODE_LABELS)) {
        throw new Error(`unknown mode ${quotedText(session.mode)}; the import guide lists the modes`);
      }
      if (repTimes.length && (repTimes.length !== session.reps || repTimes[0] !== rep1
          || Math.max(...repTimes) !== session.max_hold || !repTimes.every(positive))) {
        throw new Error("rep_times must agree with reps, rep1 and max_hold");
      }
      return session;
    } catch (error) {
      throw new Error(`${name}, line ${line}: ${(error as Error).message}`);
    }
  });
}
