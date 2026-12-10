// The force-curve fit: src/lib/fit.c compiled to WebAssembly (web/Makefile).
// fit_sessions(points, count, result) reads `count` points of three doubles (load in lb, first hold in s, weight) and
// writes five doubles (cmf, slope, r_squared, join, tail); it returns 0 when it finds no curve.

export const WINDOW = 60; // at most 60 points: fit.c's WINDOW

export type Point = readonly [load: number, hold: number, weight: number];
export type Coefficients = { cmf: number; slope: number; r_squared: number; join: number; tail: number };

type Exports = {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(bytes: number): number;
  fit_sessions(points: number, count: number, result: number): number;
};

export type Fit = (points: readonly Point[]) => Coefficients | null;

/** The fit from an instantiated fit.wasm. Its two buffers are reserved once and reused by every call. */
export function fitter(instance: WebAssembly.Instance): Fit {
  const x = instance.exports as unknown as Exports;
  x._initialize(); // a standalone WebAssembly "reactor" sets up its C runtime here
  const points = x.malloc(WINDOW * 3 * 8);
  const result = x.malloc(5 * 8);
  return (input) => {
    if (input.length > WINDOW) throw new RangeError(`The fit takes at most ${WINDOW} points.`);
    const memory = new Float64Array(x.memory.buffer);
    input.forEach((p, i) => memory.set(p, points / 8 + 3 * i));
    if (!x.fit_sessions(points, input.length, result)) return null;
    const [cmf, slope, r_squared, join, tail] = new Float64Array(x.memory.buffer, result, 5);
    return { cmf, slope, r_squared, join, tail };
  };
}

/** Fetch, compile and instantiate fit.wasm in the browser. */
export async function loadFit(url: string): Promise<Fit> {
  const { instance } = await WebAssembly.instantiateStreaming(fetch(url));
  return fitter(instance);
}
