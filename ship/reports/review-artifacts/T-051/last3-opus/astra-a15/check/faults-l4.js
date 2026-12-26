// Review only (L4): faults of my own. `from` must be there exactly once.
const KIT = "ui/kit.tsx";
const PROFILE = "screens/ProfileScreen.tsx";
const CHAT = "screens/ChatScreen.tsx";
const SEARCH = "screens/DiscoveryScreen.tsx";
const FRIENDS = "screens/FriendsScreen.tsx";
const APP = "SignedInApp.tsx";
module.exports = {
  questionSendsHello: { file: PROFILE, from: "onPress={() => void send(question)}", to: "onPress={() => void send(choice)}" },
  questionShowsHello: { file: PROFILE, from: "<Text style={look.body}>{question.label}</Text>", to: "<Text style={look.body}>{choice?.label}</Text>" },
  questionAlwaysOn: { file: PROFILE, from: "disabled={question === null || sending}", to: "disabled={sending}" },
  helloFirstOnly: { file: PROFILE, from: "onPress={() => void send(choice)}", to: "onPress={() => void send(choices[0] ?? null)}" },
  noFallBack: { file: PROFILE, from: "?? choices[0] ?? null;", to: "?? null;" },
  fieldDropsStyle: { file: KIT, from: "style={[styles.input, focused && styles.inputFocused, style]}", to: "style={[styles.input, focused && styles.inputFocused]}" },
  composerNoLimit: { file: CHAT, from: "input: { maxHeight: COMPOSER_MAX_HEIGHT }", to: "input: {}" },
  composerTiny: { file: CHAT, from: "const COMPOSER_MAX_HEIGHT = 120;", to: "const COMPOSER_MAX_HEIGHT = 20;" },
  searchTileDead: { file: SEARCH, from: "style={styles.card}", to: "style={{ minHeight: 48 }}" },
  friendTileDead: { file: FRIENDS, from: "padding: space.medium, flexDirection", to: "flexDirection" },
  tabsGrow: { file: APP, from: "maxFontSizeMultiplier={1.3} ", to: "" },
  tabsTooBig: { file: APP, from: "maxFontSizeMultiplier={1.3}", to: "maxFontSizeMultiplier={3}" },
  noExpanded: { file: PROFILE, from: "kind=\"link\" expanded={choosingHello}", to: "kind=\"link\" expanded={!choosingHello}" },
  noWillSend: { file: PROFILE, from: "{choice === null ? null : (", to: "{true ? null : (" },
  sentUnsaid: { file: PROFILE, from: "setNotice(\"Friend request sent.\");", to: "" },
  focusJumps: { file: KIT, from: "borderWidth: 2, paddingVertical: space.small - 1, paddingHorizontal: space.medium - 1 }", to: "borderWidth: 2 }" },
  onTop: { file: KIT, from: "input.multiline ? \"top\" : \"center\"", to: "\"center\"" },
  capital: { file: "viewmodel/displayNames.ts", from: "return LANGUAGE_WORD_MAP.reduce((text, [pattern, name]) => text.replace(pattern, name), words);", to: "return words;" },
  listAbove: { file: PROFILE, from: "<Text style={look.strong}>{DISCOVERY_LABELS.chooseIntro}</Text>", to: "" },
};
