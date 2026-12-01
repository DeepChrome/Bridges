/* Does the chosen speed hold when the video itself drops back to 1?
 *
 * The owner's phone (2026-12-01): after a pause, a skip, a sheet or the screen
 * going dark the video plays at 1.0 while the speed still reads 0.5 — and the
 * player goes on *reporting* 0.5, so asking it finds nothing to fix. This
 * reproduces exactly that in a real player: it serves the app's own host page
 * (lifted out of native/src/youtube.js), chooses 0.5, then sets the <video>
 * element inside YouTube's frame back to 1 behind the player's back, and
 * measures how fast the video really moves afterwards.
 *
 *   node tools/yt_rate.mjs [videoId] [--headed]
 *
 * Run it after touching the rate code in youtube.js.
 */
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "native/src/youtube.js");
const args = process.argv.slice(2);
const headed = args.includes("--headed");
const videoId = args.find((a) => !a.startsWith("--")) || "38dpdR7Nq-0";

function pageBuilder() {
  const src = readFileSync(SRC, "utf8").replace(/\r\n/g, "\n");
  const m = src.match(/const page = \(videoId, captions\) => `([\s\S]*?)`;\n\nexport const YouTube/);
  if (!m) throw new Error("could not find the page template in " + SRC);
  const num = (name) => Number((src.match(new RegExp("const " + name + " = (\\d+);")) || [])[1]);
  // eslint-disable-next-line no-new-func
  const make = new Function("videoId", "captions", "ORIGIN", "SHRINK", "CROP", "return `" + m[1] + "`;");
  return (origin) => make(videoId, false, origin, num("SHRINK"), num("CROP"));
}

let pass = 0, fail = 0;
const ok = (cond, label, detail) => {
  console.log(`  ${cond ? "pass" : "FAIL"}  ${label}${detail !== undefined ? `  ${detail}` : ""}`);
  cond ? pass++ : fail++;
};

const frameOf = (page) => page.frames().find((f) => /youtube\.com\/embed/.test(f.url()));
// How fast the video moves: its clock against the wall's, over `ms`.
async function pace(page, ms = 4000) {
  const a = await page.evaluate(() => [window.player.getCurrentTime(), Date.now()]);
  await page.waitForTimeout(ms);
  const b = await page.evaluate(() => [window.player.getCurrentTime(), Date.now()]);
  return (b[0] - a[0]) / ((b[1] - a[1]) / 1000);
}
const near = (x, want) => Math.abs(x - want) < 0.12;
const breakIt = (page) => frameOf(page).evaluate(() => { document.querySelector("video").playbackRate = 1; });

async function main() {
  const build = pageBuilder();
  const server = createServer((req, res) => { res.statusCode = 404; res.end(); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ headless: !headed,
    args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 300 } });
    await page.addInitScript((o) => {
      if (location.origin !== o) return;
      window.__msgs = [];
      window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) };
    }, origin);
    await page.route(`${origin}/**`, (route) => route.fulfill({ status: 200, contentType: "text/html", body: build(origin) }));
    await page.goto(`${origin}/player`);
    await page.waitForFunction(() => window.__msgs.some((m) => m.type === "ready"), null, { timeout: 20000 });
    await page.evaluate(() => { window.brSeek(45, 0); window.brWatch(true); });
    await page.waitForFunction(() => window.__msgs.some((m) => m.type === "state" && m.playing), null, { timeout: 20000 });
    await page.waitForTimeout(1500);

    await page.evaluate(() => window.brRate(0.5));
    await page.waitForTimeout(1000);
    let p = await pace(page);
    ok(near(p, 0.5), "chosen 0.5: the video moves at half speed", p.toFixed(2));

    // The phone's fault, made here: the element back at 1, the player none the wiser.
    await breakIt(page);
    const says = await page.evaluate(() => window.player.getPlaybackRate());
    ok(says === 0.5, "broken behind its back: the player still reports 0.5", String(says));
    await page.waitForTimeout(4500);              // the position reports notice and force it
    p = await pace(page);
    ok(near(p, 0.5), "…and while playing it is put back by measuring", p.toFixed(2));

    // Paused, broken, resumed: forced on the start.
    await page.evaluate(() => window.brToggle());
    await page.waitForTimeout(800);
    await breakIt(page);
    await page.evaluate(() => window.brToggle());
    await page.waitForTimeout(1200);
    p = await pace(page, 3000);
    ok(near(p, 0.5), "pause, reset, play: half speed from the start", p.toFixed(2));

    // A skip while broken.
    await breakIt(page);
    await page.evaluate(() => window.brSkip(10, 0, 0));
    await page.waitForTimeout(5000);
    p = await pace(page, 3000);
    ok(near(p, 0.5), "a skip: still half speed", p.toFixed(2));

    // Back to normal speed is normal speed, and the app is told once.
    await page.evaluate(() => window.brRate(1));
    await page.waitForTimeout(1000);
    p = await pace(page, 3000);
    ok(near(p, 1), "chosen 1: full speed", p.toFixed(2));
    const told = await page.evaluate(() => window.__msgs.filter((m) => m.type === "rate").map((m) => m.rate));
    ok(told.every((r) => r === 0.5 || r === 1), "the app is only ever told a speed the learner chose", JSON.stringify(told));
  } finally {
    await browser.close();
    server.close();
  }
  console.log(`\n${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
