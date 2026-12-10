# OpenGrip

An app for isometric grip training: force curves fitted from your holds, a session timer that prescribes loads and
hold targets, training modes, a Recap of your progress, an activity log, daily habits and Physical training.

It is a web app (`web/`) that works offline and keeps every record on the device: nothing is sent anywhere. Svelte and
TypeScript built with Vite, the force-curve fit in C compiled to WebAssembly, SQLite in the browser's private storage
(OPFS), and a service worker that keeps the app's files for offline use. On a phone, add it to the Home Screen and open
it from there.

## Building and running

Needs Node 22.23+ (or 24.22+, 26.12+) and `make`. The Makefile looks for Node in `~/.local/opt` first; set `NODE_DIR`
to the folder holding `node` to use another one. Emscripten is needed only to rebuild `web/src/lib/fit.wasm` after
changing `fit.c` (`EMCC`); the built module is committed.

```bash
make -C web preview     # the Production build on http://localhost:8050/
make -C web build       # the Production build in web/dist/
make -C web test        # type checks
```

`web/dist/` is a set of static files: serve it from any static host over HTTPS, with every unknown path answered by
`index.html`. `web/public/_headers` holds the security headers to send with it (the format Cloudflare and Netlify read).

The build variants `next` and `ref` (`make -C web build-next`, `build-ref`) add the experimental features, among them
WeighIn, a weight and calorie diary; `ref` starts with the newest Grip Gains export found in the project folder
(`grip_gains_sessions_*.csv`). The Production build leaves them out.

## Layout

- `web/src/`: the app: `data/` (sessions, the store, the fit, dates and number formats), `training/` (zones and
  prescriptions), `app/` (what each page shows and what each action does), `physical/` (Physical training, the
  activity log and habits), `weighin/` (WeighIn), `pages/` (Svelte components), `ui/` (charts and browser behaviour),
  `db/` (the database worker and its tables), `lib/` (`fit.c`, its WebAssembly build and the update check).
- `web/public/`: icons, the security headers and the licence texts of everything the app ships.
- `web/scripts/sw.mjs`: writes the service worker that keeps the app's files for offline use.
- `resources/`: the FAQ texts.

## Licence

OpenGrip's own code is under the [MIT License](LICENSE). Bundled third-party components carry their own
[licence notices](web/public/licenses/README.txt).
