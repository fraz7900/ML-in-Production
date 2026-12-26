// Review only: changes put into the source in memory. `from` must be there exactly once.
const KIT = "ui/kit.tsx";
const PROFILE = "screens/ProfileScreen.tsx";
const CHAT = "screens/ChatScreen.tsx";
const REQUESTS = "screens/RequestsScreen.tsx";
const SEARCH = "screens/DiscoveryScreen.tsx";
const NAMES = "viewmodel/displayNames.ts";
const APP = "SignedInApp.tsx";
const HOOK = "ui/useStyles.ts";
module.exports = {
  original:{file:PROFILE},
  draftBlank: {file:KIT,from:"backgroundColor: c.field, color: c.text, fontSize",to:"backgroundColor: c.field, color: c.field, fontSize"},
  friendIndex: {file:"screens/FriendsScreen.tsx",from:"key={friendship.id}",to:"key={items.indexOf(friendship)}"},
  searchIndex: {file:SEARCH,from:"key={card.accountId}",to:"key={list.items.indexOf(card)}"},
  keyedSend: {file:PROFILE,from:"<Button label={DISCOVERY_LABELS.sendRequest}",to:"<Button key={choice?.key} label={DISCOVERY_LABELS.sendRequest}"},
  lowPreview: {file:PROFILE,from:"<Text style={look.body}>{choice.label}",to:"<Text style={[look.body,{color:require('../ui/theme').colours.dark.page}]}>{choice.label}"},
  // Suggested repairs, to show that the probes can be green.
  fixComposer: { file: KIT, from: "style={[styles.input, focused && styles.inputFocused]}", to: "style={[styles.input, focused && styles.inputFocused, input.style]}" },
  fixQuestion: { file: PROFILE, from: "disabled={choice === null || sending} busy={sending} onPress={() => void send(choice)}", to: "disabled={choice === null || sending || asking} busy={sending} onPress={() => void send(choice)}" },
  // ---- colours and sizes
  byName: { file: KIT, from: "borderRadius: radius.round, backgroundColor: c.tint", to: "borderRadius: radius.round, backgroundColor: \"orange\"" },
  byConst: { file: KIT, from: "tile: { backgroundColor: c.tile", to: "tile: { backgroundColor: [\"tea\", \"l\"].join(\"\")" },
  edgeConst: { file: KIT, from: "borderWidth: 2, borderColor: \"transparent\"", to: "borderWidth: 2, borderColor: [\"tea\", \"l\"].join(\"\")" },
  noColour: { file: KIT, from: "chipText: { color: c.text, fontSize", to: "chipText: { fontSize" },
  bareText: { file: PROFILE, from: "<Text style={look.small}>{languageName(code)}</Text>", to: "<Text>{languageName(code)}</Text>" },
  fixedNumber: { file: KIT, from: "notice: { color: c.greyText, fontSize: type.body }", to: "notice: { color: c.greyText, fontSize: type.body, height: 20 }" },
  fixedConst: { file: KIT, from: "chip: { minHeight: TOUCH_HEIGHT,", to: "chip: { height: TOUCH_HEIGHT, minHeight: TOUCH_HEIGHT," },
  fixedMax: { file: KIT, from: "chip: { minHeight: TOUCH_HEIGHT,", to: "chip: { maxHeight: 48, minHeight: TOUCH_HEIGHT," },
  lowTab: { file: APP, from: "tab: { flex: 1, minHeight: TOUCH_HEIGHT", to: "tab: { flex: 1, minHeight: 30" },
  lowReport: { file: CHAT, from: "reportMessage: { minHeight: TOUCH_HEIGHT", to: "reportMessage: { minHeight: 30" },
  alwaysLight: { file: HOOK, from: "return useColorScheme() === \"dark\" ? dark : light;", to: "return light;" },
  wrongPair: { file: CHAT, from: "mineText: { color: c.onAction }", to: "mineText: { color: c.action }" },
  greyOnGrey: { file: KIT, from: "chipText: { color: c.text", to: "chipText: { color: c.fieldEdge" },
  // ---- what the brief asks of the screens
  cutBio: { file: PROFILE, from: "<Text style={look.body}>{profile.bio}</Text>", to: "<Text style={look.body} numberOfLines={1}>{profile.bio}</Text>" },
  tabNoSign: { file: APP, from: "tabActive: { borderTopColor: c.action }", to: "tabActive: {}" },
  bubbleWide: { file: CHAT, from: "bubbleWrap: { maxWidth: \"85%\" }", to: "bubbleWrap: {}" },
  bubbleSides: { file: CHAT, from: "mineWrap: { alignSelf: \"flex-end\" }", to: "mineWrap: { alignSelf: \"flex-start\" }" },
  corners: { file: CHAT, from: "const BUBBLE_RADIUS = 20;", to: "const BUBBLE_RADIUS = 2;" },
  acceptPlain: { file: REQUESTS, from: "kind={action === \"accept\" ? \"primary\" : \"secondary\"}", to: "kind=\"secondary\"" },
  noFrom: { file: REQUESTS, from: "accessibilityLabel={sent ? `To ${handle}` : `From ${handle}`} ", to: "" },
  questionSmall: { file: REQUESTS, from: "question ? look.heading : ", to: "" },
  circleSpeaks: { file: KIT, from: "style={styles.circle} accessibilityElementsHidden importantForAccessibility=\"no-hide-descendants\"", to: "style={styles.circle}" },
  tabUnsaid: { file: APP, from: "accessibilityRole=\"button\" accessibilityState={{ selected }}", to: "accessibilityRole=\"button\"" },
  // ---- sending
  firstAlways: { file: PROFILE, from: "onPress={() => void send(choice)}", to: "onPress={() => void send(choices[0] ?? null)}" },
  hidden: { file: PROFILE, from: "{choice === null ? null : <Text style={look.body}>{choice.label}</Text>}", to: "" },
  noLock: { file: PROFILE, from: "if (picked === null || sendLock.current) return;", to: "if (picked === null) return;" },
  nameSent: { file: "viewmodel/discovery.ts", from: "? { introPromptId: promptId, introLanguage: value }", to: "? { introPromptId: promptId, introLanguage: languageName(value) }" },
  likesAll: { file: NAMES, from: "other.interests.filter((slug) => own.interests.includes(slug))", to: "other.interests" },
  noName: { file: NAMES, from: "  bn: \"Bengali\",\n", to: "" },
  rawTag: { file: SEARCH, from: "<Text style={look.small}>{languageName(code)}</Text>", to: "<Text style={look.small}>{code}</Text>" },
};
Object.assign(module.exports, require("./faults-l4.js"), require("./faults-b7.js"), require("./faults-b8.js"));
