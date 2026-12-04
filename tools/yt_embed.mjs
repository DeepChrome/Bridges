/* Which of these YouTube videos play inside the app's player?
 *
 * oEmbed answering 200 says nothing about embedding (CLAUDE.md §23): a video
 * the owner has refused to embed fails only once the real player starts, with
 * error 101 or 150. So this drives the real player, on the app's own host page
 * (lifted out of native/src/youtube.js, as tools/yt_captions.mjs does), and
 * reports for each id: playable or the error, and the caption tracks it has.
 *
 *   node tools/yt_embed.mjs              # every Picks card with a video (core/media.js)
 *   node tools/yt_embed.mjs <id> …       # these
 *   node tools/yt_embed.mjs --json out.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "native/src/youtube.js");

const args = process.argv.slice(2);
const jsonAt = args.indexOf("--json");
const out = jsonAt >= 0 ? args[jsonAt + 1] : null;
let ids = args.filter((a, k) => !a.startsWith("--") && k !== jsonAt + 1);
if (!ids.length) {
  const { MEDIA } = await import(pathToFileURL(join(ROOT, "core/media.js")).href);
  ids = [...new Set(MEDIA.flatMap((g) => g.items.map((x) => x.yt).filter(Boolean)))];
}

function pageBuilder() {
  const src = readFileSync(SRC, "utf8").replace(/\r\n/g, "\n");
  const m = src.match(/const page = \(videoId, captions\) => `([\s\S]*?)`;\n\nexport const YouTube/);
  if (!m) throw new Error("could not find the page template in " + SRC);
  const num = (name) => Number((src.match(new RegExp("const " + name + " = (\\d+);")) || [])[1]);
  // eslint-disable-next-line no-new-func
  const make = new Function("videoId", "captions", "ORIGIN", "SHRINK", "CROP", "return `" + m[1] + "`;");
  return (videoId, captions, origin) => make(videoId, captions, origin, num("SHRINK"), num("CROP"));
}

async function probe(browser, build, origin, id) {
  const page = await browser.newPage({ viewport: { width: 390, height: 300 } });
  await page.addInitScript((o) => {
    if (location.origin !== o) return;
    window.__msgs = [];
    window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) };
  }, origin);
  await page.route(`${origin}/**`, (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: build(id, true, origin) }));
  await page.goto(`${origin}/player`);
  const res = { id, ok: false, error: null, len: 0, tracks: [] };
  try {
    await page.waitForFunction(() => window.__msgs.some((m) => m.type === "ready" || m.type === "error"), null, { timeout: 25000 });
    const ready = await page.evaluate(() => window.__msgs.find((m) => m.type === "ready"));
    if (ready) {
      res.len = ready.len;
      await page.evaluate(() => window.brSeek(30, 0));
      // An embed refusal can arrive only after ready (error 150/152): give it time.
      await page.waitForTimeout(8000);
      const err = await page.evaluate(() => window.__msgs.find((m) => m.type === "error"));
      if (err) res.error = err.code;
      else {
        res.ok = await page.evaluate(() => window.__msgs.some((m) => m.type === "state" && m.playing));
        res.tracks = await page.evaluate(() => {
          try { return (window.player.getOption("captions", "tracklist") || []).map((t) => t.languageCode + (t.kind ? `:${t.kind}` : "")); }
          catch (e) { return []; }
        });
      }
    } else {
      res.error = (await page.evaluate(() => window.__msgs.find((m) => m.type === "error"))).code;
    }
  } catch (e) {
    res.error = "timeout";
  }
  await page.close();
  return res;
}

const build = pageBuilder();
const server = createServer((req, res) => { res.statusCode = 404; res.end(); });
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
const results = [];
try {
  for (const id of ids) {
    const r = await probe(browser, build, origin, id);
    results.push(r);
    console.log(`${id}  ${r.ok ? "plays" : `refused (${r.error})`}  ${Math.round(r.len / 60000)} min  ${r.tracks.join(",")}`);
  }
} finally {
  await browser.close();
  server.close();
}
console.log(`\n${results.filter((r) => r.ok).length} of ${results.length} play in the app`);
if (out) writeFileSync(out, JSON.stringify(results, null, 1));
