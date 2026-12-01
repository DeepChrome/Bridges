# Ya: the module-by-module review

Proposed 2026-11-30, for the owner to validate. Nothing here has started.

## What this is for

A clean app. Today there is text in odd places, features that stop short, and
screens that work but do not look designed. This review goes through the app
one module at a time and does not leave a module until it passes the same five
gates. It ends with a list of what was found, what was fixed, and what was
decided not to fix and why.

## How each module is reviewed

Every module goes through the same five gates, in order. A module is not
"done" until all five are passed or the owner has accepted a named exception.

| Gate | Question | How it is checked | Passes when |
|---|---|---|---|
| 1. Works | Does every control do what it says? | Every button, row, switch and link on every screen of the module is pressed on the emulator, from a fresh profile and from a profile a month in. A written list of each control and its result. | No dead control, no crash, no wrong destination. Every failure fixed or listed. |
| 2. Reads clean | Is there any text that should not be there? | Every screen's text is listed (the copy tool prints it) and read against the rule: a label on screen, detail behind a tap. Screenshots in every theme. | No explanation on a screen, no clipped or wrapped label, no text over text. |
| 3. Looks designed | Would this pass beside a commercial app? | Screenshots of every screen and state (empty, loading, error, full) laid side by side. Reviewed against a short checklist: one primary action, consistent spacing, nothing below the fold that matters, touch targets big enough. Mock-ups for anything that needs redrawing, approved before code. | The owner approves the screenshots. |
| 4. Teaches | Is it effective for learning Russian? | Three simulated learners (a beginner, a returning learner, a ten-minutes-a-day learner) walk the module and report what confused them, what repeated, what was too easy or too hard. The existing audits (repetition, answer quality, option quality, form frequency) are run and read. | No finding left unanswered: fixed, or declined with a reason. |
| 5. Holds | Will it stay fixed? | Code read line by line for dead code, duplicated logic and missing error handling. A regression test for every bug fixed. Full test suites green. | Tests added, suites green, nothing obsolete left behind. |

Each module ends with a one-page report: found, fixed, declined, and what the
owner needs to look at on his phone.

## The modules, in order

Ordered by how much time a learner spends there, so the most-used screens are
clean first.

1. **Study** (flashcards, case cards, options, the score ring and its drills)
2. **Lessons** (the path, a lesson's steps, the word cards, the quiz runner, the verdict)
3. **Practice drills** (Mixed, Irregulars, the six grammar drills, Top to bottom, form cards, the quiz builder)
4. **Drive mode** (both tabs, the player, Feedback, voice commands, headset keys, locked-screen play)
5. **Immerse** (library, filters, video summary, the player and transcript, video questions, films, Recommended)
6. **Speaking and listening** (Repeat, Word building, Listening conversations, Talk, Tutor, Translate, the sparkle)
7. **Dictionary and grammar** (Search, the word entry, the word sheet, The rules, Alphabet, Word endings)
8. **You and Settings** (profile, stats, themes, sync, backup, audio packs, update, feedback, the first-run tour)
9. **The data** (definitions, example sentences, audio, pictures, video transcripts) as its own pass: it shows on every screen above.
10. **Whole-app pass** (navigation between modules, Back everywhere, the header, offline, a full day of real use on the phone)

## Checks that run on every module

- A walkthrough script that opens every screen and takes a screenshot, kept in the repo so it can be re-run.
- The text list for the module, with every string over a few words justified or cut.
- The four themes, light and dark where they exist.
- Small phone and large phone.
- A fresh profile, a mid-course profile, and the owner's own profile (from a backup).
- No network, slow network.

## Design: getting past my own eye

I build screens that work; I am weaker at making them look designed. Three
ways to bring in a better eye, cheapest first:

1. **Mock-ups before code.** For each screen that fails gate 3, an image model draws three or four high-fidelity mock-ups from the current screenshot and a short brief. The owner picks one; I build to match it and compare screenshots side by side. This is how Metro was chosen, and it can be done per screen. Cost is cents per image, on the existing OpenAI key.
2. **A reference set.** Before any redrawing, collect screenshots of the same kind of screen from four or five apps the owner likes. Every mock-up and every build is judged against those, not against my taste.
3. **A design tool in the loop.** Tools such as Google Stitch, v0 or Figma's AI features produce more polished layouts than I do, but they output web or Figma designs, not this app's code. They are useful as the source of the mock-up in step 1; the owner would run them, or share an account for me to drive in a browser.

Recommendation: start with 1 and 2 on the Study module and judge the result
before paying for any tool.

## What the owner decides

- The order of the modules.
- Whether gate 3 uses mock-ups from an image model, a design tool, or both.
- How strict gate 2 is: "no sentence on any screen" or "one short line allowed where a control would otherwise be unclear".
- Whether work on new features pauses while the review runs. I recommend it does: every new feature adds screens to review.

## What it will cost

- Time: roughly one working session per module, two for Study, Lessons and Immerse.
- Money: image mock-ups, a few dollars in total. Simulated learners run on this session, not the paid AI account.
- The paid AI account is currently out of credit; the app's AI features need it topped up regardless of this review.
