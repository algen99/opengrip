// Physical training in the browser: the training-day buttons and the variation limit of the program forms,
// filling sets with their targets, the back-off hint, the EMOM clock, the set runner with its metronome, and the rep
// counter of greasing the groove, and the mobility hold timer. A finished EMOM or set run is saved through `send` (the form's action), then the
// page is drawn again. Time comes from the wall clock, so a throttled page keeps time.
import { cue, keepAwake, unlockSound, type Cue } from "../ui/cues";
import { railMoved, volumeView, type Amount } from "./volume";

type Send = (fields: Record<string, string>) => void;
const LEAD = 5, READY = 10, STEP_PX = 14;

type Clock = HTMLElement & { targets: number[]; done: (number | null)[]; round: number; count: number; startedAt: number; lastSecond: number | null; timer: number };
type Mob = HTMLElement & { labels: string[]; held: number; stage: string; since: number; last: number | null; timer: number };
type Climb = HTMLElement & { kind: string; count: number; k: number; sets: number[][]; reps: number; down: boolean; stage: string; until: number; last: number | string | null; timer: number };
type Combo = HTMLElement & { blocks: number[][]; steps: number[]; labels: string[]; b: number; s: number; done: number; stage: string; since: number; until: number; last: number | null; timer: number };
type Run = HTMLElement & { targets: number[]; done: number[]; set: number; count: number; stage: string; since: number; until: number; last: number | string | null; timer: number };

const cuesOf = (el: HTMLElement) => (el.dataset.cues ?? "").split(" ").filter((c) => c);
const say = (el: HTMLElement, kind: Cue) => cue(kind, cuesOf(el));
const awake = (el: HTMLElement, on: boolean) => void keepAwake(on && cuesOf(el).includes("wake"));

// Daily stretching: a tick per stretch done today, kept on this device only (nothing is logged).
const STRETCHED = "opengrip-stretched";
function stretched(day: string): string[] {
  try {
    const kept = JSON.parse(localStorage.getItem(STRETCHED) ?? "{}") as { day?: string; done?: string[] };
    return kept.day === day ? kept.done ?? [] : [];
  } catch { return []; }
}
/** The day's ticks on a drawn page. */
export function markStretches(root: ParentNode): void {
  for (const list of root.querySelectorAll<HTMLElement>("[data-stretch-day]")) {
    const done = stretched(list.dataset.stretchDay!);
    const boxes = [...list.querySelectorAll<HTMLElement>("[data-stretch]")];
    for (const box of boxes) box.setAttribute("aria-pressed", String(done.includes(box.dataset.stretch!)));
    const ticked = boxes.filter((box) => done.includes(box.dataset.stretch!)).length;
    const details = list.closest("details");
    if (details && ticked > 0 && ticked < boxes.length) details.open = true; // part-way: keep it open over the redraw
  }
}

export function installPhysical(send: Send, redraw: () => void): void {
  document.addEventListener("click", (event) => {
    const box = (event.target as Element).closest?.<HTMLElement>("[data-stretch]");
    const list = box?.closest<HTMLElement>("[data-stretch-day]");
    if (!box || !list) return;
    box.setAttribute("aria-pressed", String(box.getAttribute("aria-pressed") !== "true"));
    const done = [...list.querySelectorAll<HTMLElement>('[data-stretch][aria-pressed="true"]')].map((b) => b.dataset.stretch!);
    try { localStorage.setItem(STRETCHED, JSON.stringify({ day: list.dataset.stretchDay, done })); } catch { /* private mode: the ticks last until the page is drawn again */ }
    // Today's habit box: filled once every stretch is ticked, emptied when one is unticked again.
    const form = list.querySelector<HTMLFormElement>("form[data-stretch-form]");
    const all = done.length === list.querySelectorAll("[data-stretch]").length;
    if (form && all !== (list.dataset.filled === "1")) {
      (form.elements.namedItem("action") as HTMLInputElement).value = all ? "done" : "undo";
      form.requestSubmit();
    }
  });
  document.addEventListener("change", (event) => {
    const target = event.target as HTMLInputElement;
    const days = target.closest(".pt-day-buttons");
    if (days && target.checked) {
      if (target.hasAttribute("data-freestyle")) for (const day of days.querySelectorAll<HTMLInputElement>("input:not([data-freestyle])")) day.checked = false;
      else { const free = days.querySelector<HTMLInputElement>("[data-freestyle]"); if (free) free.checked = false; }
    }
    const list = target.closest<HTMLElement>("[data-variation-limit]");
    if (!list) return;
    list.querySelector("input")!.setCustomValidity("");
    const full = list.querySelectorAll("input:checked").length >= Number(list.dataset.variationLimit);
    for (const box of list.querySelectorAll<HTMLInputElement>("input")) box.disabled = full && !box.checked;
  });
  document.addEventListener("submit", (event) => {
    for (const list of (event.target as HTMLFormElement).querySelectorAll("[data-variation-limit]")) {
      if (list.querySelector("input:checked")) continue;
      event.preventDefault();
      const first = list.querySelector("input")!;
      first.setCustomValidity("Choose at least one variation.");
      first.reportValidity();
      break;
    }
  }, true);
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-physical-targets]");
    if (!button) return;
    for (const input of button.nextElementSibling!.querySelectorAll<HTMLInputElement>("[data-set-target]")) if (!input.value) input.value = input.dataset.setTarget!;
  });
  document.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    if (!input.matches?.("[data-top-set]")) return;
    const hint = document.querySelector("[data-backoff-hint]");
    const reps = input.valueAsNumber;
    if (hint) hint.textContent = reps > 0 ? Math.max(1, Math.round(reps * 0.7)) + " reps · 70% of top set" : "70% of top set";
  });
  // Open week's category window: an exercise trained this week brings its word and "Train it anyway"; Submaximal
  // hangs only for the dead hang.
  document.addEventListener("change", (event) => {
    const input = event.target as HTMLInputElement;
    const form = input.closest?.(".pt-pick-form");
    if (!form || input.name !== "exercise") return;
    const trained = input.hasAttribute("data-trained");
    form.querySelector<HTMLElement>("[data-trained-note]")!.hidden = !trained;
    form.querySelector("[data-pick-go]")!.textContent = trained ? "Train it anyway" : "Choose";
    for (const mode of form.querySelectorAll<HTMLInputElement>("[data-only]")) {
      mode.disabled = mode.dataset.only !== input.value;
      if (mode.disabled && mode.checked) mode.checked = false;
    }
  });
  // Open week's window: the first slider moves every category's; a category's own sets the first to the highest.
  document.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    const form = input.closest?.(".pt-week-form");
    if (!form) return;
    const all = form.querySelector<HTMLInputElement>("[data-week-all]")!;
    const ones = [...form.querySelectorAll<HTMLInputElement>("[data-week-one]")];
    if (input === all) for (const one of ones) one.value = all.value;
    else all.value = String(Math.max(...ones.map((one) => Number(one.value))));
    for (const range of [all, ...ones]) range.closest("label")!.querySelector("output")!.value = range.value;
  });

  // Yearly volume's date sliders: the dates follow the handles at once; shortly after, the tiles and graph are drawn
  // again for those dates.
  document.addEventListener("input", (event) => {
    const input = event.target as HTMLInputElement;
    const rail = input.closest?.<HTMLElement>("[data-volume-rail]");
    if (!rail) return;
    const [from, to] = railMoved(rail, input);
    clearTimeout(Number(rail.dataset.timer));
    rail.dataset.timer = String(window.setTimeout(() => {
      const box = rail.closest<HTMLElement>(".pt-volume")!, d = box.dataset;
      box.querySelector("[data-volume-view]")!.innerHTML = volumeView(d.title!, d.style!, JSON.parse(d.amounts!) as Amount[], from, to, d.seconds === "1");
    }, 80));
  });

  // Mobility's graphs in Yearly volume: the dot and the name at the top right follow the graph in view; a dot
  // scrolls to its graph.
  document.addEventListener("scroll", (event) => {
    const track = event.target as HTMLElement;
    if (!(track instanceof HTMLElement) || !track.matches("[data-carousel]")) return;
    const k = Math.round(track.scrollLeft / Math.max(1, track.clientWidth));
    const section = track.parentElement!;
    section.querySelectorAll("[data-carousel-dot]").forEach((dot, i) => dot.setAttribute("aria-current", String(i === k)));
    const name = section.querySelector("[data-carousel-name]"), slide = track.children[k] as HTMLElement | undefined;
    if (name && slide) name.textContent = slide.dataset.name!;
  }, true);
  document.addEventListener("click", (event) => {
    const dot = (event.target as Element).closest?.<HTMLElement>("[data-carousel-dot]");
    const track = dot?.parentElement?.previousElementSibling as HTMLElement | null;
    if (dot && track) track.scrollTo({ left: Number(dot.dataset.carouselDot) * track.clientWidth, behavior: "smooth" });
  });

  // ---- EMOM: a five-second lead-in, then one round a minute; the big button saves the round's reps.
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-emom]");
    if (!button) return;
    const clock = button.closest(".pt-emom") as Clock, action = button.dataset.emom;
    if (action === "start") startEmom(clock);
    else if (action === "end") { clearInterval(clock.timer); clock.classList.remove("running"); awake(clock, false); redraw(); }
    else if (!clock.classList.contains("running")) return;
    else if (action === "save") saveRound(clock);
    else { clock.count = Math.max(0, Math.min(999, clock.count + (action === "plus" ? 1 : -1))); showCount(clock); }
  });
  function startEmom(clock: Clock) {
    unlockSound();
    clock.targets = clock.dataset.targets!.split(" ").map(Number);
    clock.done = clock.targets.map(() => null);
    clock.round = -1;
    clock.count = clock.targets[0];
    clock.startedAt = Date.now() + LEAD * 1000;
    clock.lastSecond = null;
    clock.classList.add("running");
    clock.querySelector<HTMLElement>("[data-emom-idle]")!.hidden = true;
    clock.querySelector<HTMLElement>("[data-emom-live]")!.hidden = false;
    showCount(clock);
    awake(clock, true);
    clearInterval(clock.timer);
    clock.timer = window.setInterval(() => tickEmom(clock), 200);
    tickEmom(clock);
  }
  function showCount(clock: Clock) {
    const button = clock.querySelector<HTMLButtonElement>('[data-emom="save"]')!;
    const saved = clock.round >= 0 && clock.done[clock.round] === clock.count;
    clock.querySelector("[data-emom-count]")!.textContent = String(clock.count);
    button.querySelector("small")!.textContent = saved ? "Saved ✓" : "Completed reps";
    button.classList.toggle("saved", saved);
    button.disabled = clock.round < 0;
  }
  function paintRounds(clock: Clock) {
    clock.querySelectorAll(".pt-rounds .rep-cell").forEach((cell, k) => {
      const done = clock.done[k];
      cell.querySelector("i")!.textContent = done === null ? "–" : String(done);
      cell.className = "rep-cell" + (done !== null ? (done >= clock.targets[k] ? " done reached" : " done short") : k === clock.round ? " now" : "");
    });
  }
  function tickEmom(clock: Clock) {
    if (!clock.isConnected) { clearInterval(clock.timer); awake(clock, false); return; }
    const rounds = clock.targets.length;
    const t = (Date.now() - clock.startedAt) / 1000;
    const second = Math.floor(t);
    if (second === clock.lastSecond) return;
    const phase = clock.querySelector(".run-phase")!, face = clock.querySelector("[data-emom-clock]")!;
    if (t < 0) {
      const left = Math.ceil(-t);
      phase.textContent = "Get ready";
      face.textContent = String(left);
      if (clock.lastSecond !== null && left <= 3) say(clock, "count");
      clock.lastSecond = second;
      return;
    }
    clock.lastSecond = second;
    const round = Math.min(Math.floor(t / 60), rounds);
    if (round !== clock.round) {
      // A round left unsaved keeps the number shown; a throttled timer that skipped seconds still moves on.
      if (clock.round >= 0 && clock.done[clock.round] === null) clock.done[clock.round] = clock.count;
      if (round >= rounds) { finishEmom(clock); return; }
      clock.round = round;
      clock.count = clock.targets[round];
      say(clock, "go");
      paintRounds(clock);
      showCount(clock);
    } else if (60 - (second % 60) <= 3) say(clock, "count");
    phase.textContent = `Round ${round + 1} of ${rounds}`;
    face.textContent = String(60 - (second % 60));
    clock.querySelector("[data-emom-detail]")!.textContent = `Target ${clock.targets[round]} reps`;
  }
  function saveRound(clock: Clock) {
    if (clock.round < 0) return;
    clock.done[clock.round] = clock.count;
    paintRounds(clock);
    showCount(clock);
    if (clock.round === clock.targets.length - 1) finishEmom(clock);
  }
  function finishEmom(clock: Clock) {
    clearInterval(clock.timer);
    clock.classList.remove("running");
    awake(clock, false);
    say(clock, "target");
    clock.querySelector(".run-phase")!.textContent = "Saving the workout…";
    // edit=1: the rounds just done replace a record of the same day, if there is one.
    const fields: Record<string, string> = { action: "log", id: clock.dataset.plan!, day: clock.dataset.day!, edit: "1" };
    clock.done.forEach((done, k) => { fields[`r${clock.dataset.part}_${k}`] = String(done ?? 0); });
    send(fields);
  }

  // ---- Greasing the groove: +N adds N to the reps in hand, Save reps saves them; scrolling or dragging +N changes N.
  const tapSize = (button: HTMLButtonElement, change: number) => {
    const size = button.form!.querySelector<HTMLInputElement>("[data-tap-size]")!;
    size.value = String(Math.max(1, Math.min(999, Number(size.value) + change)));
    button.textContent = "+" + size.value;
  };
  document.addEventListener("click", (event) => {
    const add = (event.target as Element).closest<HTMLButtonElement & { dragged?: boolean }>("[data-tap-add]");
    if (!add) return;
    if (add.dragged) { add.dragged = false; return; }
    const form = add.form!, reps = form.querySelector<HTMLInputElement>("[data-tap-reps]")!, save = form.querySelector<HTMLButtonElement>("[data-tap-save]")!;
    reps.value = String(Math.min(9999, Number(reps.value) + Number(form.querySelector<HTMLInputElement>("[data-tap-size]")!.value)));
    save.querySelector("b")!.textContent = reps.value;
    save.disabled = false;
  });
  document.addEventListener("wheel", (event) => {
    const add = (event.target as Element).closest?.<HTMLButtonElement>("[data-tap-add]");
    if (!add || !event.deltaY) return;
    event.preventDefault();
    tapSize(add, event.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  let drag: { add: HTMLButtonElement & { dragged?: boolean }; y: number } | null = null;
  document.addEventListener("touchstart", (event) => {
    const add = (event.target as Element).closest?.<HTMLButtonElement & { dragged?: boolean }>("[data-tap-add]");
    if (add) add.dragged = false;
    drag = add && event.touches.length === 1 ? { add, y: event.touches[0].clientY } : null;
  }, { passive: true });
  document.addEventListener("touchmove", (event) => {
    if (!drag) return;
    const steps = Math.trunc((drag.y - event.touches[0].clientY) / STEP_PX);
    if (!steps) return;
    drag.y -= steps * STEP_PX;
    drag.add.dragged = true;
    tapSize(drag.add, steps);
  }, { passive: true });
  document.addEventListener("touchend", () => { drag = null; }, { passive: true });

  // ---- A set workout: ten seconds to get ready, the set with a metronome until Log reps, then the rest.
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-run]");
    if (!button) return;
    const run = button.closest(".pt-run") as Run, action = button.dataset.run;
    if (action === "start") {
      unlockSound();
      run.targets = run.dataset.targets!.split(" ").map(Number);
      run.done = [];
      run.set = 0;
      run.classList.add("running");
      for (const idle of run.querySelectorAll<HTMLElement>("[data-run-idle]")) idle.hidden = true;
      run.querySelector<HTMLElement>("[data-run-live]")!.hidden = run.querySelector<HTMLElement>("[data-run-more]")!.hidden = false;
      ready(run);
      awake(run, true);
      clearInterval(run.timer);
      run.timer = window.setInterval(() => tickRun(run), 200);
    } else if (action === "end") {
      clearInterval(run.timer);
      run.classList.remove("running");
      awake(run, false);
      redraw();
      return;
    } else if (action === "next" && run.stage === "rest") ready(run);
    else if (action === "log" && run.stage === "set") logSet(run);
    else if ((action === "minus" || action === "plus") && run.stage === "set") {
      run.count = Math.max(0, Math.min(999, run.count + (action === "plus" ? 1 : -1)));
      run.querySelector("[data-run-count]")!.textContent = String(run.count);
    }
    tickRun(run);
  });
  function stage(run: Run, name: string, seconds = 0) {
    run.stage = name;
    run.since = Date.now();
    run.until = run.since + seconds * 1000;
    run.last = null;
    run.querySelector<HTMLElement>("[data-run-set]")!.hidden = name !== "set";
    run.querySelector<HTMLElement>("[data-run-rest]")!.hidden = name !== "rest";
    const cells = run.dataset.grid ? document.querySelectorAll(`[data-grid-row="${run.dataset.grid}"] .rep-cell`) : run.querySelectorAll(".pt-rounds .rep-cell");
    cells.forEach((cell, k) => {
      const done = run.done[k];
      cell.querySelector("i")!.textContent = done === undefined ? "–" : String(done);
      cell.className = "rep-cell" + (done !== undefined ? (done >= run.targets[k] ? " done reached" : " done short") : k === run.set ? " now" : "");
    });
  }
  function ready(run: Run) {
    run.count = run.targets[run.set];
    run.querySelector("[data-run-count]")!.textContent = String(run.count);
    stage(run, "ready", READY);
  }
  function logSet(run: Run) {
    run.done[run.set] = run.count;
    if (run.set === run.targets.length - 1) { finishRun(run); return; }
    run.set += 1;
    if (Number(run.dataset.rest) > 0) stage(run, "rest", Number(run.dataset.rest));
    else ready(run); // no rest (one side after the other): straight to the next ten seconds
  }
  function tickRun(run: Run) {
    if (!run.isConnected) { clearInterval(run.timer); awake(run, false); return; }
    if (!run.classList.contains("running")) return;
    const now = Date.now(), sets = run.targets.length;
    const phase = run.querySelector("[data-run-phase]")!, face = run.querySelector("[data-run-clock]")!, detail = run.querySelector("[data-run-detail]")!;
    const side = run.dataset.side ? ` · ${run.dataset.side}` : "";
    if (run.stage === "ready" || run.stage === "rest") {
      const left = Math.max(0, Math.ceil((run.until - now) / 1000));
      if (left !== run.last && run.last !== "over") {
        if (run.last !== null && left >= 1 && left <= 3) say(run, "count");
        run.last = left;
      }
      if (now >= run.until && run.stage === "ready") { stage(run, "set"); say(run, "go"); run.last = 0; return; }
      if (now >= run.until) { // the rest is over: it counts up until Next set
        const over = Math.floor((now - run.until) / 1000);
        if (run.last !== "over") { say(run, "target"); run.last = "over"; }
        phase.textContent = "Rest over · next set when ready";
        face.textContent = `+${Math.floor(over / 60)}:${String(over % 60).padStart(2, "0")}`;
        detail.textContent = `Next: set ${run.set + 1} of ${sets}`;
        return;
      }
      phase.textContent = run.stage === "ready" ? `Get ready · set ${run.set + 1} of ${sets}${side}` : "Rest";
      face.textContent = run.stage === "ready" ? String(left) : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      detail.textContent = run.stage === "ready" ? `${run.targets[run.set]} reps` : `Next: set ${run.set + 1} of ${sets}`;
      return;
    }
    if (run.dataset.metronome === "0") {
      phase.textContent = `Set ${run.set + 1} of ${sets}${side}`;
      face.textContent = String(run.targets[run.set]);
      detail.textContent = "Log your reps when done";
      return;
    }
    const second = Math.floor((now - run.since) / 1000);
    if (second !== run.last) { say(run, "tick"); run.last = second; }
    phase.textContent = `Set ${run.set + 1} of ${sets}${side}`;
    face.textContent = String(second);
    detail.textContent = `Target ${run.targets[run.set]} reps`;
  }
  function finishRun(run: Run) {
    clearInterval(run.timer);
    run.classList.remove("running");
    awake(run, false);
    run.querySelector("[data-run-phase]")!.textContent = "Saving the workout…";
    const fields: Record<string, string> = { action: run.dataset.action!, id: run.dataset.plan!, day: run.dataset.day!, part: run.dataset.part! };
    run.done.forEach((done, k) => { fields[`r${run.dataset.part}_${k}`] = String(done); });
    send(fields);
  }

  // ---- Ladders and pyramids (the user, 7 and 8 December 2026): ten seconds to get ready, then each rung or set ended
  // with Done, a few seconds' rest (data-rung, 3-2-1 counted) and the next one starts by itself; a pyramid goes up until
  // Done · go down, then down to one; End ladder (or End pyramid) closes the current one, and the longer rest runs
  // before the next. The last one saves the workout, each ladder or pyramid as its sets.
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-climb]");
    if (!button) return;
    const c = button.closest(".pt-climb") as Climb, action = button.dataset.climb;
    if (action === "start") {
      unlockSound();
      Object.assign(c, { kind: c.dataset.kind, count: Number(c.dataset.count), k: 0, sets: [[]], reps: 1, down: false });
      c.classList.add("running");
      for (const idle of c.querySelectorAll<HTMLElement>("[data-climb-idle]")) idle.hidden = true;
      c.querySelector<HTMLElement>("[data-climb-live]")!.hidden = c.querySelector<HTMLElement>("[data-climb-more]")!.hidden = false;
      climbStage(c, "ready", READY);
      awake(c, true);
      clearInterval(c.timer);
      c.timer = window.setInterval(() => tickClimb(c), 200);
    } else if (action === "end") {
      clearInterval(c.timer);
      c.classList.remove("running");
      awake(c, false);
      redraw();
      return;
    } else if (c.stage === "set" && (action === "done" || action === "turn")) {
      c.sets[c.k].push(c.reps);
      if (c.kind === "pyramid" && (action === "turn" || c.down)) {
        c.down = true;
        if (c.reps <= 1) { nextClimb(c); return; } // back down at one: this pyramid is done
        c.reps -= 1;
      } else c.reps += 1;
      // A few seconds between the rungs or sets of one ladder or pyramid, then the next starts by itself.
      if (Number(c.dataset.rung) > 0) climbStage(c, "rung", Number(c.dataset.rung));
      else { climbStage(c, "set"); say(c, "go"); }
    } else if ((c.stage === "set" || c.stage === "rung") && action === "stop") { nextClimb(c); return; }
    else if (action === "go" && c.stage === "rung") { climbStage(c, "set"); say(c, "go"); }
    else if (action === "next" && c.stage === "rest") { climbStage(c, "set"); say(c, "go"); }
    tickClimb(c);
  });
  function climbStage(c: Climb, name: string, seconds = 0) {
    c.stage = name;
    c.until = Date.now() + seconds * 1000;
    c.last = null;
    for (const part of c.querySelectorAll<HTMLElement>("[data-climb-stage]")) part.hidden = part.dataset.climbStage !== name;
    const turn = c.querySelector<HTMLElement>('[data-climb="turn"]');
    if (turn) turn.hidden = c.down;
    const noun = c.kind === "ladder" ? "Ladder" : "Pyramid";
    c.querySelector("[data-climb-log]")!.textContent = c.sets.map((s, k) => `${noun} ${k + 1}: ${s.join(", ") || "–"}`).join(" · ");
  }
  function climbRest(c: Climb) {
    if (Number(c.dataset.rest) > 0) climbStage(c, "rest", Number(c.dataset.rest));
    else { climbStage(c, "set"); say(c, "go"); }
  }
  function nextClimb(c: Climb) {
    if (c.k === c.count - 1) { finishClimb(c); return; }
    c.k += 1;
    c.sets.push([]);
    c.reps = 1;
    c.down = false;
    climbRest(c);
    tickClimb(c);
  }
  function tickClimb(c: Climb) {
    if (!c.isConnected) { clearInterval(c.timer); awake(c, false); return; }
    if (!c.classList.contains("running")) return;
    const now = Date.now(), noun = c.kind === "ladder" ? "Ladder" : "Pyramid";
    const phase = c.querySelector("[data-climb-phase]")!, face = c.querySelector("[data-climb-clock]")!, detail = c.querySelector("[data-climb-detail]")!;
    const which = `${noun} ${c.k + 1} of ${c.count}`;
    const next = `Next: ${which.toLowerCase()}`;
    if (c.stage === "rung") { // the short rest inside a ladder or pyramid
      const left = Math.max(0, Math.ceil((c.until - now) / 1000));
      if (left !== c.last) {
        if (c.last !== null && left >= 1 && left <= 3) say(c, "count");
        c.last = left;
      }
      if (now >= c.until) { climbStage(c, "set"); say(c, "go"); tickClimb(c); return; }
      phase.textContent = `${which} · rest`;
      face.textContent = String(left);
      detail.textContent = `Next: ${c.reps} ${c.reps === 1 ? "rep" : "reps"}`;
      return;
    }
    if (c.stage === "ready" || c.stage === "rest") {
      const left = Math.max(0, Math.ceil((c.until - now) / 1000));
      if (left !== c.last && c.last !== "over") {
        if (c.last !== null && left >= 1 && left <= 3) say(c, "count");
        c.last = left;
      }
      if (now >= c.until && c.stage === "ready") { climbStage(c, "set"); say(c, "go"); return; }
      if (now >= c.until) { // the rest is over: it counts up until Next set
        const over = Math.floor((now - c.until) / 1000);
        if (c.last !== "over") { say(c, "target"); c.last = "over"; }
        phase.textContent = `Rest over · next ${noun.toLowerCase()} when ready`;
        face.textContent = `+${minutes(over)}`;
        detail.textContent = next;
        return;
      }
      phase.textContent = c.stage === "ready" ? `Get ready · ${which.toLowerCase()}` : "Rest";
      face.textContent = c.stage === "ready" ? String(left) : minutes(left);
      detail.textContent = next;
      return;
    }
    phase.textContent = c.kind === "ladder" ? `${which} · rung ${c.sets[c.k].length + 1}` : `${which} · ${c.down ? "going down" : "going up"}`;
    face.textContent = String(c.reps);
    detail.textContent = c.kind === "ladder" ? "Tap Done after the rung, or End ladder when it is out of reach"
      : c.down ? "Tap Done after the set" : "Tap Done · go down at your peak";
  }
  function finishClimb(c: Climb) {
    clearInterval(c.timer);
    c.classList.remove("running");
    awake(c, false);
    c.querySelector("[data-climb-phase]")!.textContent = "Saving the workout…";
    const fields: Record<string, string> = { action: "log", id: c.dataset.plan!, day: c.dataset.day! };
    c.sets.forEach((sets, k) => { fields[`r${c.dataset.part}_${k}`] = sets.join(",") || "0"; });
    send(fields);
  }

  // ---- Premade workouts (the user, 8 December 2026): the exercises chosen, ten seconds to get ready, then each step
  // ended with Done and its rest counted down (3-2-1) before the next starts by itself: 30 seconds, 2 minutes between
  // two ladders or pyramids, in an EMOM what is left of the minute. Go now skips a rest; End workout saves the steps
  // done so far, the last step saves the workout.
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-combo]");
    if (!button) return;
    const c = button.closest(".pt-combo") as Combo, action = button.dataset.combo;
    if (action === "start") {
      unlockSound();
      const selects = [...c.querySelectorAll<HTMLSelectElement>("select")];
      Object.assign(c, { blocks: c.dataset.blocks!.split("|").map((b) => b.split(" ").map(Number)), steps: c.dataset.steps!.split(" ").map(Number),
                         labels: selects.map((select) => select.value + (select.selectedOptions[0].hasAttribute("data-each") ? " each side" : "")), b: 0, s: 0, done: 0 });
      c.classList.add("running");
      for (const idle of c.querySelectorAll<HTMLElement>("[data-combo-idle]")) idle.hidden = true;
      c.querySelector<HTMLElement>("[data-combo-live]")!.hidden = c.querySelector<HTMLElement>("[data-combo-more]")!.hidden = false;
      comboStage(c, "ready", READY);
      awake(c, true);
      clearInterval(c.timer);
      c.timer = window.setInterval(() => tickCombo(c), 200);
    } else if (action === "end") {
      if (c.done) { finishCombo(c); return; }
      clearInterval(c.timer);
      c.classList.remove("running");
      awake(c, false);
      redraw();
      return;
    } else if (action === "done" && c.stage === "set") {
      c.done += 1;
      const minute = 60 - (Date.now() - c.since) / 1000;
      c.s += 1;
      if (c.s === c.blocks[c.b].length) { c.b += 1; c.s = 0; }
      if (c.b === c.blocks.length) { finishCombo(c); return; }
      const rest = c.dataset.minute === "1" ? Math.max(0, minute) : Number(c.s ? c.dataset.rest : c.dataset.macro);
      if (rest > 0) comboStage(c, "rest", rest);
      else { comboStage(c, "set"); say(c, "go"); }
    } else if (action === "go" && c.stage === "rest") { comboStage(c, "set"); say(c, "go"); }
    tickCombo(c);
  });
  function comboStage(c: Combo, name: string, seconds = 0) {
    c.stage = name;
    c.since = Date.now();
    c.until = c.since + seconds * 1000;
    c.last = null;
    for (const part of c.querySelectorAll<HTMLElement>("[data-combo-stage]")) part.hidden = part.dataset.comboStage !== name;
  }
  /** The step's reps of each exercise. */
  function comboReps(c: Combo) {
    const k = c.blocks[c.b][c.s];
    c.querySelector("[data-combo-reps]")!.replaceChildren(...c.labels.map((label, i) => {
      const item = document.createElement("li"), reps = document.createElement("b");
      reps.textContent = String(k * c.steps[i]);
      item.append(reps, " " + label);
      return item;
    }));
  }
  function tickCombo(c: Combo) {
    if (!c.isConnected) { clearInterval(c.timer); awake(c, false); return; }
    if (!c.classList.contains("running")) return;
    const now = Date.now(), noun = c.dataset.noun!, emom = c.dataset.minute === "1";
    const phase = c.querySelector("[data-combo-phase]")!, face = c.querySelector("[data-combo-clock]")!;
    const steps = c.blocks[c.b].length;
    const where = emom ? `${noun} ${c.s + 1} of ${steps}` : (c.blocks.length > 1 ? `${noun} ${c.b + 1} of ${c.blocks.length} · ` : "") + `step ${c.s + 1} of ${steps}`;
    comboReps(c);
    if (c.stage === "set") {
      const t = Math.floor((now - c.since) / 1000);
      phase.textContent = where[0].toUpperCase() + where.slice(1);
      face.textContent = emom ? (t < 60 ? String(60 - t) : `+${minutes(t - 60)}`) : minutes(t);
      return;
    }
    const left = Math.max(0, Math.ceil((c.until - now) / 1000));
    if (left !== c.last) {
      if (c.last !== null && left >= 1 && left <= 3) say(c, "count");
      c.last = left;
    }
    if (now >= c.until) { comboStage(c, "set"); say(c, "go"); tickCombo(c); return; }
    phase.textContent = (c.stage === "ready" ? "Get ready" : "Rest") + ` · next: ${where[0].toLowerCase()}${where.slice(1)}`;
    face.textContent = c.stage === "ready" ? String(left) : minutes(left);
  }
  function finishCombo(c: Combo) {
    clearInterval(c.timer);
    c.classList.remove("running");
    awake(c, false);
    c.querySelector("[data-combo-phase]")!.textContent = "Saving the workout…";
    const fields: Record<string, string> = { action: "log_premade", workout: c.dataset.workout!, steps: String(c.done) };
    c.querySelectorAll<HTMLSelectElement>("select").forEach((select, i) => { fields[`m${i}`] = select.value; });
    // Drawn again with this workout open, to show what was done.
    const address = new URL(location.href);
    address.searchParams.set("premade", c.dataset.workout!);
    address.hash = "premade";
    history.replaceState(history.state, "", address);
    send(fields);
  }

  // ---- Mobility (the user, 8 December 2026): Start workout gives a few seconds to get into position, then times the
  // hold; Pause times a rest; Resume gives the seconds again and the hold goes on from where it was; End workout saves
  // the total held, in whole seconds.
  const minutes = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  document.addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLElement>("[data-mob]");
    if (!button) return;
    const mob = button.closest(".pt-mobility") as Mob, action = button.dataset.mob;
    if (action === "start") {
      unlockSound();
      mob.labels = mob.dataset.exercises!.split("|");
      mob.held = 0;
      mob.querySelector<HTMLElement>("[data-mob-live]")!.hidden = mob.querySelector<HTMLElement>("[data-mob-end]")!.hidden = false;
      awake(mob, true);
      clearInterval(mob.timer);
      mob.timer = window.setInterval(() => tickMob(mob), 200);
      mobStage(mob, "position");
    } else if (action === "pause" && mob.stage === "hold") { mob.held += Date.now() - mob.since; mobStage(mob, "pause"); }
    else if (action === "resume" && mob.stage === "pause") mobStage(mob, "position");
    else if (action === "end" && mob.stage !== undefined) {
      if (mob.stage === "hold") mob.held += Date.now() - mob.since;
      clearInterval(mob.timer);
      awake(mob, false);
      const seconds = Math.floor(mob.held / 1000);
      mob.stage = "saving";
      if (!seconds) { redraw(); return; }
      mob.querySelector("[data-mob-phase]")!.textContent = "Saving the workout…";
      send({ action: "log_mobility", id: mob.dataset.plan!, day: mob.dataset.day!, h0: String(seconds) });
      return;
    }
    tickMob(mob);
  });
  function mobStage(mob: Mob, name: string) {
    mob.stage = name;
    mob.since = Date.now();
    mob.last = null;
    for (const part of mob.querySelectorAll<HTMLElement>("[data-mob-stage]")) part.hidden = part.dataset.mobStage !== name;
  }
  function tickMob(mob: Mob) {
    if (!mob.isConnected) { clearInterval(mob.timer); awake(mob, false); return; }
    if (!mob.labels || !["position", "hold", "pause"].includes(mob.stage)) return;
    const t = (Date.now() - mob.since) / 1000, label = mob.labels[0];
    const phase = mob.querySelector("[data-mob-phase]")!, face = mob.querySelector("[data-mob-clock]")!, detail = mob.querySelector("[data-mob-detail]")!;
    const held = Math.floor((mob.held + (mob.stage === "hold" ? Date.now() - mob.since : 0)) / 1000);
    if (mob.stage === "position") {
      const left = Math.max(0, Math.ceil(Number(mob.dataset.position) - t));
      if (left !== mob.last) {
        if (mob.last !== null && left >= 1 && left <= 3) say(mob, "count");
        mob.last = left;
      }
      if (!left) { mobStage(mob, "hold"); say(mob, "go"); tickMob(mob); return; }
      phase.textContent = mob.held ? "Get back into position" : "Get into position";
      face.textContent = String(left);
      detail.textContent = mob.held ? `${label} · held ${minutes(held)}` : label;
      return;
    }
    phase.textContent = mob.stage === "hold" ? `Hold · ${label}` : "Paused · rest";
    face.textContent = minutes(mob.stage === "hold" ? held : Math.floor(t));
    detail.textContent = mob.stage === "hold" ? "Tap Pause to rest" : `Held ${minutes(held)} · Resume to go on`;
  }
}
