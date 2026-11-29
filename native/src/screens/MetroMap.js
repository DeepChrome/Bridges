/* The path as a metro map (the Metro theme, themes.js; the owner, 2026-11-29:
 * "Try Metro… I want to see what it looks like in a full app setup").
 *
 * The same course, the same rules, another drawing: **a chapter is a line**,
 * in the Moscow metro's own order of colours; **a lesson of its spine unit is
 * a station** on it; **a side quest is a transfer**, a second ring linked to
 * the line. Nothing here decides what is open or done — `stageUnlocked`,
 * `unitUnlocked`, `lessonDone` and `nextStep` do, exactly as for the discs in
 * Learn.js — so the two drawings cannot disagree about where the learner is.
 *
 * How it reads without a word: a station passed is a filled ring and the line
 * to it is in colour; the one Continue would open is larger, ringed in ink;
 * what is ahead is an empty ring on a pale line; a closed line is dimmed whole.
 *
 * The hero above the map is the one way on: which line and station, and the
 * button. It stands where Learn's Continue stands in the other themes. */

import React from "react";
import { View, Pressable } from "react-native";
import { useSession } from "../session";
import { useTheme, space, look, faceFor } from "../theme";
import { Text, Muted } from "../ui";
import {
  STAGES, lessonCount, lessonDone, lessonGroups, lessonWords, unitProgress, unitFineProgress,
  stageUnlocked, unitUnlocked, nextStep, optional, stepRoute, L,
} from "../data";
import { questOrder } from "./Learn";

const RAIL = 56;            // the column the line runs down
const LINE_W = 8;
const STATION = 26, HERE = 40;
const ROW_H = 62;

const lineColour = (i) => (look.lines || ["#D62B1F"])[i % (look.lines || [1]).length];

/* What a lesson is called: its groups of words, or failing those its words. */
function stationName(u, k) {
  const groups = lessonGroups(u, k);
  if (groups.length) return groups.slice(0, 2).join(" · ");
  const words = lessonWords(u, k).map((x) => L[x].b);
  return words.slice(0, 3).join(", ");
}

/* The line through one row: the half above the station and the half below,
   each in colour once the learner has travelled it. */
function Rail({ colour, top, bottom, children }) {
  const t = useTheme();
  const half = (on, style) => (on === null ? null : (
    <View style={[{ position: "absolute", left: (RAIL - LINE_W) / 2, width: LINE_W,
                    backgroundColor: on ? colour : t.surface3 }, style]} />
  ));
  return (
    <View style={{ width: RAIL, alignSelf: "stretch", alignItems: "center", justifyContent: "center" }}>
      {half(top, { top: 0, bottom: "50%" })}
      {half(bottom, { top: "50%", bottom: 0 })}
      {children}
    </View>
  );
}

function Ring({ colour, size = STATION, filled, here, dim }) {
  const t = useTheme();
  const ring = (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: filled ? colour : t.bg,
                   borderWidth: here ? 9 : 6, borderColor: dim ? t.surface3 : colour }} />
  );
  if (!here) return ring;
  // Where you are: the same ring, larger, inside a ring of ink.
  return (
    <View style={{ width: size + 12, height: size + 12, borderRadius: (size + 12) / 2, borderWidth: 3,
                   borderColor: t.ink, alignItems: "center", justifyContent: "center", backgroundColor: t.bg }}>
      {ring}
    </View>
  );
}

function Station({ unit, k, colour, open, here, first, onOpen }) {
  const { st } = useSession();
  const t = useTheme();
  const done = lessonDone(st, unit, k);
  // The line reaches a station once the one before it is passed.
  const reached = open && (done || here || (k > 0 && lessonDone(st, unit, k - 1)));
  const n = lessonWords(unit, k).length;
  return (
    <Pressable testID={`station-${unit.id}-${k}`} accessibilityRole="button"
               accessibilityState={{ disabled: !open }}
               accessibilityLabel={`${stationName(unit, k)}, lesson ${k + 1}${done ? ", done" : !open ? ", locked" : ""}`}
               onPress={open ? () => onOpen(unit, k) : undefined}
               style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: here ? ROW_H + 14 : ROW_H,
                                          opacity: pressed && open ? 0.6 : 1 })}>
      <Rail colour={colour} top={first ? null : reached} bottom={done}>
        <Ring colour={colour} size={here ? HERE : STATION} filled={done} here={here} dim={!open} />
      </Rail>
      <View style={{ flex: 1, paddingRight: 8 }}>
        <Text testID={here ? `metro-here-${unit.id}` : undefined} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
              style={{ color: open ? t.ink : t.ink3, fontSize: here ? 23 : 19, fontWeight: "600",
                       textTransform: "uppercase", letterSpacing: 0.6 }}>
          {stationName(unit, k)}
        </Text>
        <Muted size={12}>{`${n} words${done ? " · done" : ""}`}</Muted>
      </View>
    </Pressable>
  );
}

/* A side quest: a transfer off the line — the line's own ring linked to a
   second one in the quest's colour, as an interchange is drawn. */
function Transfer({ unit, colour, other, lineDone, last, here, onOpen }) {
  const { st } = useSession();
  const t = useTheme();
  const open = unitUnlocked(st, unit);
  const done = unitProgress(st, unit) >= 1;
  let passed = 0;
  for (let i = 0; i < lessonCount(unit); i++) if (lessonDone(st, unit, i)) passed++;
  return (
    <Pressable testID={`transfer-${unit.id}`} accessibilityRole="button" accessibilityState={{ disabled: !open }}
               accessibilityLabel={`${unit.name}, side quest${done ? ", done" : !open ? ", locked" : ""}`}
               onPress={open ? () => onOpen(unit) : undefined}
               style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: ROW_H - 6,
                                          opacity: pressed && open ? 0.6 : open ? 1 : 0.55 })}>
      <Rail colour={colour} top={lineDone} bottom={last ? null : lineDone}>
        <View style={{ width: 16, height: 16, borderRadius: 8, backgroundColor: t.bg, borderWidth: 4,
                       borderColor: lineDone ? colour : t.surface3 }} />
      </Rail>
      {/* The link, and the other line's ring at the end of it. */}
      <View style={{ width: 22, height: 6, marginLeft: -20, backgroundColor: open ? t.ink : t.surface3 }} />
      <View style={{ marginRight: 10 }}>
        <Ring colour={other} size={here ? 30 : 22} filled={done} here={here} dim={!open} />
      </View>
      <View style={{ flex: 1, paddingRight: 8 }}>
        <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
              style={{ color: open ? t.ink : t.ink3, fontSize: 15, fontWeight: "600", textTransform: "uppercase",
                       letterSpacing: 1.2 }}>
          {unit.name}
        </Text>
        <Muted size={12} testID={optional(unit) ? `optional-${unit.id}` : undefined}>
          {[`${passed}/${lessonCount(unit)}`, optional(unit) ? "optional" : null].filter(Boolean).join(" · ")}
        </Muted>
      </View>
    </Pressable>
  );
}

/* The top of the map: a black poster with the red wedge and the Я, saying
   which line and station is next, and the one button that goes there. */
export function MetroHero({ navigation, quiet }) {
  const { st } = useSession();
  const t = useTheme();
  const next = nextStep(st);
  const chrome = look.chrome || { bg: t.ink, ink: t.bg, accent: t.pen };
  const stage = next ? STAGES.findIndex((s) => s.core === next.unit || s.branches.includes(next.unit)) : -1;
  const started = next ? unitFineProgress(st, next.unit) > 0 : false;
  return (
    <View testID="metro-hero"
          style={{ marginHorizontal: -space.pad, marginTop: -space.pad, backgroundColor: chrome.bg, overflow: "hidden",
                   paddingHorizontal: space.pad, paddingTop: 18, paddingBottom: 20 }}>
      <View pointerEvents="none"
            style={{ position: "absolute", right: -46, top: -60, width: 170, height: 300, backgroundColor: chrome.accent,
                     transform: [{ rotate: "18deg" }] }} />
      <Text pointerEvents="none"
            style={{ position: "absolute", right: 26, top: 6, color: chrome.ink, fontSize: 78, fontWeight: "700" }}>Я</Text>
      {next ? (
        <View style={{ paddingRight: 120 }}>
          <Text style={{ color: chrome.accent, fontSize: 13, fontWeight: "600", letterSpacing: 3, textTransform: "uppercase" }}>
            {`Линия ${stage + 1} · станция ${next.index + 1}`}
          </Text>
          <Text numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}
                style={{ color: chrome.ink, fontSize: 32, lineHeight: 36, fontWeight: "700", textTransform: "uppercase",
                         letterSpacing: 0.8, marginTop: 4 }}>
            {next.unit.name}
          </Text>
        </View>
      ) : (
        <Text style={{ color: chrome.ink, fontSize: 32, fontWeight: "700", textTransform: "uppercase", paddingRight: 120 }}>
          Конечная
        </Text>
      )}
      {next ? (
        <Pressable testID="next-step" accessibilityRole="button"
                   accessibilityLabel={`${started ? "Continue" : "Start"}, ${next.unit.name}`}
                   onPress={() => navigation.navigate(...stepRoute(next.step, next.unit, next.index))}
                   style={({ pressed }) => ({ alignSelf: "flex-start", marginTop: 16, minHeight: 48, paddingHorizontal: 22,
                     justifyContent: "center", backgroundColor: quiet ? "transparent" : chrome.ink,
                     borderWidth: 2, borderColor: chrome.ink, opacity: pressed ? 0.7 : 1 })}>
          <Text style={{ color: quiet ? chrome.ink : chrome.bg, fontSize: 16, fontWeight: "600", letterSpacing: 3,
                         textTransform: "uppercase", fontFamily: faceFor("600") }}>
            {"Поехали →"}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function MetroMap({ navigation }) {
  const { st } = useSession();
  const t = useTheme();
  const next = nextStep(st);
  const openLesson = (unit, k) => navigation.navigate("Lesson", { unitId: unit.id, index: k });
  const openUnit = (unit) => navigation.navigate("Unit", { unitId: unit.id });
  return (
    <View testID="metro-map" style={{ marginTop: 6 }}>
      {STAGES.map((stage, i) => {
        const open = stageUnlocked(st, i);
        const colour = lineColour(i);
        const core = stage.core;
        const n = lessonCount(core);
        const lineDone = unitProgress(st, core) >= 1;
        const quests = questOrder(stage.branches);
        return (
          <View key={core.id} testID={`line-${core.id}`} style={{ marginTop: i ? 30 : 8, opacity: open ? 1 : 0.6 }}>
            {/* The line's roundel and name. Pressing it opens the unit, as a
                disc does in the other drawing. */}
            <Pressable testID={`node-${core.id}`} accessibilityRole="button" accessibilityState={{ disabled: !open }}
                       accessibilityLabel={`Chapter ${stage.n || i + 1}, ${stage.title || core.name}${open ? "" : ", locked"}`}
                       onPress={open ? () => openUnit(core) : undefined}
                       style={{ flexDirection: "row", alignItems: "center", marginBottom: 6 }}>
              <View style={{ width: RAIL, alignItems: "center" }}>
                <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: open ? colour : t.surface3,
                               alignItems: "center", justifyContent: "center" }}>
                  <Text style={{ color: "#FFFFFF", fontSize: 20, fontWeight: "700" }}>{String(stage.n || i + 1)}</Text>
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: open ? colour : t.ink3, fontSize: 12, fontWeight: "600", letterSpacing: 3,
                               textTransform: "uppercase" }}>
                  {`Линия ${stage.n || i + 1}${open ? "" : " · закрыта"}`}
                </Text>
                <Text numberOfLines={2}
                      style={{ color: t.ink, fontSize: 26, lineHeight: 30, fontWeight: "700", textTransform: "uppercase",
                               letterSpacing: 0.6 }}>
                  {stage.title || core.name}
                </Text>
              </View>
            </Pressable>
            {Array.from({ length: n }, (_, k) => (
              <Station key={k} unit={core} k={k} colour={colour} open={open} first={k === 0}
                       here={!!next && open && next.unit.id === core.id && next.index === k}
                       onOpen={openLesson} />
            ))}
            {quests.map((u, q) => (
              <Transfer key={u.id} unit={u} colour={colour} other={lineColour(i + 1 + q)} lineDone={lineDone}
                        last={q === quests.length - 1} here={!!next && next.unit.id === u.id} onOpen={openUnit} />
            ))}
            {/* The end of the line. */}
            {quests.length ? null : (
              <View style={{ width: RAIL, alignItems: "center" }}>
                <View style={{ width: 26, height: LINE_W, backgroundColor: lineDone ? colour : t.surface3 }} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
