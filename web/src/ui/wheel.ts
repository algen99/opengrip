// Wheels: a number box with data-wheel-max, or a select in a Physical training form, gets a
// scrolling wheel of its values after it (scroll, swipe or tap one); the value in the middle is chosen and written
// back to the field. data-wheel-min starts it above one step, data-wheel-label names it; a compact wheel
// (data-compact-wheel) keeps only the values near the chosen one and is built when it can be seen.

export function buildWheel(input: HTMLInputElement | HTMLSelectElement, stepOverride = ""): void {
  const compact = input.hasAttribute("data-compact-wheel");
  if (compact && !input.offsetWidth) return;
  input.parentElement?.querySelector(".wheel")?.remove();
  const choices = input instanceof HTMLSelectElement ? input.options : null;
  const step = Number(stepOverride || (input as HTMLInputElement).step) || 0.5;
  const max = Number(input.dataset.wheelMax);
  const decimals = (String(step).split(".")[1] || "").length;
  const wheel = document.createElement("div");
  wheel.className = "wheel";
  wheel.setAttribute("role", "listbox");
  wheel.setAttribute("aria-label", input.dataset.wheelLabel || (choices ? input.labels?.[0]?.firstChild?.textContent?.trim() || input.name : "Load"));
  wheel.tabIndex = 0;
  const addItem = (value: string, label: string) => {
    const item = document.createElement("div");
    item.className = "wheel-item";
    item.textContent = label;
    item.dataset.value = value;
    wheel.append(item);
  };
  const min = Number(input.dataset.wheelMin ?? step);
  const fillNumbers = (value: number) => {
    // Rep and week limits can be large: a compact wheel keeps only nearby values.
    const low = compact ? Math.max(min, value - 24) : min;
    const high = compact ? Math.min(max, value + 24) : max;
    wheel.replaceChildren();
    for (let i = Math.round(low / step); i * step <= high + 1e-9; i++) {
      const number = (i * step).toFixed(decimals);
      addItem(number, String(Number(number)));
    }
  };
  if (choices) for (const option of choices) addItem(option.value, option.textContent ?? "");
  else fillNumbers(Number(input.value));
  input.after(wheel);
  input.classList.add("wheel-backed");
  let items = [...wheel.children] as HTMLElement[];
  if (!items.length) return;
  const centred = () => {
    const middle = wheel.scrollTop + wheel.clientHeight / 2;
    return items.reduce((best, item) => (Math.abs(item.offsetTop + item.offsetHeight / 2 - middle)
      < Math.abs(best.offsetTop + best.offsetHeight / 2 - middle) ? item : best), items[0]);
  };
  const mark = (item: HTMLElement) => items.forEach((other) => other.classList.toggle("on", other === item));
  const place = (item: HTMLElement, smooth: boolean) =>
    wheel.scrollTo({ top: item.offsetTop + item.offsetHeight / 2 - wheel.clientHeight / 2, behavior: smooth ? "smooth" : "instant" });
  const value = Number(input.value);
  const current = choices ? items[(input as HTMLSelectElement).selectedIndex]
    : items.reduce((best, item) => (Math.abs(Number(item.dataset.value) - value) < Math.abs(Number(best.dataset.value) - value) ? item : best), items[0]);
  place(current, false);
  mark(current);
  if ((compact || choices || input.closest(".duration-wheels, .pt-duration")) && input.form) {
    // The value in the middle when the form is sent, even within the moment before it settles.
    input.form.addEventListener("formdata", (event) => { if (wheel.isConnected && wheel.clientHeight) event.formData.set(input.name, centred().dataset.value!); });
  }
  let settle = 0;
  wheel.addEventListener("scroll", () => {
    const item = centred();
    mark(item);
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      if (input.value === item.dataset.value) return;
      input.value = item.dataset.value!;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (compact && ((Number(items[0].dataset.value) > min && items.indexOf(item) < 6)
          || (Number(items.at(-1)!.dataset.value) < max && items.indexOf(item) >= items.length - 6))) {
        fillNumbers(Number(input.value));
        items = [...wheel.children] as HTMLElement[];
        const active = items.find((option) => option.dataset.value === input.value)!;
        place(active, false);
        mark(active);
      }
    }, 120);
  });
  wheel.addEventListener("click", (event) => {
    const item = (event.target as Element).closest<HTMLElement>(".wheel-item");
    if (item) place(item, true);
  });
  wheel.addEventListener("keydown", (event) => {
    const at = items.indexOf(centred());
    const i = at + (event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0);
    if (i !== at && items[i]) { event.preventDefault(); place(items[i], true); }
  });
}

/** Every wheel of a page drawn as HTML that is not built yet. */
export function buildWheels(root: ParentNode): void {
  for (const input of root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[data-wheel-max]:not(.wheel-backed), .pt-form select:not(.wheel-backed)")) {
    buildWheel(input);
  }
}

/** A compact wheel inside a closed section is built when the section opens. */
export function installWheels(): void {
  document.addEventListener("toggle", (event) => {
    const details = event.target as HTMLDetailsElement;
    if (!details.open) return;
    for (const input of details.querySelectorAll<HTMLInputElement>("input[data-compact-wheel]:not(.wheel-backed)")) buildWheel(input);
  }, true);
}

/** A Svelte action: the box's wheel, built once it can be seen (after the page is drawn, or when its closed section
 *  opens), and again when its step changes. */
export function wheel(input: HTMLInputElement, step: string) {
  let pending = 0;
  const closed = () => input.closest<HTMLDetailsElement>("details:not([open])");
  const opened = (event: Event) => { if ((event.target as HTMLDetailsElement).open) schedule(); };
  function schedule() {
    cancelAnimationFrame(pending);
    const section = closed();
    if (section) { section.addEventListener("toggle", opened, { once: true }); return; }
    pending = requestAnimationFrame(() => setTimeout(() => buildWheel(input, step)));
  }
  schedule();
  return {
    update(next: string) { step = next; schedule(); },
    destroy() { cancelAnimationFrame(pending); closed()?.removeEventListener("toggle", opened); input.parentElement?.querySelector(".wheel")?.remove(); },
  };
}
