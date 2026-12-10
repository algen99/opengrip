// Daily stretching (the user, 3 December 2026): a few upper-body and lower-body stretches proposed each day, held for
// 10–20 deep belly breaths, in the Launcher's habit named Stretching (the user, 3 December 2026): its row opens on the
// day's stretches, each ticked on this device, and today's box fills only once all are ticked.
//
// The proposals cycle: each list is shuffled into a round, the days take consecutive stretches from the rounds, and a
// new round starts, shuffled again, only once every stretch has come up. A round's first stretches are kept apart
// from the previous round's last ones, so a day never shows one stretch twice and no stretch comes back before its
// round is over. Everything follows from the date, so nothing is stored.
import { daysBetween } from "../data/days";
import { escapeHtml as escape } from "../ui/html";

export const STRETCHES: Record<"Upper body" | "Lower body", Record<string, string>> = {
  "Upper body": {
    "Lat stretch": "Hold a bar or door frame overhead, sit the hips back and down, and let the side of your back lengthen. One side, then the other.",
    "Y stretch": "Kneel facing a low surface, hands on it in a Y, and let the chest sink towards the floor, ribs down and neck long.",
    "Neck rotation": "Sit tall and turn the head slowly to one side as far as is easy, chin level; then to the other side.",
    "Neck extension/flexion": "Sit tall; lower the chin towards the chest, then slowly look up to the ceiling, without forcing either end.",
    "Wrist stretch": "On hands and knees with the fingers pointing to the knees, lean back gently until the palms and wrists stretch; then with the backs of the hands down.",
    "Forearm stretch": "Arm straight in front, palm up: draw the fingers down and back with the other hand. Then palm down, fingers towards you.",
    "Doorway chest stretch": "Forearm on a door frame, elbow at shoulder height; step through until the chest opens. One side, then the other.",
    "Cross-body shoulder": "Pull one straight arm across the chest with the other hand, the shoulder kept down. Then the other arm.",
    "Overhead triceps": "Hand behind the head, elbow pointing up; ease the elbow back with the other hand. Then the other arm.",
    "Thread the needle": "On all fours, slide one arm under the body along the floor until the shoulder and temple rest down, turning the upper back. Then the other side.",
    "Child's pose reach": "Kneel, sit back towards the heels and reach the arms long in front; walk the hands to one side to stretch the opposite side of the back.",
    "Thoracic extension": "Lie with the upper back over a foam roller or the edge of a bench, hands behind the head, and let the chest open over it.",
    "Sleeper stretch": "Lie on one side with the lower upper arm on the floor at 90°, elbow bent; press the forearm gently down towards the floor with the other hand.",
    "Shoulder dislocates": "Hold a stick, band or towel wide; take the straight arms over the head and behind you, then back, slowly.",
    "German hang": "From rings or a bar, turn through to hang behind you with straight arms, feet supported on the floor; lower only as far as is easy.",
    "Upper trap stretch": "Sit tall with one hand under the seat; tilt the ear towards the other shoulder. Then the other side.",
    "Behind-back clasp": "Clasp the hands behind the back, arms straight, and lift them away from you while the chest stays up.",
    "Prayer stretch": "Palms together in front of the chest, fingers up; lower the hands slowly while the palms stay pressed together.",
    "Open book": "Lie on one side, knees bent and arms out in front; open the top arm across to the other side, eyes following the hand. Then the other side.",
    "Biceps wall stretch": "Palm on a wall behind you at shoulder height, arm straight; turn the body away from it. Then the other arm.",
    "Cat-cow": "On all fours, hands under the shoulders and knees under the hips: round the back up, chin to the chest, then let the belly sink and look up, chest forward. One breath each way.",
  },
  "Lower body": {
    "Hip internal rotation": "Sit with the knees bent and the feet wider than the hips, hands on the floor behind you; let both knees fall inward towards the floor, feet staying where they are.",
    "Calf stretch": "Hands on a wall, one leg back, heel down and knee straight; lean in. Bend the back knee a little for the lower calf.",
    "Relaxed lunge": "Lunge with the back knee on the floor and let the hips sink forward and down, trunk upright and relaxed.",
    "Floor quad": "Lie on your side, hold the top foot and draw the heel to the buttock, knees together and the hip pushed forward.",
    "Half bridge": "Lie on your back, knees bent, and lift the hips; hold at the top with the glutes tight and the ribs down.",
    "Toe stretch": "Kneel with the toes tucked under and sit back towards the heels; lean forward to ease off.",
    "Seated piriformis": "Sit tall, cross one ankle over the other knee and lean forward from the hips with a straight back.",
    "Elephant walks": "Fold forward with the hands on the floor or the shins; bend one knee and straighten the other, alternating slowly.",
    "Couch stretch": "Back knee at the base of a wall or couch, shin up against it, front foot forward; squeeze the glute and lift the chest.",
    "Pigeon pose": "From all fours, bring one knee forward behind the wrist and slide the other leg back; square the hips and fold over the front leg.",
    "Frog stretch": "On all fours, slide the knees wide, shins parallel and ankles in line with the knees; rock the hips gently back.",
    "Forward fold": "Stand with the feet hip-width apart and fold forward from the hips, knees soft, letting the head and arms hang; straighten the legs only as far as the back stays relaxed.",
    "Deep squat hold": "Sit in the bottom of a squat, heels down, and push the knees out with the elbows; hold on to something if needed.",
    "Supine hamstring": "Lie on your back, one leg up held behind the thigh or with a strap, the other leg flat on the floor. Then the other leg.",
    "90/90 hip switch": "Sit with both knees bent at 90°, one leg in front and one to the side; turn the knees over slowly to switch sides.",
    "Figure-four on the back": "Lie on your back, cross one ankle over the other knee and pull the bottom thigh towards the chest. Then the other side.",
    "Adductor rock-back": "Kneel on one knee with the other leg straight out to the side, foot flat; rock the hips back and forth. Then the other side.",
    "Lizard": "From a lunge, place both hands inside the front foot and let the hips sink; lower the elbows towards the floor if it is easy. Then the other side.",
    "Standing IT band": "Cross one foot behind the other and lean the hips out to the side of the back leg, the arm on that side overhead. Then the other side.",
    "Ankle dorsiflexion": "Kneel in a half lunge with the front foot close to a wall; drive the knee forward over the toes towards the wall, heel down. Then the other foot.",
    "Seated hamstring": "Sit with one leg straight and the other bent in, sole against the thigh; fold over the straight leg with a long back. Then the other side.",
    "Lying spinal twist": "Lie on your back, knees bent, and let them drop to one side while the shoulders stay on the floor. Then the other side.",
    "Tibialis stretch": "Kneel with the tops of the feet flat on the floor and sit back towards the heels; lift the knees a little for more.",
    "Knees-to-chest": "Lie on your back, hug both knees in towards the chest and rock gently.",
    "Cossack squat hold": "Stand wide and sit into one leg, the other straight with the toes up; keep the heel of the bent leg down. Then the other side.",
    "World's greatest stretch": "From a lunge, put the elbow on the side of the front foot down inside it, then turn that arm up to the ceiling. Then the other side.",
  },
};

/** Stretches a day for each list unless chosen otherwise (the user, 8 December 2026: at least 1, at most half the
 *  list, so rounds can be kept apart). */
export const PER_DAY: Record<keyof typeof STRETCHES, number> = { "Upper body": 3, "Lower body": 4 };
export const maxPerDay = (list: keyof typeof STRETCHES) => Math.floor(Object.keys(STRETCHES[list]).length / 2);
/** The preference holding a list's stretches a day. */
export const PER_DAY_KEY: Record<keyof typeof STRETCHES, string> = { "Upper body": "stretch_upper", "Lower body": "stretch_lower" };
const EPOCH = "2024-01-01";

/** mulberry32, a small seeded 32-bit generator (public domain, T. Ettinger): the same round for the same date. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rounds = new Map<string, string[][]>();
/** Round `n` of a list with `k` stretches a day: a Fisher–Yates shuffle, its first stretches moved off the previous
 *  round's last ones. */
function round(list: keyof typeof STRETCHES, n: number, k: number): string[] {
  const known = rounds.get(`${list}/${k}`) ?? [];
  rounds.set(`${list}/${k}`, known);
  const names = Object.keys(STRETCHES[list]), apart = k - 1;
  for (let r = known.length; r <= n; r++) {
    const next = generator(r * 7919 + names.length), order = [...names];
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const tail = r ? known[r - 1].slice(-apart) : [];
    const head: string[] = [];
    for (const name of order) if (head.length < apart && !tail.includes(name)) head.push(name);
    known.push([...head, ...order.filter((name) => !head.includes(name))]);
  }
  return known[n];
}

/** The day's `k` stretches of a list: the next ones in the rounds. */
export function stretchesOn(day: string, list: keyof typeof STRETCHES, k = PER_DAY[list]): string[] {
  const size = Object.keys(STRETCHES[list]).length;
  const start = Math.max(0, daysBetween(EPOCH, day)) * k;
  return Array.from({ length: k }, (_, i) => round(list, Math.floor((start + i) / size), k)[(start + i) % size]);
}

/** The day's stretches, each a button turning green when done (no tick circle, the user, 8 December 2026) with a ? for
 *  how it is done (the ticks are applied in the browser, markStretches); `counts`
 *  how many of each list. */
export function stretchList(today: string, counts: Record<keyof typeof STRETCHES, number> = PER_DAY): string {
  return (Object.keys(STRETCHES) as (keyof typeof STRETCHES)[]).map((list) => `<fieldset class="pt-stretch-list"><legend>${list}</legend>`
    + stretchesOn(today, list, counts[list]).map((name) => `<div class="pt-stretch-row"><button type="button" class="pt-stretch" data-stretch="${escape(name)}" aria-pressed="false">`
      + `${escape(name)}</button><details class="info pt-exercise-help" name="stretch-help"><summary aria-label="About ${escape(name)}">?</summary>`
      + `<p>${escape(STRETCHES[list][name])}</p></details></div>`).join("") + "</fieldset>").join("");
}
