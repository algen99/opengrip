// Updates, from Settings → Check for update or the update notice at opening: the page allows a new version for ten
// minutes, the browser fetches it, and once it is installed it takes over and the page reloads. The service worker
// (sw.js, written by scripts/sw.mjs) refuses the browser's own background checks. The records stay on the device: an
// update replaces the app's files only.
export const UPDATE_GATE = "update-gate"; // a cache holding the moment the page last allowed an update

export async function registerWorker(): Promise<void> {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;
  await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
}

function installed(registration: ServiceWorkerRegistration): Promise<ServiceWorker | null> {
  const worker = registration.installing;
  if (!worker) return Promise.resolve(registration.waiting);
  return new Promise((resolve) => {
    const changed = () => {
      if (worker.state === "installed") resolve(worker);
      if (worker.state === "redundant") resolve(null);
    };
    worker.addEventListener("statechange", changed);
    changed();
  });
}

/** Whether the server has a version this device does not run, asked at each opening while online (the user,
 *  8 December 2026): the server's version.json against the cache of the running version (scripts/sw.mjs names it
 *  "opengrip-" + its build), or a version already installed and waiting. Nothing is downloaded but version.json. */
export async function updateAvailable(): Promise<boolean> {
  if (!navigator.onLine) return false;
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration?.active) return false;
  return registration.waiting !== null || (await serverNewer());
}

/** Whether the server's version.json names a version whose files this device has not cached. A failed installation
 *  can leave its cache behind empty (addAll stores all or nothing), which does not count. */
async function serverNewer(): Promise<boolean> {
  const response = await fetch("/version.json", { cache: "no-store" });
  if (!response.ok) return false;
  const { version } = (await response.json()) as { version?: unknown };
  if (typeof version !== "string") return false;
  const name = "opengrip-" + version;
  return !(await caches.has(name)) || (await (await caches.open(name)).keys()).length === 0;
}

/** The answer shown under Check for update. */
export async function checkForUpdate(): Promise<string> {
  const registration = await navigator.serviceWorker?.getRegistration();
  if (!registration) return "Updates are unavailable here.";
  const failed = "No connection: you can keep training.";
  if (!navigator.onLine) return failed;
  let waiting: ServiceWorker | null;
  try {
    await (await caches.open(UPDATE_GATE)).put("/allowed", new Response(String(Date.now())));
    await registration.update();
    waiting = registration.waiting ?? (await installed(registration));
  } catch {
    return failed;
  }
  // No new version installed: either there is none, or the server has one that failed to download or install (a
  // dropped connection, too little storage). The second used to read "This is the latest version" too (the user's phone
  // on 0.3.34, 8 December 2026).
  if (!waiting) {
    const newer = await serverNewer().catch(() => false);
    return newer ? "A new version is out but could not be installed. Try again on Wi-Fi; if it keeps failing, free some storage on this device. Your records are safe." : "This is the latest version.";
  }
  navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
  waiting.postMessage("take-over");
  return "Updating…";
}
