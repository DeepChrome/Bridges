/* The three teaching steps of a lesson: the word list, the grammar note, and the
 * vocabulary card.
 *
 * The owner, 2026-09-10: "the lesson slides look so damn boring". They did, and
 * the reasons were structural rather than a matter of taste:
 *
 *   - the three steps were inline JSX inside `VocabFlow`, so there was nothing
 *     to design — no component, no name, no test seam;
 *   - all three drew the same `Card`: same border, same radius, same surface, as
 *     the verdict panel and the Done panel. Four different kinds of moment, one
 *     shape;
 *   - the photograph was a 150 px band inset inside the card's padding, which
 *     reads as an attachment rather than as the subject;
 *   - there was no motion anywhere in the lesson at all. Stepping from card to
 *     card was a synchronous re-render; the progress bar jumped.
 *
 * So: each step now has its own shape and its own weight, the photograph runs to
 * the card's edges and is the top of it, everything arrives with a short rise
 * (`useEnter`), and Teddy (§30m) is present at the two moments that frame a
 * lesson — meeting the set, and the rule the chapter turns on.
 *
 * §25's line holds: motion reinforces, it never delays. Nothing here waits on an
 * animation to become usable, and a learner with reduce-motion on gets the end
 * state immediately.
 */

import React from "react";
import { Animated, View } from "react-native";
import { useTheme, radius, type as T, look } from "./theme";
import { Card, Bar, Pill, Speaker, Muted, List, Row, Senses, Text, Btn, ActionChip } from "./ui";
import { RuleCard, IrregularNotes } from "./rules";
import { Linked, GrammarLine, navRef, useWords } from "./words";
import { WordDrillsButton } from "./worddrills";
import { ScoreRing } from "./skills";
import { useSession } from "./session";
import { familiarity, cardFor } from "@core/scheduler";
import { Guide } from "./guide";
import { useEnter } from "./motion";
import { L, linesWith, rankOf, wordScore } from "./data";
import { pictureOf, Photo } from "./pictures";
import { firstSense } from "@core/util";
import { hasRealAudio } from "./audio";
import { VideoLines, WordSections, WordTags } from "./prep";

/* How big a word can be drawn in the head band, by how long it is. */
const bandSize = (word) => {
  const n = (word || "").length;
  if (n <= 2) return 76;
  if (n <= 4) return 62;
  if (n <= 7) return 50;
  if (n <= 11) return 38;
  return 30;
};

/* Where you are in the lesson. One row, and the bar now fills rather than
   jumping — the step you just finished is the thing it is reporting. */
export function StepBar({ at, total }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 16 }}>
      <View style={{ flex: 1 }}><Bar value={total ? at / total : 0} animate /></View>
      <Pill tone="brand">{`${at + 1}/${total}`}</Pill>
    </View>
  );
}

/* ------------------------------------------------------------- the word list */

/* The whole set before the cards begin. Teddy opens the lesson here — the one
   place a guide belongs, since this is the moment the learner is told what they
   are about to do — and the rows stagger in so the list reads as arriving rather
   than as having always been there. */
export function WordList({ unit, words, at, total }) {
  const t = useTheme();
  const head = useEnter([unit.id, at]);
  const known = words.filter((i) => L[i]);   // a stale index draws nothing rather than throwing
  const byWord = new Map(known.map((i) => [L[i].b, i]));
  let n = 0;   // the stagger runs down the whole list, across the sections
  return (
    <>
      <StepBar at={at} total={total} />
      <Animated.View style={[head, { flexDirection: "row", alignItems: "center",
                                     gap: 12, marginBottom: 16 }]}>
        <Guide pose="wave" size={64} />
        <View style={{ flex: 1 }}>
          <Text testID="vocab-list" style={{ color: t.ink, fontSize: T.title, fontWeight: "700" }}>
            {`${words.length} new ${words.length === 1 ? "word" : "words"}`}
          </Text>
          <Muted numberOfLines={1}>{unit.name}</Muted>
        </View>
      </Animated.View>
      {/* In sections and groups of related words, as every list is
          (prep.js WordSections). The words that break the rules carry a tag
          rather than a section of their own (the owner, 2026-09-30). */}
      <WordSections words={known.map((i) => L[i].b)} testID="vocab-cluster" renderWords={(ws) => (
        <List>
          {ws.map((b) => (
            <WordRow key={b} i={byWord.get(b)} unit={unit} delay={60 + (n++) * 45} />
          ))}
        </List>
      )} />
    </>
  );
}

function WordRow({ i, unit, last, delay }) {
  const t = useTheme();
  const word = L[i];
  // Staggered by position, so the eye is led down the list once. The distance is
  // small: a list that flies in from far away is a toy, not a lesson.
  const anim = useEnter([i], { delay, distance: 6 });
  const pic = pictureOf(word.b);
  // The whole row opens the word's entry (the owner, 2026-12-04: "On the vocab
  // page, all should be clickable to pull up the entry").
  const words = useWords();
  return (
    <Animated.View style={anim}>
      <Row testID={`new-${word.b}`} last={last}
           onPress={words && words.openFull ? () => words.openFull(i) : undefined}>
        {pic ? (
          <Photo pic={pic} size={46} bg={t.brandBg} label={`Picture: ${firstSense(word)}`}
                 style={{ borderRadius: radius.sm }} />
        ) : (
          /* The unit's icon used to stand in, which meant a lesson of function
             words was five identical grey tiles down the left of the list — the
             most repetitive thing on the screen, in the place the eye starts.
             The word's own first letter is different on every row and is the
             thing being learned. */
          <View style={{ width: 46, height: 46, borderRadius: radius.sm,
                         backgroundColor: t.brandBg, alignItems: "center",
                         justifyContent: "center" }}>
            <Text style={{ color: t.brandInk, fontSize: 22, fontWeight: "700" }}>
              {(word.b || "?").charAt(0).toUpperCase()}
            </Text>
          </View>
        )}
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Text style={{ color: t.ink, fontSize: T.head + 2, fontWeight: "600" }}>{word.w}</Text>
            <WordTags e={word} />
          </View>
          <Muted numberOfLines={1}>{firstSense(word)}</Muted>
        </View>
        <Speaker text={word.b} size={36} />
      </Row>
    </Animated.View>
  );
}

/* ----------------------------------------------------------- the grammar note */

/* The rule the chapter turns on. It gets the brand colour and a left edge, so a
   rule does not look like a vocabulary card with different words in it, and Teddy
   points at it rather than saying anything about it. */
/* `label` stands in for the unit's name where the card belongs to no unit —
   a case module's cards (flows/Cases.js CaseFlow). */
export function GrammarNote({ unit, note, at, total, onEpisode, label }) {
  const t = useTheme();
  const anim = useEnter([note.title, at]);
  return (
    <>
      <StepBar at={at} total={total} />
      <Animated.View style={anim}>
        {/* One small line over the card: what it is and where it belongs. */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 }}>
          <Guide pose="point" size={44} />
          <Text numberOfLines={1} style={{ flex: 1, color: t.brand, fontSize: T.tiny, fontWeight: "700", letterSpacing: 0.6 }}>
            {`GRAMMAR · ${(unit ? unit.name : label || "").toUpperCase()}`}
          </Text>
        </View>
        <RuleCard note={note} tone="brand" testID="grammar-note" />
        {/* The chapter's grammar episode, where the library has one (Phase 14):
            the same rule, taught by a person, in slow Russian. */}
        {onEpisode && unit && unit.v && unit.v.lesson ? (
          <Btn testID="grammar-episode" label="Watch the grammar episode" style={{ marginTop: 12 }}
               onPress={() => onEpisode(unit.v.lesson.id)} />
        ) : null}
      </Animated.View>
    </>
  );
}

/* ------------------------------------------------------- the vocabulary card */

/* One word, and everything about it worth reading before it is asked for.
 *
 * The photograph is the top of the card now rather than a panel inside it: it
 * runs to all three edges, is taller, and the card's own padding is cancelled
 * for it. That single change is most of the difference between "a form with a
 * picture attached" and "a card about a thing".
 *
 * The speaker moved off the headword's row. Sharing a centred row with a 40 px
 * button pushed every word off-centre by 25 px, and the longer the word the
 * worse it looked; now the word is optically centred and the button sits under
 * it where the thumb reaches.
 */
/* The one row of things to do with the word, under it: hear it, drill it,
   open its entry, and its score where it has one — the same row the
   flashcard's back carries (Study.js card-actions), so a word is handled the
   same way wherever it is met. The owner, 2026-11-10, on this card: "make
   sure there's a button for drills on that card's word", and the ring is the
   same control as everywhere else: a press opens the breakdown by skill
   (skills.js). `navRef`, because the card has no navigation of its own and
   both routes sit on every stack a lesson runs in (App.js). */
export function CardActions({ word, testID = "word-card-actions" }) {
  const session = useSession();
  const seen = (session && session.st && session.st.seen) || {};
  const score = wordScore(seen[word], word);
  const go = (route, params) => { if (navRef.isReady()) navRef.navigate(route, params); };
  return (
    <View testID={testID}
          style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
                   flexWrap: "wrap", marginTop: 2 }}>
      <Speaker text={word} />
      <WordDrillsButton word={word} testID={`${testID}-drills`}
                        onPick={(drill) => go("WordDrill", { word, drill })} />
      <ActionChip label="More" tint go testID={`${testID}-entry`} onPress={() => go("Word", { word })} />
      <ScoreRing word={word} score={score} size={30} testID={`${testID}-score`} />
    </View>
  );
}

export function WordCard({ i, at, total, unit }) {
  const t = useTheme();
  const w = L[i];
  const anim = useEnter([i]);
  const pad = 16;                                  // Card's own padding, cancelled for the photo
  const pic = pictureOf(w.b);
  const photo = pic && pic.source;
  // The video's own sentences with this word, which are what the lesson is
  // preparing for (2026-09-29: *"for those sentences, we should only use the
  // ones in the video"*); without one, only the collection's recorded
  // examples — never a sentence the phone would have to read.
  const lines = unit ? linesWith(unit, [i], 2) : [];
  const examples = lines.length ? [] : (w.x || []).filter((ex) => hasRealAudio(ex.ru)).slice(0, 2);

  return (
    <>
      <StepBar at={at} total={total} />
      <Animated.View style={anim}>
        <Card testID="word-card"
              style={{ alignItems: "center", padding: pad, borderRadius: radius.xl,
                       overflow: "hidden" }}>
          {/* Every card has a head band, and only what fills it changes.
              Photo-less words used to open on white space with a small word
              floating in it, which is most of what «в» looked like: a big empty
              box. Only 346 of the 1,056 unit words have a photograph and the
              ones that do not are largely the function words a beginner meets
              first, so the empty case *is* the common case early on. Now the
              word itself takes the band on brand colour and is not repeated
              below — a preposition gets a card that looks deliberate. */}
          {photo ? (
            /* A photograph of the thing (tools/harvest_images.py). Above the word:
               see it, then read it. CC BY and CC BY-SA require the credit wherever
               the picture appears, not only on the entry (rule 20.10). */
            <View style={{ marginHorizontal: -pad, marginTop: -pad, marginBottom: 14,
                           alignSelf: "stretch" }}>
              {/* A drawn picture is a cut-out of the cast (pictures.js): shown
                  whole on the brand band, where a photograph is cropped to fill. */}
              <Photo testID="word-photo" pic={pic} minH={190} maxH={pic.drawn ? 210 : 300}
                     bg={t.brandBg} label={`Picture: ${firstSense(w)}`} />
              {/* No credit line on the teaching card (the owner, 2026-10-05).
                  CC BY and BY-SA allow the credit "in any reasonable manner"
                  for the medium: it is on the word's entry and every photo is
                  listed on the Credits screen (rule 20.10). */}
            </View>
          ) : (
            <View testID="word-band"
                  style={{ marginHorizontal: -pad, marginTop: -pad, marginBottom: 14,
                           alignSelf: "stretch", height: 150, backgroundColor: t.brandBg,
                           alignItems: "center", justifyContent: "center", paddingHorizontal: pad }}>
              {/* Sized to the word. The band is a fixed height, so «в» at the
                  same 40 px as «здравствуйте» sat in it like a typo; the early
                  curriculum is mostly one- and two-letter function words, so
                  this is the common case rather than an edge one. */}
              <Text numberOfLines={2}
                    style={{ color: t.brandInk, fontWeight: "700", textAlign: "center",
                             fontSize: bandSize(w.w), lineHeight: bandSize(w.w) + 8 }}>
                {w.w}
              </Text>
            </View>
          )}

          {photo ? (
            <Text style={{ color: t.ink, fontSize: T.hero, fontWeight: "700",
                           textAlign: "center", lineHeight: T.hero + 6 }}>
              {w.w}
            </Text>
          ) : null}
          {/* What the word is, right under it, as everywhere else (words.js
              GrammarLine) — the card used to show "noun · f" chips below the
              meaning, the last place a bare gender code survived. */}
          {/* Night: the meaning sits right under the word, what the word is and
              its actions after it; the answer to "what is this?" comes first. */}
          {look.bare ? <Senses e={w.e} size={T.body + 1} max={4} style={{ marginTop: 6, marginBottom: 12 }} /> : null}
          <GrammarLine lemma={w} center style={{ marginTop: 2, marginBottom: 6, alignSelf: "stretch" }} />
          <CardActions word={w.b} />

          {/* Four is enough on a teaching card; the rest are counted, not hidden. */}
          {look.bare ? null : <Senses e={w.e} size={T.body + 1} max={4} style={{ marginTop: 10 }} />}

          {/* Where a word breaks the pattern, it is said here, where the word
              is first taught (the owner, 2026-10-05: «ребёнок» on the card and
              «дети» in every sentence under it, with nothing to say they are
              one word). Elsewhere it is the Irregular tag, and a tap. */}
          <IrregularNotes word={w} testID="card-irregular"
                          style={{ marginTop: 12, alignSelf: "stretch" }} />

          {/* "other" is the lexicon's bucket for closed classes, and it told a
              learner nothing except that the app had nothing to say. */}
          <View style={{ flexDirection: "row", gap: 6, marginTop: 12, flexWrap: "wrap",
                         justifyContent: "center" }}>
            <WordTags e={w} />
          </View>


          {lines.length ? (
            <View style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: t.lineSoft,
                           alignSelf: "stretch" }}>
              <Muted size={T.small}>In the video</Muted>
              {/* No play-in-video button on a teaching card (the owner,
                  2026-10-05: "remove the play buttons from there. Not
                  needed"): the line is heard with its speaker, and the video
                  is the lesson's own step. */}
              <VideoLines lines={lines} testID="word-lines" mark={w} />
            </View>
          ) : null}

          {examples.map((ex, k) => (
            <View key={k} style={{ marginTop: k ? 10 : 14, paddingTop: k ? 10 : 12,
                                   borderTopWidth: 1, borderTopColor: t.lineSoft,
                                   alignSelf: "stretch" }}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                <View style={{ flex: 1 }}><Linked text={ex.ru} size={T.head + 1} mark={w} /></View>
                <Speaker text={ex.ru} size={36} />
              </View>
              <Muted>{ex.en}</Muted>
            </View>
          ))}
        </Card>
      </Animated.View>
    </>
  );
}
