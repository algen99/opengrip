/// <reference types="svelte" />
/// <reference types="vite/client" />
declare const __VERSION__: string;
declare const __VARIANT__: "production" | "ref" | "next";
declare module "*.sql?raw" { const text: string; export default text; }
