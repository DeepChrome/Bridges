/* The header's buttons, the same on every screen, in the same places (the
 * owner, 2026-11-19: "the top menu items… should be the same for every
 * slide. Looks too chaotic that they're always changing around").
 *
 * Since 2026-12-04: Ask, the report flag, and the title, nothing else ("at
 * the top, you just have the Ask button and the report button along with the
 * title (you can remove the submenu ellipses)"). Home is a tab; the face
 * sits on Home; a screen with options adds their button, registered with
 * `useHeaderOptions` (the header subscribes, so a screen that mounts after
 * its header drew still shows it).
 */

import React, { useEffect, useState } from "react";
import { View, Pressable } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import Svg, { Path, Circle } from "react-native-svg";
import { useTheme, useChrome, look } from "./theme";
import { Avatar, HeaderLarge, HeaderTitle, Text } from "./ui";
import { useSession } from "./session";
import { navRef } from "./words";
import { screenAbout } from "./about";

/* route key -> { label, open } for the screen on that route. A screen
   mounted with no route (a test renders it alone) registers under its own
   key, and `openScreenOptions` opens the newest registration — the way a
   test reaches what the header would. */
const registry = new Map();
let newest = null;
const listeners = new Set();
const changed = () => listeners.forEach((f) => f());
/* `enabled` false registers nothing: a screen holding two tabs that are both
   mounted (Study: Vocabulary · Cases) lets the one on show own the button. */
export function useHeaderOptions(route, open, label = "Options", enabled = true) {
  const key = (route && route.key) || "screen";
  useEffect(() => {
    if (!enabled) return undefined;
    const entry = { label, open };
    registry.set(key, entry);
    newest = entry;
    changed();
    return () => {
      if (registry.get(key) === entry) registry.delete(key);
      if (newest === entry) newest = null;
      changed();
    };
  }, [key, open, label, enabled]);
}
export const optionsFor = (route) => (route && route.key ? registry.get(route.key) || null : newest);
export function openScreenOptions() {
  if (newest) newest.open();
  return !!newest;
}
/* The options registered for a route, kept current. */
export function useOptionsFor(route) {
  const [entry, setEntry] = useState(() => optionsFor(route));
  useEffect(() => {
    const read = () => setEntry(optionsFor(route));
    read();
    listeners.add(read);
    return () => listeners.delete(read);
  }, [route && route.key]);   // eslint-disable-line react-hooks/exhaustive-deps
  return entry;
}

const SLOT = { width: 32, height: 34, alignItems: "center", justifyContent: "center", marginLeft: 1 };
/* Night (2026-12-02, design A on the canvas; the owner: "the buttons at the
   top… look like ass and are a little too narrow"): each tool its own 44 px
   disc on a row of its own, the title large underneath (NightHeader). */
const DISC = 40;   // 44 to the finger: every disc carries a 2 px hitSlop
const discSlot = (t, tint) => ({ width: DISC, height: DISC, borderRadius: DISC / 2, alignItems: "center", justifyContent: "center",
                                 backgroundColor: tint ? t.brandBg : t.surface2 });
/* One header button: a glyph in a slot of fixed size, faint and inert when
   there is nothing for it to do here. */
/* `text`: Night draws the button as a pill with its name beside the glyph
   (the gold Ask, design C). */
export function HeaderButton({ testID, label, onPress, children, off = false, tint = false, bare = false, text }) {
  const t = useTheme();
  const pill = look.bare && text
    ? { height: DISC, borderRadius: DISC / 2, paddingLeft: 12, paddingRight: 16, flexDirection: "row", alignItems: "center", gap: 6,
        backgroundColor: t.brand }
    : null;
  const slot = pill || (look.bare ? (bare ? { width: DISC, height: DISC, alignItems: "center", justifyContent: "center" } : discSlot(t, tint)) : SLOT);
  if (pill) {
    return (
      <Pressable testID={testID} onPress={off ? undefined : onPress} hitSlop={2}
                 accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }}
                 style={({ pressed }) => [slot, { opacity: off ? 0.35 : pressed ? 0.7 : 1 }]}>
        {children}
        <Text style={{ color: t.brandOn, fontSize: 15, fontWeight: "700" }}>{text}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable testID={testID} onPress={off ? undefined : onPress} hitSlop={look.bare ? 2 : 6}
               accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: off }}
               style={({ pressed }) => [slot, { opacity: off ? 0.35 : pressed ? 0.6 : 1 }]}>
      {children}
    </Pressable>
  );
}
const Glyph = ({ color, children }) => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9}
       strokeLinecap="round" strokeLinejoin="round">{children}</Svg>
);

/* A report, one press from anywhere (the owner, 2026-11-26: "the feedback
   button should be more accessible and convenient and not buried in a
   submenu"). What is on screen rides along (about.js screenAbout): the
   reports sent from inside the help sheet carried only the route's name, so
   "Question unclear" arrived with no question. */
export function openFeedback(from) {
  if (!navRef.isReady || !navRef.isReady()) return;
  navRef.navigate("Feedback", { from, about: screenAbout() });
}
function FlagButton({ route }) {
  const t = useChrome();
  /* Faint on the report itself: pressed there it would open a second report
     about the form, in place of what the first one is about. Guarded in the
     handler too, since a test's press reaches a wrapper's own prop (§23). */
  const off = !!route && route.name === "Feedback";
  return (
    <HeaderButton testID="report-button" label="Report a problem" off={off}
                  onPress={() => { if (!off) openFeedback(route && route.name); }}>
      <Glyph color={t.ink2}>
        <Path d="M5 21V4M5 4h11l-2 4 2 4H5" />
      </Glyph>
    </HeaderButton>
  );
}

/* The screen's options, on a screen that has any; no button at all on one
   that has none (the owner, 2026-12-04: "at the top, you just have the Ask
   button and the report button along with the title"). */
function OptionsButton({ route }) {
  const t = useChrome();
  const entry = useOptionsFor(route);
  if (!entry) return null;
  return (
    <HeaderButton testID="options-button" label={entry.label} onPress={() => entry.open()}>
      <Glyph color={t.ink2}>
        <Path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
        <Circle cx="16" cy="7" r="2" />
        <Circle cx="10" cy="17" r="2" />
      </Glyph>
    </HeaderButton>
  );
}
function openProfile(navigation) {
  const names = navigation && navigation.getState ? (navigation.getState() || {}).routeNames || [] : [];
  if (names.includes("You") && navigation) navigation.navigate("You");
  else if (navRef.isReady && navRef.isReady()) navRef.navigate("Tabs", { screen: "Home", params: { screen: "You", initial: false } });
}
function ProfileButton({ navigation }) {
  const { account } = useSession();
  return (
    <HeaderButton testID="profile-button" label="Your profile" off={!account} bare onPress={() => { if (account) openProfile(navigation); }}>
      {account ? <Avatar id={account.avatar} size={look.bare ? 40 : 28} /> : null}
    </HeaderButton>
  );
}

/* The header's right side, the same on every screen: Ask, Report, the
   screen's options where it has any, and the face on Home (the owner,
   2026-12-04: Home is a tab now, and the More menu went). Help for a screen
   is inside Ask's sheet. */
export function HeaderTools({ navigation, route, AskButton }) {
  const home = !!route && route.name === "Home";
  return (
    <View testID="header-tools" style={{ flexDirection: "row", alignItems: "center", gap: look.bare ? 6 : 0,
                                         marginRight: look.bare ? 0 : 4 }}>
      <AskButton route={route} />
      <FlagButton route={route} />
      <OptionsButton route={route} />
      {home ? <ProfileButton navigation={navigation} /> : null}
    </View>
  );
}
/* Night's header (design C, 2026-12-02): one line — the back button, the
   screen's title, Ask and Report. Every screen hands its
   title and tools to the header as it always has (`headerTitle`,
   `headerRight`); this only lays them out, so no screen knows. A screen whose
   own content opens on a heading (the home's "Today") passes
   `largeTitle: false` and shows none here. */
const BackGlyph = ({ color }) => (
  <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2}
       strokeLinecap="round" strokeLinejoin="round"><Path d="M15 5l-7 7 7 7" /></Svg>
);
export function NightHeader({ navigation, route, options, back }) {
  const t = useChrome();
  const insets = React.useContext(SafeAreaInsetsContext) || { top: 0 };
  const label = options.title !== undefined ? options.title : route.name;
  const title = options.largeTitle === false ? null : typeof options.headerTitle === "function"
    ? options.headerTitle({ children: label, tintColor: t.ink })
    : <HeaderTitle title={typeof options.headerTitle === "string" ? options.headerTitle : label} />;
  return (
    <View testID="night-header" style={{ backgroundColor: t.bg, paddingTop: insets.top, paddingHorizontal: 16 }}>
      <View style={{ height: 64, flexDirection: "row", alignItems: "center", gap: 10 }}>
        {back ? (
          <HeaderButton testID="header-back" label="Back" bare onPress={() => navigation.goBack()}>
            <BackGlyph color={t.ink} />
          </HeaderButton>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          {title ? <HeaderLarge.Provider value="row">{title}</HeaderLarge.Provider> : null}
        </View>
        {options.headerRight ? options.headerRight({ tintColor: t.ink }) : null}
      </View>
    </View>
  );
}