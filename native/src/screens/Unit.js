/* A unit's lessons, and inside a lesson its three components. */

import React from "react";
import { View, Pressable, Image } from "react-native";
import { SCENE_ART } from "../sceneart";
import { useSession } from "../session";
import { useTheme, radius, look, type as T } from "../theme";
import { Screen, List, Row, Bar, Thumb, Pill, Muted, Btn, Text, Lift, RowText } from "../ui";
import {
  UN, lessonCount, lessonWords, lessonGroups, lessonDone, components, nextComponent, stepRoute, unitFineProgress, L, linesWith, hasGrammar,
  nextLesson,
} from "../data";

export function UnitScreen({ route, navigation }) {
  const { st } = useSession();
  const t = useTheme();
  const unit = UN.find((u) => u.id === route.params.unitId);
  if (!unit) return null;
  const pr = unitFineProgress(st, unit);
  const n = lessonCount(unit);
  const cards = !!look.bare;
  const flags = Array.from({ length: n }, (_, i) => lessonDone(st, unit, i));
  const doneCount = flags.filter(Boolean).length;
  const nextAt = flags.indexOf(false);

  const art = SCENE_ART[unit.id];
  return (
    <Screen>
      {/* The unit's episode (docs/cast.md): the family doing what this unit
          teaches, and Monka's plan going wrong somewhere in it. No caption —
          the picture is the unit's subject, and the title is in the header. */}
      {/* The frame sets the size and the picture fills it. An Image given
          width "100%" and an aspectRatio of its own laid out at the file's
          size instead, on the emulator, and ran off the screen's edge. */}
      {art ? (
        <View style={{ width: "100%", aspectRatio: 1.5, borderRadius: radius.xl,
                       overflow: "hidden", marginBottom: 16 }}>
          <Image testID="unit-art" source={art} accessible={false} resizeMode="cover"
                 style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
                          width: "100%", height: "100%" }} />
        </View>
      ) : null}
      {cards ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 18 }}>
          <View style={{ flex: 1 }}><Bar value={pr} /></View>
          <Muted testID="unit-count" size={13} style={{ fontWeight: "600" }}>{doneCount + " of " + n}</Muted>
        </View>
      ) : (
        <>
          <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
            <Text style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
              {Math.round(pr * 100)}%
            </Text>
            <Muted size={14}>complete</Muted>
          </View>
          <View style={{ marginTop: 8, marginBottom: 16 }}><Bar value={pr} /></View>
        </>
      )}

      {/* Night (drawn in Paper, 2026-12-02): a lesson is a card of its own,
          named by what it teaches; the next one is the one tinted card. */}
      {cards ? (
        <View style={{ gap: 10 }}>
          {Array.from({ length: n }, (_, i) => {
            const groups = lessonGroups(unit, i);
            const count = lessonWords(unit, i).length;
            const done = lessonDone(st, unit, i);
            const next = i === nextAt;
            return (
              <Lift key={i} testID={`lesson-card-${i}`} r={radius.lg}
                    fill={next ? t.brandBg : t.surface} edge={next ? t.brandBg : t.surface}
                    label={"Lesson " + (i + 1)}
                    onPress={() => navigation.navigate("Lesson", { unitId: unit.id, index: i })}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 14, padding: 16 }}>
                  <View testID={done ? "lesson-disc-done" : next ? "lesson-disc-next" : "lesson-disc-todo"}
                        style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center",
                                 backgroundColor: done || next ? t.brand : t.surface2 }}>
                    <Text style={{ color: done || next ? t.brandOn : t.ink3, fontSize: 16, fontWeight: "700" }}>
                      {done ? "✓" : String(i + 1)}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text testID={`lesson-about-${i}`} numberOfLines={2}
                          style={{ color: next ? t.brandInk : t.ink, fontSize: 17, fontWeight: "600" }}>
                      {groups.length ? groups.join(" · ") : "Lesson " + (i + 1)}
                    </Text>
                    <Muted size={13}>{count + " words"}</Muted>
                  </View>
                  <Text style={{ color: next ? t.brandInk : t.ink3, fontSize: 15, fontWeight: "600" }}>
                    {next ? "Start ›" : "›"}
                  </Text>
                </View>
              </Lift>
            );
          })}
        </View>
      ) : (
      <List>
        {Array.from({ length: n }, (_, i) => {
          const cs = components(st, unit, i);
          /* Named by its groups of related words ("Greetings · Pronouns"),
             the words themselves only where the build shipped no groups. */
          const groups = lessonGroups(unit, i);
          const words = lessonWords(unit, i).map((x) => L[x].b);
          const about = groups.length ? groups.join(" · ")
            : words.slice(0, 3).join(", ") + (words.length > 3 ? "…" : "");
          return (
            <Row key={i}
                 onPress={() => navigation.navigate("Lesson",
                   { unitId: unit.id, index: i })}>
              <Thumb id={unit.id} done={lessonDone(st, unit, i)} n={i + 1} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: t.ink, fontSize: T.body, fontWeight: "600" }}>
                  {"Lesson " + (i + 1)}
                </Text>
                <Muted testID={`lesson-about-${i}`} numberOfLines={2}>{about}</Muted>
              </View>
              <View style={{ flexDirection: "row", gap: 5 }}>
                {cs.filter((c) => !c.optional).map((c) => (
                  <View key={c.id} style={{ width: 9, height: 9, borderRadius: 5,
                                            backgroundColor: c.done ? t.good : t.surface3 }} />
                ))}
              </View>
            </Row>
          );
        })}
      </List>
      )}
      {/* Everything the unit teaches on one list, to study before its test. */}
      <Btn testID="unit-summary" label="Summary" style={{ marginTop: 16 }}
           onPress={() => navigation.navigate("Summary", { unitId: unit.id })} />
      {/* The chapter's grammar point on its own, with the unit's words
          (GrammarFlow) — a module beside the lessons, as the video is. */}
      {hasGrammar(unit) ? (
        <Btn testID="unit-grammar" label="Grammar" style={{ marginTop: 10 }}
             onPress={() => navigation.navigate("GrammarRun", { unitId: unit.id })} />
      ) : null}
      {unit.kind === "spine" && unitFineProgress(st, unit) < 1 ? (
        <Btn label="Test out" style={{ marginTop: 10 }}
             onPress={() => navigation.navigate("TestOut", { unitId: unit.id })} />
      ) : null}
    </Screen>
  );
}

export function LessonScreen({ route, navigation }) {
  const { st } = useSession();
  const t = useTheme();
  const unit = UN.find((u) => u.id === route.params.unitId);
  const i = route.params.index;
  if (!unit) return null;
  const cs = components(st, unit, i);
  // Where the route goes after this unit's last lesson, when that is another unit.
  const nl = nextLesson(st);
  const after = nl && nl.unit.id !== unit.id ? nl : null;

  // The brand edge is on the step Continue would open, so the two agree.
  const nextId = (nextComponent(cs) || {}).id;
  /* One place that knows where a step goes. It was written twice — here and on
     the primary button — which is exactly how the two come to disagree. */
  const open = (id) => navigation.navigate(...stepRoute(id, unit, i));

  return (
    <Screen>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6,
                     marginBottom: 14 }}>
        <Text style={{ color: t.ink, fontSize: 20, fontWeight: "700" }}>
          {`${cs.filter((c) => c.done && !c.optional).length}/${cs.filter((c) => !c.optional).length}`}
        </Text>
        <Muted size={14}>steps done</Muted>
      </View>
      {/* Three cards with air between them rather than three rows of one list:
          the steps of a lesson are a short sequence, and a flat list of ticks
          read as a settings screen (the owner, 2026-09-10). The step to do next
          carries the brand edge, so the eye lands on it without a label. */}
      <View style={{ gap: 10 }}>
        {cs.map((c, k) => {
          const isNext = c.id === nextId;
          return (
            /* The one press model (§30ah): pressed into an edge, the next step's
               edge in the brand colour — not a border that thins. */
            <Lift key={c.id} testID={`step-${c.id}`} onPress={() => open(c.id)}
                  fill={c.done ? t.surface2 : t.surface} border={isNext ? t.brand : t.line}
                  edge={isNext ? t.brandDim : t.surface3} r={radius.lg} bw={1}
                  style={{ opacity: c.done ? 0.85 : 1 }}>
              <View style={{ padding: 16, flexDirection: "row", alignItems: "center", gap: 14 }}>
                <View style={{ width: 38, height: 38, borderRadius: 19,
                               alignItems: "center", justifyContent: "center",
                               backgroundColor: c.done ? t.good : isNext ? t.brand : t.surface2,
                               borderWidth: c.done || isNext ? 0 : 1, borderColor: t.line }}>
                  <Text style={{ fontSize: c.done ? 17 : T.body, fontWeight: "700",
                                 color: c.done ? t.goodOn : isNext ? t.brandOn : t.ink3 }}>
                    {c.done ? "✓" : String(k + 1)}
                  </Text>
                </View>
                <RowText title={c.label} />
                {c.id === "quiz" && typeof c.score === "number"
                  ? <Pill tone={c.done ? "good" : undefined}>{c.score + "%"}</Pill> : null}
              </View>
            </Lift>
          );
        })}
      </View>
      {/* One primary action: the next undone step, or the next lesson. */}
      {!lessonDone(st, unit, i) ? (
        /* "Continue", as everywhere: the brand edge above says which step. */
        <Btn kind="pri" testID="lesson-continue" style={{ marginTop: 16 }}
             label="Continue"
             onPress={() => open(nextId)} />
      ) : i + 1 < lessonCount(unit) ? (
        <Btn kind="pri" testID="lesson-next" style={{ marginTop: 16 }} label="Next lesson"
             onPress={() => navigation.setParams({ index: i + 1 })} />
      ) : after ? (
        /* The unit's last lesson: on to the next one on the route (the owner,
           2026-10-05: "a continue button if they want to move on to the next
           lesson"). */
        <Btn kind="pri" testID="lesson-next" style={{ marginTop: 16 }} label="Continue"
             onPress={() => navigation.replace("Lesson", { unitId: after.unit.id, index: after.index })} />
      ) : null}
      {/* The lesson's words as a round of flashcards, on the way from the
          lesson to the video it prepares for (§30bf). */}
      <Btn testID="lesson-cards" style={{ marginTop: 10 }} label="Flashcards"
           onPress={() => navigation.navigate("ListCards", {
             round: "list", title: unit.name, after: "Back to the lesson",
             // The lesson's words, and the video's sentences that use them.
             words: lessonWords(unit, i).map((x) => L[x].b)
               .concat(linesWith(unit, lessonWords(unit, i)).map((l) => l.ru)) })} />
    </Screen>
  );
}
