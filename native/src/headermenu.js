/* The header's buttons, the same five on every screen, in the same places
 * (the owner, 2026-11-19: "the top menu items… should be the same for every
 * slide. Looks too chaotic that they're always changing around"; then
 * 2026-11-23: "perhaps it should just be the same exact toolbar at the top on
 * every page… maybe no longer use the plus bar. If an item doesn't appear on
 * the page maybe just gray it out").
 *
 * Left to right: the sparkle (askai.js), the report flag, help for this
 * screen (help.js), the screen's options, Home, and the profile.
 * Nothing moves from screen to screen: a button with nothing to do here is
 * drawn faint and does nothing (Options on a screen with none, Home on the
 * path). A screen with options registers them with `useHeaderOptions`; the
 * header subscribes, so a screen that mounts after its header drew still
 * lights its Options.
 */

import React, { useEffect, useState } from "react";
import { View, Pressable } from "react-native";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";
import Svg, { Path, Circle } from "react-native-svg";
import { useTheme, useChrome, look } from "./theme";
import { Avatar, HeaderLarge, HeaderTitle, Sheet, List, Row, RowText, Text } from "./ui";
import { useSession } from "./session";
import { navRef } from "./words";
import { HelpSheet, HELP } from "./help";
import { aiOffered } from "./askai";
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
function useOptionsFor(route) {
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

function HelpButton({ route }) {
  const t = useChrome();
  const [open, setOpen] = useState(false);
  const name = route && route.name;
  const has = !!HELP[name] || aiOffered();
  return (
    <>
      <HeaderButton testID="help-button" label="How to use this screen" off={!has} onPress={() => { if (has) setOpen(true); }}>
        <Glyph color={t.ink2}>
          <Circle cx="12" cy="12" r="9" />
          <Path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.5v.4M12 17h.01" />
        </Glyph>
      </HeaderButton>
      {open ? <HelpSheet route={name} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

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

function OptionsButton({ route }) {
  const t = useChrome();
  const entry = useOptionsFor(route);
  return (
    <HeaderButton testID="options-button" label={entry ? entry.label : "No options here"} off={!entry}
                  onPress={() => entry && entry.open()}>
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
  else if (navRef.isReady && navRef.isReady()) navRef.navigate("Tabs", { screen: "Learn", params: { screen: "You" } });
}
function ProfileButton({ navigation }) {
  const { account } = useSession();
  return (
    <HeaderButton testID="profile-button" label="Your profile" off={!account} bare onPress={() => { if (account) openProfile(navigation); }}>
      {account ? <Avatar id={account.avatar} size={look.bare ? 40 : 28} /> : null}
    </HeaderButton>
  );
}

/* Night's More (design C, 2026-12-02): the screen's options when it has any,
   help, and the profile. Report and Home are buttons of their own beside it
   (the owner, 2026-12-03: "I hate that the home button and report button
   aren't there. We want to make sure feedback is quickly accessible or else
   people won't do it"). */
function MoreButton({ route, navigation }) {
  const t = useTheme();
  const entry = useOptionsFor(route);
  const { account } = useSession();
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const name = route && route.name;
  const then = (f) => () => { setMenu(false); f(); };
  return (
    <>
      <HeaderButton testID="more-button" label="More: options, help, profile" onPress={() => setMenu(true)}>
        <Svg width={22} height={22} viewBox="0 0 24 24" fill={t.ink}>
          <Circle cx="5" cy="12" r="1.8" /><Circle cx="12" cy="12" r="1.8" /><Circle cx="19" cy="12" r="1.8" />
        </Svg>
      </HeaderButton>
      {menu ? (
        <Sheet onClose={() => setMenu(false)} testID="more-sheet">
          <List>
            {entry ? <Row testID="more-options" onPress={then(() => entry.open())}><RowText title={entry.label} /></Row> : null}
            {HELP[name] || aiOffered() ? <Row testID="more-help" onPress={then(() => setHelp(true))}><RowText title="How to use this screen" /></Row> : null}
            {account ? <Row testID="more-profile" onPress={then(() => openProfile(navigation))}><RowText title="Your profile" /></Row> : null}
          </List>
        </Sheet>
      ) : null}
      {help ? <HelpSheet route={name} onClose={() => setHelp(false)} /> : null}
    </>
  );
}

/* The header's right side, the same on every screen. */
export function HeaderTools({ navigation, route, AskButton, HomeButton, onHome }) {
  const home = !route || route.name !== "Path";
  const t = useTheme();
  if (look.bare) {
    const away = home;                                 // off the path, Home has somewhere to go
    /* Ask, Report, Home, More, in the same places on every screen; the face
       only on the home, the one screen with no title to make room for. */
    return (
      <View testID="header-tools" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <AskButton />
        <FlagButton route={route} />
        {away ? <HomeButton off={false} /> : null}
        <MoreButton route={route} navigation={navigation} />
        {away ? null : <ProfileButton navigation={navigation} />}
      </View>
    );
  }
  /* Night: the five tools are one object, a capsule a step up from the page,
     with the face beside it. Six loose glyphs along the bar read as clutter;
     the same six in the same places, held together, read as a toolbar. */
  /* …and since 2026-12-02 (design A) not a capsule: five discs, a little
     apart, on the header's own row, which gives each the width it lacked. */
  const group = look.bare ? { gap: 8 } : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", marginRight: look.bare ? 0 : 4, gap: look.bare ? 8 : 0 }}>
      <View testID="header-tools" style={[{ flexDirection: "row", alignItems: "center" }, group]}>
        <AskButton />
        <FlagButton route={route} />
        <HelpButton route={route} />
        <OptionsButton route={route} />
        <HomeButton off={!home} />
      </View>
      <ProfileButton navigation={navigation} />
    </View>
  );
}

/* Night's header (design C, 2026-12-02): one line — the back button, the
   screen's title, the gold Ask, More and the profile. Every screen hands its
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