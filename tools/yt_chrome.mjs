/* What does YouTube draw over the picture when the app resumes or skips?
 *
 * The owner, 2026-11-30, with a screenshot: the title and channel across the
 * top, a pause mark, the YouTube logo, a share arrow and a card for another
 * video. YouTube draws them for about four seconds after every resume and
 * every seek, with no touch involved, and no IFrame API call hides them
 * (hideVideoInfo was tried). This serves the app's own host page (lifted out
 * of native/src/youtube.js, as tools/yt_captions.mjs does) as a phone gets it
 * (an Android WebView's user agent, a touch screen, its pixel density), drives
 * it through the app's own calls and writes one sheet of screenshots:
 *
 *   playing · paused · just resumed · resumed 3 s on · just skipped · 3 s on
 *
 *   node tools/yt_chrome.mjs [videoId] [--captions] [--headed]
 *
 * The sheet is tools/shots/yt-chrome.png. **Read it**: the marks live in
 * elements this tool cannot find in the DOM, so nothing here passes or fails.
 * It also prints the quality YouTube chose, which rises with the player's
 * laid-out size (SHRINK in youtube.js). Run it after touching the page.
 */
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "native/src/youtube.js");
const SHOTS = join(ROOT, "tools/shots");
const args = process.argv.slice(2);
const headed = args.includes("--headed");
const captions = args.includes("--captions");
// Real Russian Club's shadowing lesson: burned-in subtitles and a card.
const videoId = args.find((a) => !a.startsWith("--")) || "Iwqt6otzAWg";
const W = 390, H = 220;

const PHONE_UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9 Build/AP3A.241005.015; wv) AppleWebKit/537.36 "
  + "(KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36";

function pageBuilder() {
  const src = readFileSync(SRC, "utf8").replace(/\r\n/g, "\n");
  const m = src.match(/const page = \(videoId, captions\) => `([\s\S]*?)`;\n\nexport const YouTube/);
  if (!m) throw new Error("could not find the page template in " + SRC);
  // The page also reads two constants of the module (how far the player is shrunk).
  const num = (name) => Number((src.match(new RegExp("const " + name + " = (\\d+);")) || [])[1]);
  // eslint-disable-next-line no-new-func
  const make = new Function("videoId", "captions", "ORIGIN", "SHRINK", "CROP", "return `" + m[1] + "`;");
  return (id, cc, origin) => make(id, cc, origin, num("SHRINK"), num("CROP"));
}

async function waitMsg(page, type, ms = 25000) {
  await page.waitForFunction((t) => window.__msgs.some((m) => m.type === t), type, { timeout: ms });
}

async function main() {
  mkdirSync(SHOTS, { recursive: true });
  const build = pageBuilder();
  const server = createServer((req, res) => { res.statusCode = 404; res.end(); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch({ headless: !headed, args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio"] });
  try {
    const ctx = await browser.newContext({ viewport: { width: W, height: H }, userAgent: PHONE_UA, isMobile: true,
                                           hasTouch: true, deviceScaleFactor: 2.6 });
    const page = await ctx.newPage();
    await page.addInitScript((o) => {
      if (location.origin !== o) return;
      window.__msgs = [];
      window.ReactNativeWebView = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) };
    }, origin);
    await page.route(`${origin}/**`, (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: build(videoId, captions, origin) }));
    await page.goto(`${origin}/player`);
    await waitMsg(page, "ready");
    await page.evaluate(() => window.brSeek(40, 0));
    await waitMsg(page, "state");
    const shots = [];
    const shot = async (name) => { shots.push([name, (await page.screenshot()).toString("base64")]); };
    await page.waitForTimeout(7000);
    await shot("playing");
    await page.evaluate(() => window.brPause());
    await page.waitForTimeout(5000);
    await shot("paused");
    await page.evaluate(() => window.brToggle());
    await page.waitForTimeout(400);
    await shot("just resumed");
    await page.waitForTimeout(2600);
    await shot("resumed, 3 s on");
    await page.evaluate(() => window.brSkip(10, 0, 0));
    await page.waitForTimeout(500);
    await shot("just skipped");
    await page.waitForTimeout(2600);
    await shot("skipped, 3 s on");
    console.log("quality", await page.evaluate(() => `${window.player.getPlaybackQuality()}  player ${JSON.stringify(window.player.getSize())}  dpr ${window.devicePixelRatio}`));

    // One sheet, drawn by the browser itself: no image library.
    const sheet = await ctx.newPage();
    await sheet.setViewportSize({ width: W * 2 + 30, height: (H + 28) * 3 + 20 });
    await sheet.setContent(`<body style="margin:10px;background:#222;font:12px sans-serif;color:#ddd;display:grid;grid-template-columns:${W}px ${W}px;gap:8px 10px">`
      + shots.map(([n, b]) => `<div><div style="height:18px">${n}</div><img width="${W}" height="${H}" src="data:image/png;base64,${b}"></div>`).join("") + "</body>");
    const out = join(SHOTS, "yt-chrome.png");
    writeFileSync(out, await sheet.screenshot());
    console.log("sheet", out);
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((e) => { console.error(e); process.exit(2); });
