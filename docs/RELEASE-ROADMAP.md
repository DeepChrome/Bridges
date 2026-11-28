# Ya: what stands between this build and a public release

Written 2026-11-28, after a review of the last two weeks' work (three review
agents over the case cards, the study pile and the updater/AI/audio code), the
feedback portal (61 reports, all read), and the owner's notes from a week on
the phone. `docs/BETA.md` is the older short list; `ROADMAP.md` the long log.
This file is the order of work from here.

The test for every item is the owner's own: **pragmatic, common Russian first;
a screen says one thing; detail lives behind a tap.**

## 1. Must be right before strangers use it

| # | What | Why it blocks | State |
|---|---|---|---|
| 1.1 | **A Russian speaker reads the authored Russian**: 20 conversations, the grammar reference's examples, the 40 film lines, the case rules' sentences | A learner cannot tell a subtly wrong sentence from a right one; nothing here has been read by a native speaker (Gate 3, open since September) | Sheet ready (`tools/export_review.mjs`, about $220–385 of a reviewer's time). The Reddit post to r/russian asks for exactly this read |
| 1.2 | **The film's lines, checked by ear** | Брат's captions are speech recognition; the 40 pause lines were placed from them and from knowledge of the film. Five are marked unsure in §30dg's agent report | One evening with the film; fix `data/curated/films.json` in place |
| 1.3 | **Case cards, read as a learner for a week** | Rewritten three times in a week. The generator made wrong Russian in counting cards and credited verbs with cases they do not govern until 2026-11-28 | Fixed and gated in `core.test.mjs`; needs a week of real use before it is called done |
| 1.4 | **Play Console steps** (the owner's): closed-test clock, Data Safety form, content rating, privacy page live | Google's own gates | Listed at the foot of `docs/store-listing.md` |
| 1.5 | **Turn off the beta switches**: `BETA_SELF_PLAN`, `BETA_PREMIUM` in the Worker | Every install is on Premium's AI allowance today | One deploy, on the day Premium is sold or the beta ends |
| 1.6 | **AI spend has one hard stop** | The tutor and the sparkle run on Opus at about two cents a turn; `GLOBAL_DAILY_CAP` bounds calls, not dollars | Set a monthly limit in the Anthropic console (the owner's account) |

## 2. Refinement: things that work and are not yet good

Ordered by how much a daily learner feels them.

1. **One rule for every screen: label on the screen, sentence behind a tap.**
   Done for the case cards (2026-11-28). Still printing more than they should:
   the grammar reference's sections (a rule line, a "why" of three to five
   sentences, a table and a contrast all open at once: fold the why), the
   lesson's rule card, the Stats sheets, the tutor's turns. Sweep each with
   the walkthrough shots in hand; `Bubble`, `Fold` and `Sheet` already exist.
2. **Common-first, everywhere a word or form is chosen.** Done for the form
   drills, case cards, aspect pairs and stress (2026-11-28, `core/formfreq.js`).
   Not yet: which example sentences a card shows (ranked for readability and
   variety, not for how common the form in them is); which words the tutor
   and Talk lean on; Drive mode's order inside a group.
3. **The stress drill's non-moving half** still asks any form of any word.
   Narrow it to the forms that trip people (a prefix that takes the stress,
   «вы-» perfectives, short adjectives) or shrink its share further.
4. **Glosses, again.** «постановка» is "erection"; a sweep of the 1,300
   taught words' first senses for words whose first English sense is rare or
   reads wrongly out of context (`gloss_overrides.json`, then diff the units,
   §30an).
5. **Audio that is not the one voice**: the 59 word and form clips that still
   rise like a question after every rendering (§30db), the «пыль» sentence
   with no clip, the deep dictionary and the tutor on the phone's voice.
6. **Lessons**: grammar is now mixed into the walk; read ten lessons end to
   end on the phone for rhythm (too many typed answers in a row is the risk),
   then tune `WALK_DRILLS`.
7. **The lexicon's known holes**: «пять» is a noun with a wrong table; 18
   nouns have no gender; shared-form joins (§23) surface a few a month.
8. **Bottom of the screen**: Study's Undo · Skip · Low priority · Finish row
   and the path's Continue/recap pair want one pass for order and weight.
9. **The desktop app** has no test suite and its spoken drills are missing;
   the two new drills and the film are phone-only until it is rebuilt.

## 3. Verification debt

- **No build has been walked on the emulator since the aesthetic sweep with
  these features in it**: Films tab, the pause card over a playing video, the
  cases menu's rings, the short card back. Jest proves structure, not looks.
- **Never heard on a device**: the held microphone that reopens (§30cu),
  Drive mode's voice commands (§30ct), the film player's pause landing just
  after the line rather than on it (the timing is estimated from word count).
- **The simulator has not been re-run** since low priority, the weighted
  draw and the walk's drills changed the load. Run `tools/simulate.mjs` and
  compare `tools/sim/`.
- **Sync and pairing** have only run in tests.

## 4. After release

- More films in parts (the pipeline takes a channel's explicit video list
  now): «Брат 2», «Ирония судьбы», «Операция „Ы“», each with its moments.
- A translation pass that turns native video into real comprehension
  questions at every level (§30k's open item).
- Selling Premium: Play Billing, server-side receipts.
- The optimiser button (FSRS weights fitted to the learner's own review log).

## 5. How to work this list

One item at a time, each ending in: the instrument that measures it run and
read, the test that pins it, the walkthrough shots looked at, and one line
here struck through. Nothing in section 1 is closed by code alone.
