// Session cues, as chosen in Settings: short beeps or buzzes for 3, 2, 1, a long one when a hold starts, a double one
// when it reaches its target. Tones are made here (Web Audio), no sound files. And the screen kept awake while a
// session runs.

let sound: AudioContext | null = null;

/** A page may play sound only after a tap: every session button calls this. */
export function unlockSound(): void {
  try {
    sound ??= new AudioContext();
    void sound.resume();
  } catch {
    sound = null;
  }
}

function tone(hertz: number, seconds: number, delay = 0): void {
  if (!sound) return;
  const start = sound.currentTime + delay;
  const oscillator = sound.createOscillator(), gain = sound.createGain();
  oscillator.frequency.value = hertz;
  gain.gain.setValueAtTime(0.3, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + seconds); // a soft end, no click
  oscillator.connect(gain).connect(sound.destination);
  oscillator.start(start);
  oscillator.stop(start + seconds);
}

export type Cue = "count" | "go" | "target" | "tick";

export function cue(kind: Cue, chosen: readonly string[]): void {
  if (chosen.includes("sound")) {
    if (kind === "tick") tone(1200, 0.04); // the metronome's toc
    else if (kind === "count") tone(660, 0.15);
    else if (kind === "go") tone(990, 0.6);
    else { tone(880, 0.18); tone(880, 0.18, 0.25); }
  }
  if (chosen.includes("vibrate") && navigator.vibrate && kind !== "tick") navigator.vibrate(kind === "count" ? 80 : kind === "go" ? 400 : [150, 100, 150]);
}

let awake: WakeLockSentinel | null = null, asking = false, wanted = false;

/** Keep the screen on while `on` and the page is visible; the browser drops the lock when the page is hidden, so it
 *  is asked for again when the page comes back. */
export async function keepAwake(on: boolean = wanted): Promise<void> {
  wanted = on;
  const want = on && document.visibilityState === "visible";
  if (want && !awake && !asking && "wakeLock" in navigator) {
    asking = true;
    try {
      awake = await navigator.wakeLock.request("screen");
      awake.addEventListener("release", () => { awake = null; });
    } catch {
      awake = null;
    }
    asking = false;
  } else if (!want && awake) {
    void awake.release();
    awake = null;
  }
}
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => void keepAwake());
