// node tools/dl/downloads.mjs — how many times each build has been fetched.
//
// The Worker counts every .apk it serves in `dlcount:<file>` (worker.js): a
// number, the first and last time, and the build's name when it was the
// latest. This reads them back, newest first. CLOUDFLARE_API_TOKEN comes from
// the environment and is never printed.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const kv = (...a) => {
  const r = spawnSync("npx", ["wrangler", "kv", "key", ...a, "--binding", "FILES", "--remote",
                              "--config", join(here, "wrangler.toml")], { encoding: "utf8", shell: true });
  if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }
  return String(r.stdout || "").replace(/^﻿/, "");
};
const json = (s) => JSON.parse(s.slice(s.search(/[[{]/)));

const keys = json(kv("list", "--prefix", "dlcount:")).map((k) => k.name);
const rows = keys.map((k) => ({ file: k.slice("dlcount:".length), ...json(kv("get", k)) }))
  .sort((a, b) => b.last - a.last);
const day = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");
if (!rows.length) console.log("no downloads counted yet");
for (const r of rows) {
  console.log(`${String(r.n).padStart(4)}  ${r.build || r.file}  first ${day(r.first)}  last ${day(r.last)} UTC`);
}
console.log(`${rows.reduce((n, r) => n + r.n, 0)} downloads over ${rows.length} build${rows.length === 1 ? "" : "s"}`);
