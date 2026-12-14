/* Smart study (the owner, 2026-11-29: "some sort of smart study feature that
 * sort of weaves and guides the user through all the different modules (from a
 * lesson to a flash card to a video to an exercise…) where the user can sort
 * of just get on the path and not think and just answer questions").
 *
 * One button on the path starts it, and from then on the end of each piece
 * leads straight into the next: a handful of cards that are due, the next
 * step of the next lesson (its words, its quiz, its video — whatever Continue
 * would open), a mixed drill, and round again. Nothing new is asked: every
 * leg is a screen the app already has, opened the way its own button opens
 * it, so what is graded and scheduled is exactly what it always was.
 *
 * `nextLeg` is the whole of the judgement and is pure: the three kinds in
 * turn, starting after the last one, skipping a kind with nothing to offer
 * (no cards due, the course finished). The rest is navigation.
 *
 * It ends when the learner says Stop on an end screen, presses Home, or lands
 * back on the path; and by itself after `IDLE_MS`, so a run finished hours
 * later does not jump somewhere unasked. */

import { navRef } from "./words";
import { StackActions } from "@react-navigation/native";
import { dueCards } from "@core/scheduler";
import { cardKind, kindsOf } from "@core/queue";
import { nextStep, stepRoute, isLowPriority } from "./data";

export const SMART_ORDER = ["review", "lesson", "drill"];
export const SMART_CARDS = 10;
const IDLE_MS = 45 * 60000;
// Moving between legs pops the tabs' stacks, which shows the path for a
// moment; that is not the learner coming home.
const SETTLE_MS = 1500;

const state = { on: false, last: null, at: 0, moved: 0, legs: 0 };

export function nextLeg(st, last, now = Date.now()) {
  const build = {
    review: () => {
      const due = dueCards(st.seen, now, st.learnAhead)
        .filter((c) => !isLowPriority(st, c.word) && kindsOf(st.cardKinds).includes(cardKind(c.word)))
        .sort((a, b) => a.card.dueAt - b.card.dueAt);
      const words = [];
      for (const c of due) if (!words.includes(c.word) && words.length < SMART_CARDS) words.push(c.word);
      return words.length
        ? { kind: "review", tab: "Study", route: "Cards",
            params: { round: "list", words, title: "Review", after: "Continue" } }
        : null;
    },
    lesson: () => {
      const n = nextStep(st);
      if (!n) return null;
      /* Not a video or its summary: those screens have no Next (a video is
         simply watched, §30ds), so the chain dead-ended there and Back to the
         path ended it silently (the review, 2026-12-09). */
      if (n.step === "video" || n.step === "summary") return null;
      const [route, params] = stepRoute(n.step, n.unit, n.index);
      return { kind: "lesson", tab: "Learn", route, params, pushed: true };
    },
    drill: () => ({ kind: "drill", tab: "Practice", route: "Drill", params: { type: "mixed", all: true }, pushed: true }),
  };
  const from = (SMART_ORDER.indexOf(last) + 1) % SMART_ORDER.length;
  for (let k = 0; k < SMART_ORDER.length; k++) {
    const leg = build[SMART_ORDER[(from + k) % SMART_ORDER.length]]();
    if (leg) return leg;
  }
  return null;
}

export const smartActive = (now = Date.now()) => state.on && now - state.at < IDLE_MS;
export const smartLegs = () => state.legs;

export function smartStop() { state.on = false; state.last = null; state.legs = 0; }

/* The path came into view: the learner is home, unless it is only the stacks
   being cleared between two legs. */
export function smartHome(now = Date.now()) { if (now - state.moved > SETTLE_MS) smartStop(); }

/* Every tab back to its first screen, so a finished run is not left under the
   next one, then the leg. */
function go(leg) {
  const root = navRef.getRootState ? navRef.getRootState() : null;
  if (root && root.index > 0) navRef.dispatch({ ...StackActions.popToTop(), target: root.key });
  const tabs = root && root.routes.find((r) => r.name === "Tabs");
  for (const r of (tabs && tabs.state && tabs.state.routes) || []) {
    if (r.state && r.state.routes && r.state.routes.length > 1) {
      navRef.dispatch({ ...StackActions.popToTop(), target: r.state.key });
    }
  }
  /* `initial: false` keeps the tab's own first screen under a pushed one: a
     tab never opened is not mounted yet, and without it the lesson became the
     Learn tab's root, with no path beneath it until a restart. */
  navRef.navigate("Tabs", { screen: leg.tab, params: { screen: leg.route, params: leg.params,
                                                       ...(leg.pushed ? { initial: false } : {}) } });
}

/* Stop, and back to Home. */
export function smartQuit() {
  smartStop();
  if (navRef.isReady && navRef.isReady()) go({ tab: "Home", route: "Home" });
}

/* On to the next leg; false when there is nothing left to do (or no navigator). */
export function smartNext(st, now = Date.now()) {
  const leg = nextLeg(st, state.last, now);
  if (!leg || !navRef.isReady || !navRef.isReady()) { smartStop(); return false; }
  state.on = true; state.last = leg.kind; state.at = now; state.moved = now; state.legs += 1;
  go(leg);
  return true;
}

export function smartStart(st, now = Date.now()) { smartStop(); return smartNext(st, now); }
