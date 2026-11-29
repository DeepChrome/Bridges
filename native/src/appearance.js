/* Light or dark (the owner, 2026-10-01: "Let's add light mode and dark mode. I
 * like the new UI and it can serve as the dark mode… scrap the old UI and just
 * turn that switch into the light dark mode switch").
 *
 * The exercise-book look that was "UI test" (§30bj) is the app's only look
 * now; what is left to choose is light or dark. Until the learner flips the
 * switch it is dark (2026-10-02); once flipped, the choice holds. It is the phone's (AsyncStorage, `rb.appearance`), not a
 * profile's: a display preference, not learning history.
 *
 * Read before the first frame (App.js waits), so a dark choice never flashes
 * light. A choice changes every colour, so App keys the navigator on it. */

import { useEffect, useState } from "react";
import { Appearance } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

import { themeById, DEFAULT_THEME } from "./themes";

const KEY = "rb.appearance";
const THEME_KEY = "rb.theme";
const CHOICES = ["light", "dark"];

let chosen = null;                 // null: the default (dark)
/* Which theme package (themes.js). The phone's, like light or dark: a look,
   not learning history. */
let themeId = DEFAULT_THEME;
const listeners = new Set();
/* Told first and synchronously, before anything redraws: theme.js cuts the
   corners and swaps the typeface here, so the redraw reads the new ones. */
const themeHooks = new Set();
export function onTheme(fn) { themeHooks.add(fn); fn(themeId); }

/* The platform's own dialogs — Alert, the file picker the restore opens — are
   drawn by Android in the phone's theme, not the app's, so with the app dark
   and the phone light (or the other way) a confirm box came out in colours the
   app never chose, hard to read (the owner, 2026-10-02, of the restore
   screen). Telling the platform the app's scheme puts them on the same side. */
function applyNative() {
  try { Appearance.setColorScheme(schemeNow()); } catch (e) { /* older platform: phone's own */ }
}

function announce() { themeHooks.forEach((f) => f(themeId)); applyNative(); listeners.forEach((f) => f()); }

export async function loadAppearance() {
  let v = null;
  try {
    v = await Promise.race([AsyncStorage.getItem(KEY), new Promise((r) => setTimeout(() => r(null), 1000))]);
  } catch { /* unreadable: the default */ }
  chosen = CHOICES.includes(v) ? v : null;
  let th = null;
  try {
    th = await Promise.race([AsyncStorage.getItem(THEME_KEY), new Promise((r) => setTimeout(() => r(null), 1000))]);
  } catch { /* unreadable: the default */ }
  themeId = themeById(th).id;
  announce();
  return chosen;
}

export function setTheme(id) {
  themeId = themeById(id).id;
  announce();
  if (themeId === DEFAULT_THEME) AsyncStorage.removeItem(THEME_KEY).catch(() => {});
  else AsyncStorage.setItem(THEME_KEY, themeId).catch(() => {});
}

export function setAppearance(scheme) {
  chosen = CHOICES.includes(scheme) ? scheme : null;
  announce();
  if (chosen) AsyncStorage.setItem(KEY, chosen).catch(() => {});
  else AsyncStorage.removeItem(KEY).catch(() => {});
}

/* "light" or "dark": the learner's choice, else dark (the owner, 2026-10-02:
   "Ensure dark mode is default. App looks way better that way"). The phone's
   own setting no longer decides; Settings → Dark mode is the one switch. */
export const DEFAULT_SCHEME = "dark";
/* A theme that is one scheme (themes.js) is that scheme whatever the switch
   says; the classic one follows the switch. */
export function schemeNow() { return themeById(themeId).scheme || chosen || DEFAULT_SCHEME; }
export const themeNow = () => themeId;

/* The look as one string, so a component redraws when either half changes and
   not otherwise (a setState to the same string is no render). */
const stamp = () => `${themeId}|${chosen || ""}`;
function useLook() {
  const [, set] = useState(stamp());
  useEffect(() => {
    const f = () => set(stamp());
    listeners.add(f); f();
    return () => { listeners.delete(f); };
  }, []);
}
export function useScheme() { useLook(); return schemeNow(); }
export function useThemeId() { useLook(); return themeId; }

/* Tests start each case on the default. */
export function resetAppearance() { chosen = null; themeId = DEFAULT_THEME; announce(); }

/* A Russian teacher's mark out of five, in red pen at the end of a scored
   run. No 2: a mark that marks somebody down for trying is not one to show. */
export const markOutOfFive = (score) => (score >= 0.9 ? 5 : score >= 0.75 ? 4 : 3);
