import { mount } from "svelte";
import App from "./App.svelte";
import "./style.css";
// WeighIn (previews only for now): its styles and photo stay out of the Production build.
if (__VARIANT__ !== "production") import("./weighin/weighin.css");
import { registerWorker } from "./lib/update";

mount(App, { target: document.getElementById("app")! });
registerWorker().catch(() => {});
