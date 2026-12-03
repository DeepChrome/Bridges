/* The YouTube player goes on playing when the app is hidden (CLAUDE.md 30dq).
 *
 * The owner, 2026-12-03: "background play of youtube videos still doesn't
 * appear to be functional. I had thought that we were attempting to implement
 * some sort of workaround to enable that that is technically against the
 * rules." It is: YouTube's terms for embedded players do not allow background
 * playback, and the store build leaves it out (native/src/screens/Video.js
 * checks EXPO_PUBLIC_STORE_BUILD). This is the side-loaded build's.
 *
 * Two things stop a video when the screen goes off. The app is frozen within
 * seconds of leaving the screen — modules/ya-remote's PlaybackService, a
 * media-playback foreground service, answers that. And the WebView, told its
 * window went invisible, marks the page hidden and Chromium pauses any media
 * with a video track. This patch has react-native-webview's view keep
 * reporting itself visible while `YaKeepPlaying.on` is set (by the module,
 * while a video plays), which is the long-standing way an Android app keeps a
 * WebView's video going in the background.
 *
 * It edits node_modules, which `npm install` rewrites, so native/tools/build.ps1
 * runs it before Gradle on every build; idempotent, and says what it did.
 *
 *   node tools/patch_webview.mjs            # apply (no-op when applied)
 *   node tools/patch_webview.mjs --check    # exit 1 unless every edit is in
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "native/node_modules/react-native-webview/android/src/main/java/com/reactnativecommunity/webview");
const MARK = "ya-keep-playing";

const FLAG = `package com.reactnativecommunity.webview;

// ${MARK}: written by tools/patch_webview.mjs. Set by modules/ya-remote while a
// video plays; RNCWebView then keeps telling the page it is visible.
public final class YaKeepPlaying {
  public static volatile boolean on = false;
  private YaKeepPlaying() {}
}
`;

const EDITS = [
  { file: "YaKeepPlaying.java", apply: () => FLAG, applied: (s) => s === FLAG },
  {
    file: "RNCWebView.java",
    find: `    @Override
    public void onHostResume() {
        // do nothing
    }`,
    replace: `    // ${MARK}: a hidden window does not pause the page's video while a
    // video is meant to keep playing (tools/patch_webview.mjs).
    @Override
    protected void onWindowVisibilityChanged(int visibility) {
        if (YaKeepPlaying.on && visibility != View.VISIBLE) return;
        super.onWindowVisibilityChanged(visibility);
    }

    @Override
    public void onHostResume() {
        // do nothing
    }`,
  },
];

const check = process.argv.includes("--check");
let changed = 0, missing = 0;
for (const e of EDITS) {
  const path = join(SRC, e.file);
  const have = existsSync(path) ? readFileSync(path, "utf8") : null;
  if (e.apply) {
    if (have !== null && e.applied(have)) { console.log(`  ok    ${e.file}`); continue; }
    if (check) { console.log(`  MISSING ${e.file}`); missing++; continue; }
    writeFileSync(path, e.apply(), "utf8"); changed++; console.log(`  wrote ${e.file}`);
    continue;
  }
  if (have === null) { console.log(`  MISSING ${e.file} (no such file — is react-native-webview installed?)`); missing++; continue; }
  if (have.includes(MARK)) { console.log(`  ok    ${e.file}`); continue; }
  if (!have.includes(e.find)) {
    console.log(`  FAIL  ${e.file}: the lines to patch are not there (react-native-webview changed?)`);
    missing++;
    continue;
  }
  if (check) { console.log(`  MISSING ${e.file}`); missing++; continue; }
  writeFileSync(path, have.replace(e.find, e.replace), "utf8"); changed++; console.log(`  patched ${e.file}`);
}
console.log(check ? `${missing} missing` : `${changed} changed, ${missing} failed`);
process.exit(missing ? 1 : 0);
