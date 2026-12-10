import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { svelte } from "@sveltejs/vite-plugin-svelte";

import { defineConfig } from "vite";

// OPENGRIP_VARIANT: "production" (the public app), "next" (preview, empty) or "ref" (preview with the reference data).
// The tests build as a preview, so WeighIn (previews only) is in them; a test turns it off as Production does.
const variant = process.env.OPENGRIP_VARIANT ?? (process.env.VITEST ? "next" : "production");
const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
// The commit shown next to the version in Settings; "no commit" for a copy without git history (a downloaded zip).
let commit = "no commit";
try {
  commit = execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
} catch { /* not a git checkout */ }

export default defineConfig({
  plugins: [svelte()],
  define: { __VERSION__: JSON.stringify(`${version} (${commit})`), __VARIANT__: JSON.stringify(variant) },
  build: { outDir: variant === "production" ? "dist" : `dist-${variant}`, emptyOutDir: true, sourcemap: false,
           assetsInlineLimit: 0, target: "es2022" },
  worker: { format: "es" },
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
});
