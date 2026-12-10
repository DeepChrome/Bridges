/* Which screens are a run, and so hide the tab bar.
 *
 * A lesson, a quiz, a drill, a listening scenario, a conversation and a video
 * are one thing the learner is doing. Leaving the five tabs under them is an
 * escape hatch drawn across the bottom of the work — press one and the run is
 * gone with no way back to where you were — and it costs 58 px of a phone
 * screen to say so. Every learning app worth copying hides its navigation
 * inside a lesson; the header's back arrow is the way out, and it is the way
 * out that keeps your place.
 *
 * Browsing screens keep the bar: the path, a unit, the lesson's three steps,
 * the drill list, the scenario library, the dictionary. The rule is whether the
 * learner is *choosing* or *doing*.
 *
 * This lives apart from App.js for the reason `src/tabs.js` did before it: it is
 * keyed on **screen names**, and that coupling breaks quietly. Rename a screen
 * and the bar either never hides or hides on the wrong thing, and the app still
 * builds and still renders. `fullscreen.test.js` is what says so — it reads
 * App.js and checks every name here is really declared there.
 */

export const RUNS = [
  "Vocab",        // the lesson's teaching steps
  "Quiz",         // the lesson quiz
  "GrammarRun",   // a chapter's grammar point with its words
  "CaseRun",      // a case's lesson or drill (core/cases.js)
  "Recap",        // the day's recap
  "DriveEpisode", // drive mode's player: its controls are the screen
  "TestOut",      // testing out of a section
  "Placement",    // the placement test
  "CustomQuiz",   // a quiz the learner built
  "Final",        // the final test at the foot of the path
  "Drill",        // any grammar drill
  "WordDrill",    // one word's drill, from the back of its flashcard
  "SoundDrill",   // the pronunciation pairs
  "BuildDrill",   // a long word built from its end
  "Shadow",       // shadowing
  "Scenes",       // a written listening scenario
  "Talk",         // a conversation
  "Tutor",        // the free conversation with the tutor
  "Translate",    // speaking Russian to be read back in English
  "SplitRun",     // two modules at once: every pixel is theirs (screens/Split.js)
  "Video",        // an episode, which wants the whole screen
  "VideoSummary", // what the episode holds, on the way to it
  "Article",      // a news article, with its read-aloud bar at the foot
  "NewsVideo",    // a news video in the player
  "ListCards",    // a lesson's or a video's words as one flashcard round
  "FormCards",    // flashcards of forms, graded by the learner (flows/FormCards.js)
];

/* The profile and what opens from it. The avatar in every header pushes these
 * onto whichever tab stack is showing, and a tab keeps its stack — so leaving
 * a tab with the profile open and coming back showed the profile again, and
 * the tab took two presses to reach its own screen (the owner, 2026-09-28:
 * *"the first navigates me back to the profile, the second navigates me to
 * the module"*). A tab press pops these off the top of the tab's stack first
 * (`profileDepth`, App.js). Only these: a lesson left half-done under them is
 * still where the learner left it. */
export const PROFILE_SCREENS = ["You", "Stats", "Credits"];

/* How many screens to pop so a tab press lands on the tab's own screen: the
   first profile screen in the stack and everything above it. Counting only
   profile screens on top missed a profile with something opened over it — a
   grammar page from a fact, a word from the trouble list — and the profile
   came back with the tab (the owner, 2026-10-03: "sometimes when I click a
   tab, it takes me to the profile instead… Click study or any tab shouldn't
   take me there"). Never the stack's first screen, which cannot be popped. */
export function profileDepth(state) {
  if (!state || !Array.isArray(state.routes)) return 0;
  const first = state.routes.findIndex((r, i) => i > 0 && PROFILE_SCREENS.includes(r.name));
  return first > 0 ? state.routes.length - first : 0;
}

/* The screens that keep the bar: the ones you choose from.
 *
 * Listed rather than implied, so that every screen in the five tab stacks is in
 * exactly one of the two lists and a new screen in neither is a failing test —
 * `fullscreen.test.js` reads App.js and checks. Before this the test only
 * checked that RUNS named real screens; a run screen added without being listed
 * here would have kept the bar and nothing would have said so (docs/PLAYBOOK.md
 * Phase 0.3: completeness, not existence). */
export const TAB_BAR_SCREENS = [
  "Home",                                              // Home
  "Path", "Unit", "Lesson", "Summary",                 // Learn
  "Drills", "QuizSetup", "SceneList", "Drive", "Sounds", "Grammar", "Endings",  // Practice
  "CaseHub", "CaseModule", "Split",
  "Episodes", "VideoHistory",                          // Immerse
  "Cards",                                             // Study
  "Words",                                             // Search
  "You", "Stats", "Credits",                           // in every stack
];

const SET = new Set(RUNS);

/* `focused` is what `getFocusedRouteNameFromRoute` gives: the screen showing
   inside this tab's stack, or undefined before the stack has navigated
   anywhere — which is its first screen, and never a run. */
export const hidesTabBar = (focused) => !!focused && SET.has(focused);
