/* The media-key bridge, from JavaScript (android/…/RemoteModule.kt). Absent
   in a build without the module — a test, a dev client made before it — every
   call is a no-op and nothing listens, so a screen asks `available` only to
   say so. */
import { requireOptionalNativeModule } from "expo-modules-core";

const Native = requireOptionalNativeModule("YaRemote");

export const available = !!Native;

/* Hold the session: this screen takes the media keys from now on. */
export function start(title, playing) {
  if (Native) Native.start(String(title || ""), !!playing);
}
export function setPlaying(on) { if (Native) Native.setPlaying(!!on); }
export function setTitle(title) { if (Native) Native.setTitle(String(title || "")); }
/* Let the session go. */
export function stop() { if (Native) Native.stop(); }

/* `fn(key)` for every press: play · pause · toggle · next · previous ·
   forward · rewind. Returns the unsubscribe. */
export function onKey(fn) {
  if (!Native) return () => {};
  const sub = Native.addListener("remoteKey", (e) => fn(e && e.key));
  return () => sub.remove();
}

/* A video keeps playing with the screen off (PlaybackService.kt and the
   WebView patch). On while one is playing, off when it stops. */
export function keepPlaying(on, title) { if (Native && Native.keepPlaying) Native.keepPlaying(!!on, String(title || "")); }

/* The screen shows over the lock screen while `on` (Drive). */
export function showWhenLocked(on) { if (Native && Native.showWhenLocked) Native.showWhenLocked(!!on); }
/* The screen stays on while `on` (hands-free flashcards). */
export function keepScreenOn(on) { if (Native && Native.keepScreenOn) Native.keepScreenOn(!!on); }
export function isLocked() { return !!(Native && Native.isLocked && Native.isLocked()); }
/* `fn(locked)` when the screen goes off, comes on, or the phone is unlocked. */
export function onLockChange(fn) {
  if (!Native) return () => {};
  const sub = Native.addListener("lockChange", (e) => fn(!!(e && e.locked)));
  return () => sub.remove();
}
