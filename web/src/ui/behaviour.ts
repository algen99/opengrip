// What every page does in the browser: the menu closes on a tap outside it or on a choice in it, the view switch
// hides while scrolling down, a horizontal swipe changes view, an info popup stays inside its card,
// and a long press on a session button is the tap it was meant to be.

export function installBehaviour(): void {
  // A menu in a form marked data-autosubmit saves as soon as it changes (Settings: the muscle a device trains).
  document.addEventListener("change", (event) => {
    const field = event.target as HTMLSelectElement;
    if (field.matches?.("form[data-autosubmit] select")) field.form!.requestSubmit();
  });

  document.addEventListener("click", (event) => {
    const menu = document.querySelector<HTMLDetailsElement>(".nav-menu[open]");
    // Also on a choice in it: the header stays across pages, so the menu would otherwise stay open.
    const target = event.target as Element;
    if (menu && (!menu.contains(target) || target.closest?.(".nav-menu nav a"))) menu.open = false;
  }, true);

  let lastScroll = window.scrollY, downward = 0, settle = 0;
  window.addEventListener("scroll", () => {
    const current = Math.max(0, window.scrollY);
    const delta = current - lastScroll;
    lastScroll = current;
    const control = document.querySelector(".training-switch[data-auto-hide]");
    if (!control || !delta) return;
    downward = delta > 0 ? downward + delta : 0;
    control.classList.toggle("scrolling", downward >= 64);
    clearTimeout(settle);
    settle = window.setTimeout(() => {
      downward = 0;
      control.classList.remove("scrolling");
    }, 700);
  }, { passive: true });

  // Keep each explanation inside its card as the title wraps or the card changes height.
  const helpBounds = new ResizeObserver((entries) => {
    for (const { target: panel } of entries) {
      for (const popup of panel.querySelectorAll<HTMLElement>(".info[open] .info-pop")) {
        const room = panel.getBoundingClientRect().bottom - popup.getBoundingClientRect().top - 2;
        popup.style.setProperty("--help-room", `${Math.max(0, room)}px`);
      }
    }
  });
  document.addEventListener("toggle", (event) => {
    const info = event.target as HTMLDetailsElement;
    if (!info.matches?.(".info")) return;
    const panel = info.closest(".panel");
    if (!panel) return;
    if (info.open) helpBounds.observe(panel);
    else helpBounds.unobserve(panel);
  }, true);

  // Horizontal gestures move between the training views, except on form controls and scrollable parts.
  const tabsFor = (target: EventTarget | null): Element | null => {
    const element = target as Element;
    if (!element?.closest || element.closest("input, select, textarea, label, button, a, details:not(.pt-method), .wheel, .time-rail, .table-wrap, .pt-block-row, .pt-week-strip, .pt-carousel, .pt-carousel-dots")) return null;
    return element.closest("main")?.querySelector(".training-switch") ?? null;
  };
  const move = (tabs: Element, forward: boolean) => {
    const current = tabs.querySelector("[aria-current]");
    ((forward ? current?.nextElementSibling : current?.previousElementSibling) as HTMLElement | null)?.click();
  };
  let swipe: { tabs: Element; start: Touch } | null = null;
  document.addEventListener("touchstart", (event) => {
    const tabs = tabsFor(event.target);
    swipe = tabs && event.touches.length === 1 ? { tabs, start: event.touches[0] } : null;
  }, { passive: true });
  document.addEventListener("touchcancel", () => { swipe = null; });
  document.addEventListener("touchend", (event) => {
    if (!swipe) return;
    const { tabs, start } = swipe;
    swipe = null;
    const dx = event.changedTouches[0].clientX - start.clientX, dy = event.changedTouches[0].clientY - start.clientY;
    if (Math.abs(dx) >= 60 && Math.abs(dx) > 2 * Math.abs(dy)) move(tabs, dx < 0);
  }, { passive: true });
  let travel = 0, switched = false, pause = 0;
  document.addEventListener("wheel", (event) => {
    const tabs = tabsFor(event.target);
    if (!tabs || event.ctrlKey || Math.abs(event.deltaX) <= 2 * Math.abs(event.deltaY)) return;
    event.preventDefault();
    clearTimeout(pause);
    pause = window.setTimeout(() => { travel = 0; switched = false; }, 200);
    travel += event.deltaX * (event.deltaMode === 1 ? 16 : 1);
    if (!switched && Math.abs(travel) >= 60) {
      switched = true;
      move(tabs, travel > 0);
    }
  }, { passive: false });

  // On a touch screen a press held a little long (a tired hand on Hit failure) opens a context menu instead of
  // clicking: the session's buttons and the slices' start links take it as a tap. A mouse's right click keeps its menu.
  document.addEventListener("contextmenu", (event) => {
    const target = (event.target as Element).closest?.("form[data-swap] button, a.go");
    if (!target || (event as PointerEvent).pointerType !== "touch") return;
    event.preventDefault();
    if (target instanceof HTMLElement) target.click();
    else target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}
