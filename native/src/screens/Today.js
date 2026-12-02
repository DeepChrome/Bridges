/* The home screen as "today first" (the owner, 2026-12-01, choosing between
 * two home designs on the canvas: "Option 1"): the next lesson as the one loud
 * card, what the day holds beside it (cards to review, today's drive), and
 * the course as a short list of chapters. The path map is one press away
 * (route `Map`), not the first thing on the screen.
 *
 * It reads what the path reads — `nextStep`, `components`, `stageUnlocked`,
 * `stageDone`, `dueCount` — so the two cannot disagree about where the learner
 * is. Drawn by Learn.js for a theme whose look says `path: "today"` (Night). */

import React from "react";
import { View, Pressable } from "react-native";
import Svg, { Path, Circle } from "react-native-svg";
import { useSession } from "../session";
import { useTheme, radius } from "../theme";
import { Text, Muted, Btn, SectionLabel, Unselectable } from "../ui";
import { PERSONAL_SENTENCES } from "./Drive";
import { STAGES, nextStep, components, lessonGroups, stageUnlocked, stageDone, unitFineProgress,
         routePosition, dueCount, stepRoute } from "../data";
import { smartStart } from "../smart";

const ICONS = {
  cards: "M6 7h11a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2zM8 4h11a1 1 0 0 1 1 1v11",
  drive: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 12v8M4.6 10.5l5.4 1.5M19.4 10.5 14 12",
  check: "M5 13l4 4 10-10",
  lock: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
  arrow: "M5 12h14M13 6l6 6-6 6",
};
const Glyph = ({ d, color, size = 20, width = 2 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={width}
       strokeLinecap="round" strokeLinejoin="round"><Path d={d} /></Svg>
);

// A chapter's progress as a ring: how much of its spine unit is done.
function Ring({ share, color, track }) {
  const r = 14, c = 2 * Math.PI * r;
  return (
    <Svg width={36} height={36} viewBox="0 0 36 36">
      <Circle cx={18} cy={18} r={r} stroke={track} strokeWidth={5} fill="none" />
      <Circle cx={18} cy={18} r={r} stroke={color} strokeWidth={5} fill="none" strokeLinecap="round"
              strokeDasharray={`${c * Math.max(0.04, Math.min(1, share))} ${c}`} transform="rotate(-90 18 18)" />
    </Svg>
  );
}

function DayTile({ testID, icon, color, figure, label, onPress }) {
  const t = useTheme();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={`${figure} ${label}`} onPress={onPress}
               style={({ pressed }) => ({ flex: 1, backgroundColor: t.surface, borderRadius: radius.lg, padding: 18, gap: 10,
                                          opacity: pressed ? 0.8 : 1 })}>
      <Unselectable>
        <Glyph d={icon} color={color} size={22} />
        <Text style={{ color: t.ink, fontSize: 28, fontWeight: "700", marginTop: 10 }}>{figure}</Text>
        <Muted style={{ marginTop: 2 }}>{label}</Muted>
      </Unselectable>
    </Pressable>
  );
}

export function TodayHome({ navigation, done, recapDue }) {
  const t = useTheme();
  const { st } = useSession();
  const next = nextStep(st);
  const at = routePosition(st);
  const stage = STAGES[Math.min(at.stage, STAGES.length - 1)];
  const steps = next ? components(st, next.unit, next.index).filter((c) => !c.optional) : [];
  const groups = next ? lessonGroups(next.unit, next.index) : [];
  const due = dueCount(st);
  return (
    <View testID="today-home">
      <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 4 }}>
        <View style={{ flexShrink: 1 }}>
          <Muted testID="today-chapter" numberOfLines={1}>{`Chapter ${stage.n || at.stage + 1}${stage.title ? ` · ${stage.title}` : ""}`}</Muted>
          <Text style={{ color: t.ink, fontSize: 28, fontWeight: "700", letterSpacing: -0.3 }}>Today</Text>
        </View>
        {st.streak ? (
          <Pressable testID="today-streak" accessibilityRole="button" accessibilityLabel={`${st.streak} day streak`}
                     onPress={() => navigation.navigate("Stats")} hitSlop={8}
                     style={{ backgroundColor: t.surface, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 }}>
            <Text style={{ color: t.warn, fontWeight: "700", fontSize: 14 }}>{`${st.streak} d`}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* The one loud thing on the screen: the next lesson, and the way into it. */}
      {next ? (
        <View testID="today-next" style={{ marginTop: 18, borderRadius: radius.xl, padding: 22, gap: 14,
                                           backgroundColor: done ? t.surface : t.brand }}>
          <Text style={{ color: done ? t.ink3 : t.brandOn, fontSize: 12, fontWeight: "700", letterSpacing: 0.9,
                         textTransform: "uppercase" }}>{next.unit.name}</Text>
          <Text numberOfLines={2} style={{ color: done ? t.ink : t.brandOn, fontSize: 24, fontWeight: "700", lineHeight: 29 }}>
            {groups.length ? groups.slice(0, 2).join(" · ") : `Lesson ${next.index + 1}`}
          </Text>
          <View accessible accessibilityLabel={`${steps.filter((s) => s.done).length} of ${steps.length} steps done`}
                style={{ flexDirection: "row", gap: 6 }}>
            {steps.map((s) => (
              <View key={s.id} testID={`today-step-${s.done ? "done" : "todo"}`}
                    style={{ flex: 1, height: 6, borderRadius: 3,
                             backgroundColor: done ? (s.done ? t.brand : t.surface3) : (s.done ? t.brandOn : t.brandDim) }} />
            ))}
          </View>
          <Pressable testID="next-step" accessibilityRole="button"
                     accessibilityLabel={`${unitFineProgress(st, next.unit) > 0 ? "Continue" : "Start"} ${next.unit.name}`}
                     onPress={() => navigation.navigate(...stepRoute(next.step, next.unit, next.index))}
                     style={({ pressed }) => ({ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 10,
                                                minHeight: 48, paddingHorizontal: 22, borderRadius: 24,
                                                backgroundColor: done ? t.brand : t.brandOn, opacity: pressed ? 0.85 : 1 })}>
            <Text style={{ color: done ? t.brandOn : t.ink, fontSize: 16, fontWeight: "700" }}>
              {unitFineProgress(st, next.unit) > 0 ? "Continue" : "Start"}
            </Text>
            <Glyph d={ICONS.arrow} color={done ? t.brandOn : t.ink} size={16} width={2.6} />
          </Pressable>
        </View>
      ) : null}

      <View style={{ flexDirection: "row", gap: 12, marginTop: 12 }}>
        <DayTile testID="today-cards" icon={ICONS.cards} color={t.info} figure={String(due)} label="cards to review"
                 onPress={() => navigation.navigate("Study")} />
        <DayTile testID="today-drive" icon={ICONS.drive} color={t.warn} figure={String(PERSONAL_SENTENCES)} label="sentences to drive"
                 onPress={() => navigation.navigate("Practice", { screen: "DriveEpisode", initial: false, params: { id: "mine" } })} />
      </View>

      <View style={{ flexDirection: "row", justifyContent: "center", gap: 8, marginTop: 6 }}>
        <Btn kind="link" testID="smart-start" label="Smart study" onPress={() => smartStart(st)} />
        {recapDue ? <Btn kind="link" testID="recap-open" label="Today's recap" onPress={() => navigation.navigate("Recap")} /> : null}
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 10 }}>
        <SectionLabel style={{ marginBottom: 0 }}>Course</SectionLabel>
        <Btn kind="link" testID="today-map" label="Map" onPress={() => navigation.navigate("Map")} />
      </View>
      <View style={{ backgroundColor: t.surface, borderRadius: radius.lg, overflow: "hidden", marginTop: 4 }}>
        {STAGES.map((s, k) => {
          const open = stageUnlocked(st, k);
          const finished = stageDone(st, s);
          const share = unitFineProgress(st, s.core);
          return (
            <Pressable key={s.core.id} testID={`today-chapter-${k + 1}`} accessibilityRole="button"
                       accessibilityState={{ disabled: !open }}
                       onPress={open ? () => navigation.navigate("Unit", { unitId: s.core.id }) : undefined}
                       style={{ flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 18, paddingVertical: 14,
                                borderTopWidth: k ? 1 : 0, borderTopColor: t.lineSoft }}>
              <View style={{ width: 36, height: 36, alignItems: "center", justifyContent: "center" }}>
                {finished ? (
                  <View testID="today-chapter-done" style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.brandBg,
                                                             alignItems: "center", justifyContent: "center" }}>
                    <Glyph d={ICONS.check} color={t.brand} size={16} width={3} />
                  </View>
                ) : open ? <Ring share={share} color={t.brand} track={t.surface3} />
                  : (
                    <View testID="today-chapter-locked" style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: t.surface2,
                                                                 alignItems: "center", justifyContent: "center" }}>
                      <Glyph d={ICONS.lock} color={t.ink3} size={14} width={2.2} />
                    </View>
                  )}
              </View>
              <Text numberOfLines={1} style={{ flex: 1, color: open ? t.ink : t.ink3, fontSize: 16, fontWeight: "600" }}>
                {s.title || s.core.name}
              </Text>
              <Muted>{String(s.n || k + 1)}</Muted>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
