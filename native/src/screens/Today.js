/* The home screen as the day's work (the owner, 2026-12-03, on the canvas
 * board "Home · today's four": "It would be nice if that home page was just
 * the 4 tiles of work for that day… the nodes/tiles should be a mix of study,
 * drill, listening, etc"). Four tiles — the next lesson, the cards to review,
 * the chapter's grammar, an episode to listen to — and under them Continue and
 * Smart study side by side. The chapter line opens the map; nothing else is on
 * the screen.
 *
 * It reads what the path reads — `nextStep`, `components`, `dueCount`,
 * `currentGrammarUnit` — so the tiles cannot disagree with the map about where
 * the learner is. Drawn by Learn.js for a theme whose look says
 * `path: "today"` (Night).
 *
 * The lesson tile shows its steps as a ring with a count, not a bar of
 * segments: a row of short bars under a card reads as a pager to swipe
 * (the owner, same day: "it looks like that bar with the 3 segments on the
 * home page is swipeable but it doesn't appear to be swipeable"). */

import React, { useEffect, useRef, useState } from "react";
import { View, Pressable, Animated } from "react-native";
import Svg, { Path, Circle, Text as SvgText } from "react-native-svg";
import { useSession } from "../session";
import { useTheme, radius, faceFor, motion } from "../theme";
import { Text, Muted, Unselectable } from "../ui";
import { hubOf, hubs } from "./Drive";
import { STAGES, nextStep, components, lessonGroups, unitFineProgress, routePosition, dueCount, stepRoute,
         currentGrammarUnit, grammarNoteOf, grammarKey } from "../data";
import { today } from "@core/util";
import { smartStart } from "../smart";

const ICONS = {
  book: "M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h6",
  cards: "M6 7h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM8 4h11a1 1 0 0 1 1 1v11",
  drill: "M4 6h16M4 12h10M4 18h7M17 15l2 2 3-4",
  ear: "M7 9a5 5 0 0 1 10 0c0 3-3 4-3 7a3 3 0 0 1-5.5 1.6M10 9a2 2 0 0 1 4 0",
  check: "M5 12l5 5 9-10",
  arrow: "M5 12h14M13 6l6 6-6 6",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  chevron: "M9 6l6 6-6 6",
};
const Glyph = ({ d, color, size = 20, width = 2 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width}
       strokeLinecap="round" strokeLinejoin="round"><Path d={d} /></Svg>
);

/* The lesson's steps done, as a ring with the count inside. */
function StepRing({ done, of, color, track, ink }) {
  const r = 15, c = 2 * Math.PI * r;
  return (
    <Svg testID="today-steps" width={38} height={38} viewBox="0 0 38 38" accessibilityLabel={`${done} of ${of} steps done`}>
      <Circle cx={19} cy={19} r={r} stroke={track} strokeWidth={4} fill="none" />
      {done ? (
        <Circle cx={19} cy={19} r={r} stroke={color} strokeWidth={4} fill="none" strokeLinecap="round"
                strokeDasharray={`${c * Math.min(1, done / of)} ${c}`} transform="rotate(-90 19 19)" />
      ) : null}
      <SvgText x={19} y={23} textAnchor="middle" fontSize={11} fontFamily={faceFor("700")} fill={ink}>{`${done}/${of}`}</SvgText>
    </Svg>
  );
}

/* One of the day's four. The colour says which kind of work it is. A tile whose
   work is done for today fades back and its badge becomes a green tick (the
   owner, 2026-12-03: "after the user completed a tile… fade it out with a
   check mark showing it's complete"): still pressable, since more is allowed,
   but no longer asking for anything. */
export const DONE_FADE = 0.4;
function DayTile({ testID, icon, color, tint, kicker, title, sub, done, corner, onPress }) {
  const t = useTheme();
  const fade = useRef(new Animated.Value(done ? DONE_FADE : 1)).current;
  useEffect(() => {
    Animated.timing(fade, { toValue: done ? DONE_FADE : 1, duration: motion.settle, useNativeDriver: true }).start();
  }, [done, fade]);
  return (
    <Pressable testID={testID} accessibilityRole="button"
               accessibilityLabel={`${kicker}: ${title}${sub ? `, ${sub}` : ""}${done ? ", done for today" : ""}`}
               accessibilityState={{ checked: !!done }} onPress={onPress}
               style={({ pressed }) => ({ flex: 1, minHeight: 168, backgroundColor: done ? t.bg : t.surface,
                                          borderWidth: done ? 1 : 0, borderColor: t.lineSoft || t.line,
                                          borderRadius: radius.xl, padding: 16, opacity: pressed ? 0.8 : 1 })}>
      <Unselectable>
        <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
          <View testID={done ? `${testID}-done` : undefined}
                style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center",
                         backgroundColor: done ? t.goodBg : tint }}>
            <Glyph d={done ? ICONS.check : icon} color={done ? t.good : color} size={22} width={done ? 2.6 : 2} />
          </View>
          {done ? null : corner || null}
        </View>
        <Animated.View testID={`${testID}-body`} style={{ flex: 1, justifyContent: "flex-end", marginTop: 12, gap: 3, opacity: fade }}>
          <Text style={{ color: color, fontSize: 12, fontWeight: "700", letterSpacing: 0.5 }}>{kicker}</Text>
          <Text numberOfLines={2} style={{ color: t.ink, fontSize: 18, fontWeight: "700", lineHeight: 22 }}>{title}</Text>
          {sub ? <Muted numberOfLines={1} style={{ fontSize: 13 }}>{sub}</Muted> : null}
        </Animated.View>
      </Unselectable>
    </Pressable>
  );
}

/* The episode to listen to: the one the next lesson's unit works towards, or
   the first along the route with a track not yet driven. Worked out after the
   first draw (hubs() reads every drive once). */
function useListenHub(st, unitId) {
  const [hub, setHub] = useState(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      const done = st.driveDone || {};
      setHub((unitId && hubOf(unitId)) || hubs().find((h) => h.tracks.some((e) => !done[e.id])) || hubs()[0] || null);
    }, 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unitId]);
  return hub;
}
// A YouTube title as a tile's title: before its " | " tail, and without emoji.
const titleOf = (s) => String(s || "").split(" | ")[0].replace(/[\uD83C-\uD83E][\uDC00-\uDFFF]|[☀-➿️]/g, "").trim();

export function TodayHome({ navigation, done: dayDone, recapDue }) {
  const t = useTheme();
  const { st } = useSession();
  const next = nextStep(st);
  const at = routePosition(st);
  const stage = STAGES[Math.min(at.stage, STAGES.length - 1)];
  const steps = next ? components(st, next.unit, next.index).filter((c) => !c.optional) : [];
  const stepsDone = steps.filter((s) => s.done).length;
  const upNext = steps.find((s) => !s.done);
  const groups = next ? lessonGroups(next.unit, next.index) : [];
  const due = dueCount(st);
  const day = today();
  const grammar = currentGrammarUnit(st);
  const note = grammar ? grammarNoteOf(grammar) : null;
  const drill = (st.drills || {})[grammar ? grammarKey(grammar) : "mixed"] || {};
  const hub = useListenHub(st, next ? next.unit.id : null);
  const driven = hub ? hub.tracks.filter((e) => (st.driveDone || {})[e.id]).length : 0;
  const listenedToday = !!hub && hub.tracks.some((e) => (st.driveDone || {})[e.id] === day);
  const nextTrack = hub ? hub.tracks.find((e) => !(st.driveDone || {})[e.id]) : null;
  const started = next && unitFineProgress(st, next.unit) > 0;

  const openLesson = () => { if (next) navigation.navigate(...stepRoute(next.step, next.unit, next.index)); };
  return (
    <View testID="today-home">
      {/* "Today" is the header's title, on the bar with Ask and Report; under it
          only the chapter (the course is one press away, from its own name). */}
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 }}>
        <Pressable testID="today-map" accessibilityRole="button" accessibilityLabel="The course map"
                   onPress={() => navigation.navigate("Map")} hitSlop={8}
                   style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 1 }}>
          <Muted testID="today-chapter" numberOfLines={1} style={{ flexShrink: 1 }}>
            {`Chapter ${stage.n || at.stage + 1}${stage.title ? ` · ${stage.title}` : ""}`}
          </Muted>
          <Glyph d={ICONS.chevron} color={t.ink3} size={14} width={2.2} />
        </Pressable>
        {st.streak ? (
          <Pressable testID="today-streak" accessibilityRole="button" accessibilityLabel={`${st.streak} day streak`}
                     onPress={() => navigation.navigate("Stats")} hitSlop={8}
                     style={{ backgroundColor: t.surface, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Text style={{ color: t.warn, fontWeight: "700", fontSize: 14 }}>{`${st.streak} d`}</Text>
          </Pressable>
        ) : null}
      </View>

      <View testID="today-tiles" style={{ gap: 12, marginTop: 16 }}>
        <View style={{ flexDirection: "row", gap: 12 }}>
          {next ? (
            <DayTile testID="today-next" icon={ICONS.book} color={t.brand} tint={t.brandBg}
                     kicker={`LESSON ${next.index + 1}`}
                     title={groups.length ? groups.slice(0, 2).join(" · ") : next.unit.name}
                     sub={upNext ? `Next: ${upNext.label}` : null}
                     corner={steps.length ? <StepRing done={stepsDone} of={steps.length} color={t.brand} track={t.surface3} ink={t.ink2} /> : null}
                     onPress={openLesson} />
          ) : (
            <DayTile testID="today-next" icon={ICONS.book} kicker="COURSE" title="Every lesson done" done
                     onPress={() => navigation.navigate("Map")} />
          )}
          <DayTile testID="today-cards" icon={ICONS.cards} color={t.info} tint={t.infoBg}
                   kicker="REVIEW" title={due ? `${due} ${due === 1 ? "card" : "cards"}` : "All caught up"}
                   sub={due ? `About ${Math.max(1, Math.round(due * 12 / 60))} min` : null}
                   done={!due && dayDone} onPress={() => navigation.navigate("Study")} />
        </View>
        <View style={{ flexDirection: "row", gap: 12 }}>
          <DayTile testID="today-grammar" icon={ICONS.drill} color={t.violet || t.info} tint={t.violetBg || t.infoBg}
                   kicker={grammar ? "GRAMMAR" : "DRILL"}
                   title={grammar ? (note && note.title) || grammar.name : "Mixed drill"}
                   sub={grammar ? "10 questions" : "Words you know"}
                   done={drill.day === day}
                   onPress={() => (grammar ? navigation.navigate("GrammarRun", { unitId: grammar.id })
                     : navigation.navigate("Practice", { screen: "Drill", initial: false, params: { type: "mixed" } }))} />
          <DayTile testID="today-listen" icon={ICONS.ear} color={t.coral || t.good} tint={t.coralBg || t.goodBg}
                   kicker="LISTEN" title={hub ? titleOf(hub.title) : "Drive"}
                   sub={hub ? (nextTrack ? `Track ${driven + 1} of ${hub.tracks.length}` : "Every track done") : null}
                   done={listenedToday}
                   onPress={() => navigation.navigate("Practice", { screen: "Drive", initial: false,
                                                                     params: hub ? { hub: hub.unit } : {} })} />
        </View>
      </View>

      {/* Continue and Smart study side by side (the owner, 2026-12-03). */}
      <View testID="today-actions" style={{ flexDirection: "row", gap: 10, marginTop: 16 }}>
        {next ? (
          <Pressable testID="next-step" accessibilityRole="button"
                     accessibilityLabel={`${started ? "Continue" : "Start"} ${next.unit.name}`}
                     onPress={openLesson}
                     style={({ pressed }) => ({ flex: 1.3, minHeight: 56, borderRadius: 28, flexDirection: "row",
                                                alignItems: "center", justifyContent: "center", gap: 8,
                                                backgroundColor: t.brand, opacity: pressed ? 0.85 : 1 })}>
            <Text style={{ color: t.brandOn, fontSize: 17, fontWeight: "700" }}>{started ? "Continue" : "Start"}</Text>
            <Glyph d={ICONS.arrow} color={t.brandOn} size={18} width={2.6} />
          </Pressable>
        ) : null}
        <Pressable testID="smart-start" accessibilityRole="button" accessibilityLabel="Smart study"
                   onPress={() => smartStart(st)}
                   style={({ pressed }) => ({ flex: 1, minHeight: 56, borderRadius: 28, flexDirection: "row",
                                              alignItems: "center", justifyContent: "center", gap: 8,
                                              backgroundColor: t.surface2, opacity: pressed ? 0.85 : 1 })}>
          <Glyph d={ICONS.spark} color={t.brand} size={18} />
          <Text style={{ color: t.ink, fontSize: 16, fontWeight: "700" }}>Smart study</Text>
        </Pressable>
      </View>
      {recapDue ? (
        <Pressable testID="recap-open" accessibilityRole="button" onPress={() => navigation.navigate("Recap")}
                   style={{ alignSelf: "center", minHeight: 44, justifyContent: "center", marginTop: 4 }}>
          <Text style={{ color: t.brandInk, fontSize: 15, fontWeight: "600" }}>Today's recap</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
