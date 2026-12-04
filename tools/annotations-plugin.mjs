/**
 * Dev-server endpoint for playtest notes (`npm run dev` only): the game's annotate overlay (press F
 * while playing) posts a screenshot and a comment here, and they are written into the working
 * copy as `playtest/<run>/NN.jpg` plus `playtest/<run>/notes.md` (one entry per note, in order).
 * A run is one page load. Nothing here ships: the plugin only exists on the dev server.
 */
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const SAFE = /^[0-9A-Za-z_-]{1,40}$/;

export function playtestAnnotations(dir = "playtest") {
  return {
    name: "playtest-annotations",
    apply: "serve",
    configureServer(server) {
      const root = resolve(server.config.root, dir);
      server.middlewares.use("/__annotate", (req, res) => {
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          try {
            const note = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            if (!SAFE.test(note.run) || !Number.isInteger(note.n) || note.n < 1 || note.n > 999) throw new Error("bad run or number");
            const folder = join(root, note.run);
            mkdirSync(folder, { recursive: true });
            const file = `${String(note.n).padStart(2, "0")}.jpg`;
            const b64 = note.image.replace(/^data:image\/jpeg;base64,/, "");
            writeFileSync(join(folder, file), Buffer.from(b64, "base64"));
            const notes = join(folder, "notes.md");
            if (!existsSync(notes)) writeFileSync(notes, `# Playtest ${note.run}\n\n`);
            const meta = Object.entries(note.meta).map(([k, v]) => `${k}: ${String(v)}`).join(" · ");
            appendFileSync(notes, `## ${String(note.n).padStart(2, "0")} — ${file}\n\n${note.comment.trim() || "(no comment)"}\n\n_${meta}_\n\n`);
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ ok: true, path: `${dir}/${note.run}/${file}` }));
          } catch (error) {
            res.statusCode = 400;
            res.end(JSON.stringify({ ok: false, error: String(error) }));
          }
        });
      });
    },
  };
}
