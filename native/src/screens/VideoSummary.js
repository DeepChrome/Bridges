/* The summary before a video: what it holds, and all of it as flashcards. */

import React, { useState } from "react";
import { StackActions } from "@react-navigation/native";
import { useSession } from "../session";
import { View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Screen, Btn, Title, Muted, List, Row, SectionLabel, Text, IconButton, Bubble } from "../ui";
import { useTheme } from "../theme";
import { Linked } from "../words";
import { filmOf } from "../films";
import { clock } from "../video";
import { unitById, videoLines, nextRoute } from "../data";
import { PrepList } from "../prep";
import { short } from "../video";
import { videoFor } from "./Video";
import { useAbout, linesText } from "../about";
import { L, idxOfWord } from "../data";
import { firstSense } from "@core/util";

/* What a video holds, before it (the owner, 2026-10-06: "video browser ->
   summary (flashcard option and overview of the relevant vocab/sentences) ->
   video -> questions"): the words it says, in their groups with the
   learner's score on each, its own sentences, the unit's rule, and all of it
   as flashcards. Watch video opens the player, which starts on arrival. */
export function VideoSummary({ route, navigation }) {
  const { st } = useSession();
  const params = route.params || {};
  const v = videoFor(params);
  const unit = v && v.unit ? unitById(v.unit) : null;
  const words = Object.keys((v && v.words) || {});
  const lines = v && unit && unit.v && unit.v.id === v.id ? videoLines(unit) : [];
  // The summary as the AI reads it: the video, the words it says, its sentences.
  useAbout(v ? { kind: "video summary", title: v.title,
                 text: linesText(words.map((w) => { const i = idxOfWord(w); return i >= 0 ? { ru: L[i].w, en: firstSense(L[i]) } : { ru: w }; })
                   .concat(lines.map((l) => ({ ru: l.ru, en: l.en })))) } : null);
  const t = useTheme();
  const [point, setPoint] = useState(null);
  if (!v) return null;
  /* A film's part (films.js): its place in the film, what to listen for, and
     the lines the player will stop on — each opens the video at that line. */
  const film = filmOf(v.id);
  const go = () => navigation.navigate("Video",
    { videoId: v.id, unitId: params.unitId, index: params.index, viaSummary: true });
  /* Opened again from the end of the video's questions (`onward`), its
     Continue goes on to the next lesson, not back into the video (the owner,
     2026-10-09: "the continue at the bottom of that page should move them to
     the next lesson rather than back to the video"). */
  const next = params.onward ? nextRoute(st) : null;
  const goOn = () => {
    navigation.dispatch(StackActions.popToTop());
    navigation.dispatch(StackActions.push(...next));
  };
  return (
    <Screen footer={next
      ? <Btn block kind="pri" testID="summary-continue" label="Continue" onPress={goOn} />
      : <Btn block kind="pri" testID="summary-continue" label="Watch video" onPress={go} />}>
      {film ? (
        <>
          <Title sub={`${film.film.title} · Part ${film.part.n} of ${film.film.parts.length}`}>{film.part.title}</Title>
          {film.part.before ? <Muted testID="film-before" style={{ marginTop: 4 }}>{film.part.before}</Muted> : null}
          {(film.part.moments || []).length ? (
            <>
              <SectionLabel gap>Lines to catch</SectionLabel>
              <List>
                {film.part.moments.map((m, k) => (
                  /* The line and its English; what it shows is behind a tap on
                     the row (§30bu: a label on the screen, its sentence in a
                     bubble), and is what the player says when it stops there. */
                  <Row key={k} testID={`film-moment-${k}`} onPress={m.point ? () => setPoint(m) : undefined}>
                    <View style={{ flex: 1 }}>
                      <Linked text={m.ru} />
                      <Muted size={13} style={{ marginTop: 2 }}>{m.en}</Muted>
                    </View>
                    <IconButton testID={`film-moment-play-${k}`} label={`Play from ${clock(m.t)}`}
                                onPress={() => navigation.navigate("Video", { videoId: v.id, at: m.t, viaSummary: true })}>
                      <Svg width={18} height={18} viewBox="0 0 24 24"><Path d="M8 5v14l11-7z" fill={t.ink} /></Svg>
                    </IconButton>
                  </Row>
                ))}
              </List>
              {point ? (
                <Bubble testID="film-point" title={point.ru} onClose={() => setPoint(null)}>
                  <Text style={{ color: t.ink, fontSize: 16 }}>{point.point}</Text>
                </Bubble>
              ) : null}
            </>
          ) : null}
        </>
      ) : <Title sub={[v.ch, unit ? unit.name : null].filter(Boolean).join(" · ")}>{short(v.title)}</Title>}
      <PrepList words={words} seen={st.seen || {}} unit={unit} lines={lines} label="In the video"
                onCards={(list) => navigation.navigate("ListCards",
                  { round: "list", words: list.concat(lines.map((l) => l.ru)), title: short(v.title),
                    after: "Back to the summary" })} />
    </Screen>
  );
}
