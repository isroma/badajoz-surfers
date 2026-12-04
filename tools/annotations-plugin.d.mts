import type { Plugin } from "vite";
/** Dev-server endpoint that saves playtest notes into `dir` (see annotations-plugin.mjs). */
export function playtestAnnotations(dir?: string): Plugin;
