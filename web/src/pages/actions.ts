// What a page can ask the app shell to do: show an address, or send a form.
import type { Forecast, Params } from "../app/app";
import type { Plotted } from "../app/recap";

export type Actions = {
  /** A session form (data-swap="follow"): the action, then the address it leads to, in place of this one. */
  follow(event: SubmitEvent): void;
  /** A mode switch (data-swap): the action, then this page again. */
  swap(event: SubmitEvent): void;
  /** A plain form: the action, then the address it leads to. */
  submit(event: SubmitEvent): void;
  /** This page drawn again (a countdown that ran out). */
  redraw(): void;
  /** The session page's live forecast for the form's settings, or null while they are incomplete. */
  forecast(fields: Params): Forecast | null;
  /** A Recap card's plot for new dates (the date slider), or null. */
  plot(query: Params): Plotted | null;
  /** Seconds since the epoch, as the app's clock counts them. */
  now(): number;
};

/** A form's fields: blank values left out, the last of repeated names kept, and the
 *  pressed button's name and value. */
export function fieldsOf(form: HTMLFormElement, submitter?: HTMLElement | null): Params {
  const fields: Params = {};
  for (const [key, value] of new FormData(form, (submitter as HTMLButtonElement | null) ?? undefined)) {
    if (typeof value === "string" && value !== "") fields[key] = value;
  }
  return fields;
}
