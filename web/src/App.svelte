<script lang="ts">
  // The app shell: the header of every page, the page for the address (its path and query fields), and the actions
  // of its forms. The database is read once at start into memory; each action changes the memory and
  // the database worker writes the change behind the screen, in one transaction.
  import { onMount, tick } from "svelte";
  import { App, type Page, type Params, type Workout } from "./app/app";
  import { Database, type Opened } from "./db/client";
  import { Fitter } from "./data/fitter";
  import { LB_PER_KG } from "./data/session";
  import { Store } from "./data/store";
  import { loadFit } from "./lib/fit";
  import fitUrl from "./lib/fit.wasm?url";
  import { checkForUpdate, updateAvailable } from "./lib/update";
  import { fieldsOf, type Actions } from "./pages/actions";
  import Preview, { type Line, type Status, type Tap } from "./pages/Preview.svelte";
  import Done from "./pages/Done.svelte";
  import Curve from "./pages/Curve.svelte";
  import Launcher from "./pages/Launcher.svelte";
  import Recap from "./pages/Recap.svelte";
  import Problem from "./pages/Problem.svelte";
  import Rehab from "./pages/Rehab.svelte";
  import Run from "./pages/Run.svelte";
  import Setup from "./pages/Setup.svelte";
  import TrainedToday from "./pages/TrainedToday.svelte";
  import { installBehaviour } from "./ui/behaviour";
  import { queryOf } from "./ui/html";
  import { installPhysical, markStretches } from "./physical/behaviour";
  import { buildWheels, installWheels } from "./ui/wheel";
  import { unlockSound } from "./ui/cues";

  type View = Page | { kind: "problem"; status: string; message: string } | { kind: "opening" };
  const WORKOUT_KEY = "opengrip-workout";
  const SAMPLE_KEY = "ref_sample_training"; // the ref preview's sample Physical training, added once
  const variant = __VARIANT__;
  const db = new Database();

  let view = $state<View>({ kind: "opening" });
  let shown = $state(0); // a new page each time: its parts start fresh
  let notice = $state("");
  let problem = $state("");
  // iPhone and iPad: until the app is opened from the Home Screen, its records can be deleted by the browser.
  let homeHint = $state(false);
  // A new version on the server, asked at each opening (the user, 8 December 2026): Update, or Not now until the next.
  let update = $state<"" | "ready" | "updating">("");
  let rows: Status[] = $state([]);
  let lines: Line[] = $state([]);
  let total = $state(0);
  let taps: Tap[] = $state([]);
  let store: Store, fitter: Fitter, app: App;

  const meta = (v: View): [string, string] =>
    v.kind === "launcher" ? ["Training", "training"] : v.kind === "settings" ? ["Settings", "settings"]
      : v.kind === "recap" ? ["Recap", "training"] : v.kind === "html" ? [v.title, v.active] : v.kind === "rehab" ? ["Rehab timer", "rehab"]
      : v.kind.startsWith("curve-") && v.kind !== "curve-resume" ? ["Curve convolution", "training"]
      : v.kind === "problem" || v.kind === "opening" ? ["OpenGrip", ""] : ["Session", "training"];
  const active = $derived(meta(view)[1]);
  /** Physical training is Open Bodyweight, and WeighIn is WeighIn: each its own name, home and background. */
  const theme = $derived((view.kind === "html" || view.kind === "rehab") ? view.theme ?? "" : "");
  const beach = $derived(theme === "beach");
  const weigh = $derived(variant !== "production" && theme === "weighin"); // WeighIn: previews only for now
  $effect(() => {
    document.title = `${meta(view)[0]} · ${weigh ? "WeighIn" : `Open${beach ? "Bodyweight" : "Grip"}`}`;
    document.body.classList.toggle("theme-beach", beach);
    document.body.classList.toggle("theme-weighin", weigh);
  });
  // A page drawn as HTML gets its wheels once it is on screen.
  $effect(() => { void shown; tick().then(() => { buildWheels(document.querySelector("main")!); markStretches(document); }); });

  function status(label: string, value: string, ok?: boolean) {
    rows = [...rows.filter((r) => r.label !== label), { label, value, ok }];
  }

  /** The changes in memory go to the database worker; the running session is kept for a reload. */
  function save() {
    const statements = store.take();
    if (statements.length) db.write(statements).catch((error) => { problem = `Saving failed: ${(error as Error).message}. Reload the page.`; });
    try {
      if (app.workout) localStorage.setItem(WORKOUT_KEY, JSON.stringify(app.workout));
      else localStorage.removeItem(WORKOUT_KEY);
    } catch { /* private browsing: the session lives in memory only */ }
  }

  /** The page for an address. */
  function render(path: string, query: Params): View {
    if (!app) return { kind: "opening" };
    if (["/", "/launcher", "/train", "/train/done", "/metrics", "/calendar", "/curve", "/settings", "/sessions", "/session", "/physical",
         "/climbing", "/climbing/session", "/climbing/edit", "/settings/import", "/settings/delete-gripper", "/resources", "/rehab", "/weighin"].includes(path)) {
      try {
        const page = app.get(path, query);
        if (page.kind === "settings" && variant !== "production") summarise();
        return page;
      } catch (error) {
        return { kind: "problem", status: "Bad Request", message: (error as Error).message };
      } finally {
        save();
      }
    }
    return { kind: "problem", status: "Not Found", message: "This route is unavailable" };
  }

  function show() {
    view = render(location.pathname, queryOf(location.search));
    if (app) document.documentElement.classList.toggle("charts-dark", app.chartsDark()); // Settings → Graphs
    shown++;
    if (view.kind === "launcher" && view.gripper) warmUp(view.gripper);
  }

  /** While the Launcher waits for a tap, the hands' histories are worked out in the browser's idle moments, so the
   *  session page opens at once. */
  function warmUp(gripper: string) {
    const later = (work: (stop: () => boolean) => void) => "requestIdleCallback" in window
      ? requestIdleCallback((deadline) => work(() => deadline.timeRemaining() < 3))
      : setTimeout(() => { const end = performance.now() + 8; work(() => performance.now() > end); }, 50);
    const step = (stop: () => boolean) => {
      if (view.kind !== "launcher" || view.gripper !== gripper) return;
      if (!app.warm(gripper, stop)) later(step);
    };
    later(step);
  }

  function go(href: string, replace = false) {
    const target = new URL(href, location.href);
    history[replace ? "replaceState" : "pushState"](null, "", target.pathname + target.search + target.hash);
    show();
  }

  /** A refusal, shown in place of the page (the address stays). */
  function refuse(error: unknown) {
    save();
    view = { kind: "problem", status: "Bad Request", message: (error as Error).message };
    shown++;
  }

  /** A form's action: the address it leads to, or its refusal shown in place (the address stays). */
  function send(event: SubmitEvent, then: (next: string) => void) {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    const fields = fieldsOf(form, event.submitter);
    if (form.dataset.swap === "follow") {
      // A tap is needed before a page may play sound; making the sound engine takes a while, so just after the tap.
      setTimeout(unlockSound);
      // The tap's own time, on the app's clock: now, less how long the tap waited for the page (at most 2 s).
      const waited = performance.now() - event.timeStamp;
      fields.tapped = String(Date.now() - (waited >= 0 && waited < 2000 ? waited : 0));
    }
    let next: string;
    try {
      next = app.post(form.getAttribute("action")!, fields);
    } catch (error) {
      return refuse(error);
    }
    save();
    then(next);
  }

  /** data-swap="part": the action, then only the part of the page the form sits in, drawn again (a running clock
   *  elsewhere on the page keeps running). */
  function swapPart(event: SubmitEvent) {
    send(event, () => {
      const part = (event.currentTarget as HTMLElement).closest("[id]");
      const fresh = render(location.pathname, queryOf(location.search));
      const html = fresh.kind === "html" ? fresh.body : "";
      const replacement = part && new DOMParser().parseFromString(html, "text/html").getElementById(part.id);
      if (!part || !replacement) return show();
      part.replaceWith(replacement);
      buildWheels(replacement);
    });
  }

  /** A finished Physical training run's result (its form's action), then this page again. */
  function sendPhysical(fields: Params) {
    try {
      app.post("/physical", fields);
    } catch (error) {
      return refuse(error);
    }
    save();
    show();
  }

  const act: Actions = {
    follow: (event) => send(event, (next) => go(next, true)),
    swap: (event) => send(event, () => show()),
    submit: (event) => send(event, (next) => go(next)),
    redraw: () => show(),
    plot: (query) => {
      try { return app.recapPlot(query); } catch { return null; }
    },
    forecast: (fields) => {
      try { return app.forecast(fields); } catch { return null; }
    },
    now: () => app.clock() / 1000,
  };

  // ---- Settings: files in and out, updates, and the preview checks ---------------------------------------------

  /** The preview checks' table of devices and hands, from memory: no database read. */
  function summarise() {
    const sessions = store.sessions();
    total = sessions.length;
    const next: Line[] = [];
    for (const device of store.deviceNames()) {
      for (const side of ["left", "right", "both"]) {
        const line = sessions.filter((s) => s.gripper === device && s.side === side);
        if (!line.length) continue;
        const fit = fitter.fit(line);
        next.push({ device, side, sessions: line.length, cmf: fit ? `${(fit.cmf / LB_PER_KG).toFixed(2)} kg` : "no curve yet" });
      }
    }
    lines = next;
  }

  function load(opened: Opened) {
    store = new Store(opened.tables, opened.sequence);
    app = new App(store, fitter);
    app.version = __VERSION__ + (variant === "production" ? "" : ` (${variant})`);
    // The session and season trends are on the preview addresses only, for now (the user, 1 December 2026). Curve
    // convolution is everywhere since 3 December 2026.
    app.trendsShown = variant !== "production";
    try {
      app.restore(JSON.parse(localStorage.getItem(WORKOUT_KEY) ?? "null") as Workout | null);
    } catch { /* nothing kept */ }
  }

  async function importReference(): Promise<number> {
    const text = await fetch("./reference.csv").then((r) => (r.ok ? r.text() : ""), () => "");
    if (!text) return 0;
    const { added } = store.importCsv(text, new Date());
    save();
    return added;
  }

  /** A file to save: a link the browser downloads at once. It is also returned, for a second tap where the automatic
   *  download is suppressed. */
  function download(name: string, type: string, data: BlobPart): HTMLAnchorElement {
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([data], { type })), download: name,
                                                              textContent: `Download ${name}` });
    link.click();
    return link;
  }

  const two = (n: number) => String(n).padStart(2, "0");
  const stamp = (d: Date, date: string, between: string, time: string) =>
    `${d.getFullYear()}${date}${two(d.getMonth() + 1)}${date}${two(d.getDate())}${between}${two(d.getHours())}${time}${two(d.getMinutes())}${time}${two(d.getSeconds())}`;
  const backupName = () => `OpenGrip-backup-${stamp(new Date(), "-", "", "").slice(0, 10)}.sqlite3`;

  /** Save backup: the whole database as one file (every change sent before is in it). */
  async function saveBackup() {
    const output = document.getElementById("backup-file")!;
    try {
      const link = download(backupName(), "application/octet-stream", (await db.exportFile()) as BlobPart);
      const previous = output.querySelector("a");
      if (previous) URL.revokeObjectURL(previous.href);
      output.replaceChildren(link);
    } catch {
      output.textContent = "The backup could not be prepared. Try again.";
    }
  }

  /** Import sessions: the CSV file as UTF-8 text (a byte-order mark dropped), through the app's import. */
  async function importFile(form: HTMLFormElement) {
    const file = (form.elements.namedItem("file") as HTMLInputElement).files?.[0];
    let fields: Params = {};
    if (file) {
      try {
        fields = { file: new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()) };
      } catch {
        return refuse(new Error("The file is not UTF-8 text: save the CSV as UTF-8 and upload it again."));
      }
    }
    let next: string;
    try {
      next = app.post("/sessions/import", fields);
    } catch (error) {
      return refuse(error);
    }
    save();
    go(next);
  }

  /** Restore backup: the file checked, then every record replaced by it. */
  async function restoreFile(form: HTMLFormElement) {
    const file = (form.elements.namedItem("backup") as HTMLInputElement).files?.[0];
    if (!file) return refuse(new Error("Choose an OpenGrip backup from Settings."));
    try {
      load(await db.restore(new Uint8Array(await file.arrayBuffer()), file.name));
    } catch (error) {
      return refuse(error);
    }
    app.workout = null;
    save();
    go("/settings?restored=1");
  }

  /** Delete a device: the checks, then a backup file of everything saved to the device, then the deletion. Without
   *  the file, nothing is deleted. */
  async function deleteDevice(form: HTMLFormElement, submitter: HTMLElement | null) {
    const fields = fieldsOf(form, submitter);
    let key: string;
    try {
      key = app.checkDeletion(fields);
      download(`OpenGrip-backup-before-deleting-${key}-${stamp(new Date(), "", "-", "")}.sqlite3`, "application/octet-stream",
               (await db.exportFile()) as BlobPart);
    } catch (error) {
      return refuse(error);
    }
    let next: string;
    try {
      next = app.post("/settings/delete-gripper", fields);
    } catch (error) {
      return refuse(error);
    }
    save();
    go(next);
  }

  async function checkUpdate(button: HTMLButtonElement) {
    const status = document.getElementById("update-status")!;
    button.disabled = true;
    status.textContent = "Checking for an update…";
    status.textContent = await checkForUpdate().catch(() => "No connection: you can keep training.");
    button.disabled = false;
  }

  /** The notice's Update: the same as Settings → Check for update; the page reloads once the new version takes over. */
  async function installUpdate() {
    update = "updating";
    const answer = await checkForUpdate().catch(() => "No connection: you can keep training.");
    if (answer === "Updating…") return;
    update = "";
    notice = answer;
  }

  async function reloadReference() {
    problem = notice = "";
    load(await db.reset());
    app.workout = null;
    save();
    notice = `Reference data reloaded: ${await importReference()} Grip Gains sessions.`;
    summarise();
  }

  onMount(async () => {
    installBehaviour();
    // Every link inside the app shows its page in place; the address follows.
    document.addEventListener("click", (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element).closest?.("a");
      const href = link?.getAttribute("href"); // getAttribute: an SVG link (a slice's start) has no string href
      if (!link || !href || !href.startsWith("/") || link.hasAttribute("download") || link.getAttribute("target")) return;
      event.preventDefault();
      if (href === "/sessions.csv") {
        const file = download("opengrip-sessions.csv", "text/csv", store.exportCsv());
        return void setTimeout(() => URL.revokeObjectURL(file.href), 60_000);
      }
      go(href);
      if (link.closest(".training-switch")) window.scrollTo(0, 0);
    });
    // A form drawn as HTML (the sessions list, Physical training) is sent the same way as the components' forms; a
    // form without method="post" leads to its address with its fields (the program builder's steps).
    document.addEventListener("submit", (event) => {
      const form = event.target as HTMLFormElement;
      if (event.defaultPrevented || !form.closest("main") || !form.getAttribute("action")?.startsWith("/")) return;
      if (form.method !== "post") {
        event.preventDefault();
        const query = new URLSearchParams([...new FormData(form, event.submitter)].filter(([, v]) => typeof v === "string") as [string, string][]);
        go(`${form.getAttribute("action")}?${query}`);
        return;
      }
      const action = form.getAttribute("action");
      if (action === "/sessions/import" || action === "/restore" || action === "/settings/delete-gripper") {
        event.preventDefault();
        if (action === "/sessions/import") importFile(form);
        else if (action === "/settings/delete-gripper") deleteDevice(form, event.submitter);
        else if (confirm("Replace every session, workout, habit and setting on this device with the selected backup?")) restoreFile(form);
        return;
      }
      Object.defineProperty(event, "currentTarget", { value: form });
      const swap = form.dataset.swap;
      (swap === "follow" ? act.follow : swap === "part" ? swapPart : form.hasAttribute("data-swap") ? act.swap : act.submit)(event);
    });
    // Settings' buttons: Save backup and Check for update.
    document.addEventListener("click", (event) => {
      const button = (event.target as Element).closest?.("button");
      if (button?.id === "save-backup") saveBackup();
      if (button?.id === "check-update") checkUpdate(button);
    });
    if (variant !== "production") {
      // The preview checks list the last taps, each with the time from the tap to the next frame drawn after it, so
      // the speed targets can be read on a phone.
      document.addEventListener("click", (event) => {
        const target = (event.target as Element).closest?.("a, button, summary, [role=button]");
        if (!target) return;
        const what = (target.getAttribute("aria-label") || target.textContent || target.tagName).trim().replace(/\s+/g, " ").slice(0, 32);
        const at = event.timeStamp;
        requestAnimationFrame(() => setTimeout(() => {
          taps = [{ what, where: location.pathname, ms: Math.round(performance.now() - at) }, ...taps].slice(0, 15);
        }));
      }, true);
    }
    installWheels();
    installPhysical(sendPhysical, () => show());
    // WeighIn's feeding clocks for today, redrawn each half minute in place, so an open form keeps what is typed.
    setInterval(() => {
      if (!app || location.pathname !== "/weighin") return;
      for (const [id, text] of Object.entries(app.weighin?.clocks(app.clock()) ?? {})) {
        const element = document.getElementById(id);
        if (element && element.textContent !== text) element.textContent = text;
      }
    }, 30_000);
    window.addEventListener("popstate", () => show());

    const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    homeHint = apple && !(navigator as { standalone?: boolean }).standalone && !matchMedia("(display-mode: standalone)").matches;
    // At start and each time the app comes back to the screen; not while a session runs, so nothing moves under it.
    const ask = () => {
      if (update || app?.workout) return;
      updateAvailable().then((ready) => { if (ready && !update) update = "ready"; }, () => {});
    };
    ask();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") ask();
      else if (update === "ready") update = ""; // Not now lasts until the app is opened again
    });
    status("Version", __VERSION__ + (variant === "production" ? "" : ` (${variant})`));
    // Asked in the background: Firefox asks the user, and the app must not wait for the answer.
    status("Storage kept by the browser", "asked");
    navigator.storage?.persist?.().then(
      (kept) => status("Storage kept by the browser", kept ? "yes" : "not granted (the browser may clear it when space runs low)", kept),
      () => status("Storage kept by the browser", "not available", false));

    const t0 = performance.now();
    const fitReady = loadFit(fitUrl);
    let opened: Opened;
    try {
      opened = await db.open();
    } catch (error) {
      const busy = (error as { busy?: boolean }).busy;
      view = { kind: "problem", status: "OpenGrip", message: busy ? "OpenGrip is open in another tab or window: close it, then reload this one."
                                                             : `The database could not open: ${(error as Error).message}` };
      return;
    }
    const readMs = performance.now() - t0;
    const fit = await fitReady;
    fitter = new Fitter(fit);
    load(opened);
    status("Database", `${opened.fresh ? "created" : "opened"}, ` +
           `read in ${Math.round(readMs)} ms`, true);
    // The "ref" preview loads the reference data into an empty database (also one an earlier version created).
    if (variant === "ref" && store.sessions().length === 0) notice = `Reference data loaded: ${await importReference()} Grip Gains sessions.`;
    // And sample Physical training, to see its graphs filled (the user, 8 December 2026): once, in place of any
    // Physical training saved there before; the Grip Gains sessions, habits and settings stay.
    if (variant === "ref" && Number(store.preference(SAMPLE_KEY)) !== 1) {
      const { addSampleTraining } = await import("./physical/sample");
      for (const plan of app.physical.data.plans()) app.physical.data.deletePlan(plan);
      notice += ` Sample Physical training: ${addSampleTraining(app.physical.data)} workouts.`;
      store.setPreference(SAMPLE_KEY, 1);
      save();
    }
    status("Ready after", `${Math.round(performance.now())} ms from opening the page`);
    show();
  });
</script>

<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="top-inner">
  <details class="nav-menu"><summary aria-label="Choose section"><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path
    d="M3 5h18 M3 12h18 M3 19h18" stroke="currentColor" stroke-width="2" stroke-linecap="round" /></svg></summary><nav aria-label="Main navigation"><a
    href="/launcher" aria-current={active === "training" ? "page" : undefined}>Training for climbing</a><a href="/climbing?view=supplement"
    aria-current={active === "climbing" ? "page" : undefined}>Physical training</a>{#if variant !== "production"}<a href="/weighin"
    aria-current={active === "weighin" ? "page" : undefined}>WeighIn</a><a href="https://gripgains.ca/">Grip Gains</a>{/if}</nav></details>{#if active === "settings"}<span class="brand-gap"></span>{:else if weigh}<a
    class="brand brand-split" href="/weighin" aria-label="WeighIn home"><span class="open">Weigh</span><span class="grip">In</span></a>{:else}<a class="brand brand-split" href={beach ? "/physical?tab=plan" : "/"}
    aria-label="Open{beach ? 'Bodyweight' : 'Grip'} home"><span class="open">Open</span><span class="grip">{beach ? "Bodyweight" : "Grip"}</span></a>{/if}
  <div class="top-actions"><a class="rehab-link" href={beach ? "/rehab?app=bodyweight" : weigh ? "/rehab?app=weighin" : "/rehab"} aria-label="Rehab timer"
    aria-current={active === "rehab" ? "page" : undefined}><svg viewBox="0 0 24 24" aria-hidden="true"><path
    d="M12.1 20.3C9 17.9 3.6 14 3.2 9.4 2.9 6.6 4.8 4.4 7.4 4.5c2 .1 3.6 1.6 4.5 3.4.8-1.9 2.5-3.5 4.6-3.6 2.7-.1 4.6 2.3 4.2 5.1-.6 4.4-5.8 8.4-8.6 10.9"
    /></svg></a><a class="faq-link"
    href={beach ? "/resources?app=bodyweight" : weigh ? "/resources?app=weighin" : "/resources"} aria-current={active === "resources" ? "page" : undefined}>FAQs</a>
    <a class="settings-link" href="/settings" aria-label="Settings" aria-current={active === "settings" ? "page" : undefined}><svg viewBox="0 0 24 24"
      aria-hidden="true"><path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg></a>
  </div></div></header>
<main id="main" class="area-{active}">
  {#if homeHint}<p class="notice home-hint" role="note">{"Add OpenGrip to the Home Screen: tap Share, then Add to Home Screen, and open it from there. This browser deletes a website's records after about 7 days without a visit; a Home Screen app keeps them."}
    <button type="button" class="rect secondary" onclick={() => (homeHint = false)}>Close</button></p>{/if}
  {#if update}<p class="notice home-hint update-hint" role="status">{update === "updating" ? "Updating…" : "A new version of OpenGrip is ready. Your records stay on this device."}
    {#if update === "ready"}<span class="update-choice"><button type="button" class="rect" onclick={installUpdate}>Update</button>
    <button type="button" class="rect secondary" onclick={() => (update = "")}>Not now</button></span>{/if}</p>{/if}
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if problem}<p class="error" role="alert">{problem}</p>{/if}
  {#key shown}
    {#if view.kind === "launcher"}<Launcher page={view} {act} />
    {:else if view.kind === "setup"}<Setup page={view} {act} />
    {:else if view.kind === "run"}<Run page={view} {act} />
    {:else if view.kind === "trained-today"}<TrainedToday page={view} />
    {:else if view.kind === "done"}<Done page={view} {act} />
    {:else if view.kind === "recap"}<Recap page={view} redraw={act.plot} />
    {:else if view.kind === "html"}{@html view.body}
    {:else if view.kind === "settings"}{@html view.top}{#if variant !== "production"}<Preview {rows} {lines} {total} {taps} {variant} onreference={reloadReference} />{/if}{@html view.html}
    {:else if view.kind === "curve-choose" || view.kind === "curve-setup" || view.kind === "curve-run"}<Curve page={view} {act} />
    {:else if view.kind === "curve-resume"}<h1>Session</h1><a class="button" href="/curve">Resume Curve convolution</a>
    {:else if view.kind === "rehab"}<Rehab page={view} {act} />
    {:else if view.kind === "problem"}<Problem status={view.status} message={view.message} />
    {/if}
  {/key}
</main>
