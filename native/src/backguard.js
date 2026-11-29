/* A Back that was meant for the screen on top, not for the run under it.
 *
 * In a lesson Back is the card or the question before (the owner, 2026-10-02).
 * That made a stray Back expensive: the word's full entry opens over the run,
 * its back arrow sits exactly where the run's own does, and a second press —
 * a double tap, a tap landing as the entry slides away, a back gesture counted
 * twice — reaches the run and steps it backwards. In the vocabulary walk one
 * such press goes to the card before, past every question already answered,
 * which is the report (2026-11-28): "if I leave a quiz to review a full card
 * and then come back to the quiz, it returns me like 3 questions prior."
 *
 * So a run does not take a Back while something is over it, nor for a moment
 * after it comes back into view. `useStrayBack(navigation)` returns the test;
 * a caller that gets true swallows the action and steps nowhere. */

import { useEffect, useRef } from "react";

export const BACK_SETTLE_MS = 700;

export function useStrayBack(navigation) {
  const away = useRef(false);
  const backAt = useRef(0);
  useEffect(() => {
    if (!navigation || typeof navigation.addListener !== "function") return undefined;
    const offBlur = navigation.addListener("blur", () => { away.current = true; });
    const offFocus = navigation.addListener("focus", () => {
      // The first focus, on arrival, is not a return from anywhere.
      if (away.current) { away.current = false; backAt.current = Date.now(); }
    });
    return () => {
      if (typeof offBlur === "function") offBlur();
      if (typeof offFocus === "function") offFocus();
    };
  }, [navigation]);
  return () => away.current || Date.now() - backAt.current < BACK_SETTLE_MS;
}
