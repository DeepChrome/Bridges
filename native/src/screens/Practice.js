/* The Practice tab: what to do with ten minutes, as two tabs of tiles (the
 * owner, 2026-11-18: "I don't like the organization of the practice screen.
 * Take a creative stab at reorganizing it"; 2026-11-19: "The tiles look good
 * on practice. I think you can apply that to grammar too and maybe organize
 * with two tabs at the top… One for drills one for grammar").
 *
 * It was six sections of fifteen identical rows — a settings page — and a
 * learner scanning for "something to do" could not. Now:
 *
 *   - **Drills** — a grid of tiles, two across: the quiz, the two ways of
 *     listening, the two of speaking and the three of talking to the model.
 *     A tile is a button (ui.js Tile, pressed into its edge like every other
 *     control), its icon in the family colour §30ah gave the screen (taking
 *     Russian in: blue; putting it out: the brand), and one word under the
 *     name saying which kind it is.
 *   - **Grammar** — the same tiles: the chapter's point, the rules, the cases,
 *     the form cards and the four form drills (green, the rules' colour), and
 *     under them the two reference screens, the alphabet and the word
 *     endings.
 *
 * Nothing on this screen is locked and nothing on it carries a score (the
 * owner, 2026-09-23). No tile has a caption of its own beyond its kind. */

import React, { useMemo, useState } from "react";
import { useSession } from "../session";
import { Screen, SectionLabel, Tile, TileGrid, SegmentTabs } from "../ui";
import { DRILL_TYPES } from "../questions";
import { currentGrammarUnit } from "../data";

/* The activity tiles, in the order the skills arrive: a quiz on what you
   know, listening, speaking, talking. A name and an icon in its family's
   colour, nothing under it (the owner, 2026-11-28: "remove all extra words
   like 'at your level'… concise and modern"). */
const ACTIVITIES = [
  /* Everything at once, first: the one tile for a learner who wants to be
     asked anything (the owner, 2026-11-28). The same Drill screen as the
     grammar drills, so its words and written-or-chosen are on its options. */
  { id: "mixed", testID: "practice-mixed", name: "Mixed", tone: "good", route: "Drill",
    params: { type: "mixed" } },
  /* Mixed, but only the forms that break the pattern (2026-11-30). */
  { id: "quirks", testID: "practice-quirks", name: "Irregulars", tone: "good", route: "Drill",
    params: { type: "quirks" } },
  { id: "quiz", testID: "practice-quiz", name: "Quiz", tone: "good", route: "QuizSetup" },
  { id: "listen", testID: "practice-listen", name: "Listening", tone: "info", route: "SceneList" },
  { id: "drive", testID: "practice-drive", name: "Drive", tone: "info", route: "Drive" },
  { id: "shadow", testID: "practice-shadow", name: "Repeat", tone: "brand", route: "Shadow" },
  { id: "buildup", testID: "practice-buildup", name: "Pronunciation", tone: "brand", route: "BuildDrill" },
  { id: "translate", testID: "practice-translate", name: "Translate", tone: "brand", route: "Translate" },
  { id: "talk", testID: "practice-talk", name: "Talk", tone: "brand", route: "Talk" },
  { id: "tutor", testID: "practice-tutor", name: "Tutor", tone: "brand", route: "Tutor" },
  /* Two of these at once, one above the other (Split.js, 2026-12-10). */
  { id: "split", testID: "practice-split", name: "Split screen", tone: "info", route: "Split" },
];

/* The grammar tiles: the reference and its practice, then each form drill.
   Straight in; what a drill asks about is on its own cog (DrillOptions). */
const GRAMMAR = [
  { id: "rules", testID: "open-grammar", name: "Rules", route: "Grammar" },
  { id: "cases", testID: "drill-cases", name: "Cases", route: "CaseHub" },
  // In Study, as its Cases tab: flashcards live with the flashcards (2026-11-23).
  { id: "casecards", testID: "drill-casecards", name: "Case cards", route: "Study",
    params: { screen: "Cards", params: { tab: "cases" } } },
  { id: "formcards", testID: "drill-formcards", name: "Form cards", route: "FormCards" },
].concat(DRILL_TYPES.filter((d) => d.id !== "cases" && d.id !== "mixed" && d.id !== "quirks").map((d) => (
  { id: d.icon, testID: `drill-${d.id}`, name: d.name, route: "Drill", params: { type: d.id } })));

const REFERENCE = [
  /* The letters and the mouth behind them (ROADMAP P10.2); open from the
     first screen, since nothing else teaches the alphabet. */
  { id: "letters", testID: "open-alphabet", name: "Alphabet", route: "Sounds" },
  /* Its own tile beside Alphabet, not a section inside it (§30ab). */
  { id: "endings", testID: "open-endings", name: "Word endings", route: "Endings" },
];

const TABS = [{ id: "drills", name: "Drills" }, { id: "grammar", name: "Grammar" }];

export function Practice({ navigation }) {
  const { st } = useSession();
  const [tab, setTab] = useState("drills");
  const grammarUnit = useMemo(() => currentGrammarUnit(st),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [st.unit, st.dev]);
  const tiles = (list, tone) => list.map((a) => (
    <Tile key={a.id} testID={a.testID} icon={a.id} tone={a.tone || tone} title={a.name}
          onPress={() => navigation.navigate(a.route, a.params)} />
  ));
  return (
    <Screen>
      <SegmentTabs testID="practice-tabs" options={TABS} value={tab} onPick={setTab} />
      {tab === "drills" ? (
        <TileGrid testID="practice-activities" style={{ marginTop: 16 }}>{tiles(ACTIVITIES)}</TileGrid>
      ) : (
        <>
          <TileGrid testID="practice-grammar" style={{ marginTop: 16 }}>
            {/* The grammar point of the chapter the learner is in, with its
                words (GrammarFlow) — the unit's module, one tap from Practice. */}
            {grammarUnit ? (
              <Tile testID="chapter-grammar" icon="aim" tone="good" title="This chapter"
                    onPress={() => navigation.navigate("GrammarRun", { unitId: grammarUnit.id })} />
            ) : null}
            {tiles(GRAMMAR, "good")}
          </TileGrid>
          <SectionLabel gap>Reference</SectionLabel>
          <TileGrid testID="practice-reference">{tiles(REFERENCE, "info")}</TileGrid>
        </>
      )}
    </Screen>
  );
}
