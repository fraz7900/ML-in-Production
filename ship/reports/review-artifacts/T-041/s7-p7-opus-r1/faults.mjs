const L = "ui/PracticeLayer.tsx", W = "ui/PracticeWait.tsx", V = "viewmodel/practiceWait.ts", U = "ui/Underneath.tsx", S = "SignedInApp.tsx", C = "ui/CallLayer.tsx";
const A = "viewmodel/practiceAsk.ts", P = "ui/PracticePart.tsx", PS = "screens/ProfileScreen.tsx", D = "screens/DiscoveryScreen.tsx", N = "screens/NotYet.tsx";

const left = ["none", "card-silent", "report-does-yes", "back-not-again", "wait-text-not-scroll", "wait-ios-reachable", "wait-android-reachable", "wait-not-full",
  "wait-see-through", "conflict-without-text", "limit-can-retry", "layer-key-differs", "practice-active-silent", "friend-connecting-silent"];
/** The tests each set runs. */
export const tests = {
  p7b: "/(t041-s7-|practice|signedInApp|callLayer|callUi|t033-s3|t041-s5e|surface)[^/]*\\.test\\.tsx?$",
  p8: "/(practiceAsk|practiceScreen|practiceTexts|astraCoverage|behaviour|surface|misc|parkedModules|t033-s3)[^/]*\\.test\\.tsx?$",
  p7a: "/(callPeerAbsence|misc|callRefreshWiring|consentContract|eventSocket|kit|t041-s7-|signedInApp|callLayer|callUi|t033-s3|t041-s5e|surface)[^/]*\\.test\\.tsx?$",
};

export const sets = {
  p7b: {
    none: [],
    "card-silent": [[L, " useSpoken={useSpoken} />", " />"]],
    "card-gone": [[L, '<PracticeCard key="card" door={practice.answer} onReport={noop} useSpoken={useSpoken} />', ""]],
    "report-does-yes": [[L, "onReport={noop}", "onReport={(r) => practice.answer.yes(r.id)}"]],
    "wait-under-card-hidden": [[L, "covered={underCall || connecting}", "covered={underCall}"]],
    "touches-blocked": [[L, 'pointerEvents="box-none"', 'pointerEvents="auto"']],
    "ios-not-hidden-under-call": [[L, "accessibilityElementsHidden={underCall}", "accessibilityElementsHidden={false}"]],
    "back-not-again": [[L, "}, [practice, top]);", "}, [practice]);"]],
    "back-lets-through": [[L, "      return true;\n", "      return false;\n"]],
    "wait-text-not-scroll": [[W, "<ScrollView contentContainerStyle={styles.middle}>", "<View style={styles.middle}>"], [W, "</ScrollView>", "</View>"]],
    "wait-ios-reachable": [[W, "accessibilityElementsHidden={covered}", "accessibilityElementsHidden={false}"]],
    "wait-android-reachable": [[W, 'covered ? "no-hide-descendants" : "auto"', '"auto"']],
    "wait-not-full": [[W, 'all: { flex: 1, backgroundColor: "#fff" }', 'all: { backgroundColor: "#fff" }']],
    "wait-see-through": [[W, 'all: { flex: 1, backgroundColor: "#fff" }', "all: { flex: 1 }"]],
    "conflict-without-text": [[V, 'refusal ?? "failed"', 'refusal === "conflict" ? "failed" : refusal ?? "failed"']],
    "limit-can-retry": [[V, "canRetry ? [RETRY] : []", 'canRetry || refusal === "person_limit" ? [RETRY] : []']],
    "close-is-cancelOpen": [[V, "else practice.dismiss();", "else practice.cancelOpen();"]],
    "full-forgets-connecting": [[V, " || practice.answer.snapshot().connecting)", ")"]],
    "under-forgets-answer": [[U, "const gone = asked || answering;", "const gone = asked;"]],
    "covered-context-off": [[U, " || practiceFull(practice);", ";"]],
    "app-hands-no-practice-to-chat": [[S, "        <Underneath calls={calls} practice={practice}>\n          <ChatScreen", "        <Underneath calls={calls}>\n          <ChatScreen"]],
    "layer-key-differs": [[S, '        </Underneath>\n        {practiceLayer}\n        {callLayer}', '        </Underneath>\n        <PracticeLayer key="chat" practice={practice} calls={calls} />\n        {callLayer}']],
    "practice-active-silent": [[C, "snapshot?.practice !== undefined && model?.status === CONNECTING_TEXT", "snapshot?.practice !== undefined"]],
    "friend-connecting-silent": [[C, "snapshot?.practice !== undefined && model?.status === CONNECTING_TEXT", "model?.status === CONNECTING_TEXT"]],
  },
  p8: {
    none: [],
    "unknown-shows": [[A, "state === null || shared.length === 0", "shared.length === 0"]],
    "no-shared-shows": [[A, "state === null || shared.length === 0", "state === null"]],
    "off-can-ask": [[A, 'if (off !== null) return { kind: "off", text: off };', ""]],
    "first-language-chosen": [[A, "shared.length === 1 ? shared[0]! : null", "shared[0] ?? null"]],
    "first-sentence-chosen": [[A, "const { promptId } = picked;", 'const promptId = picked.promptId ?? "practice_short";']],
    "my-languages": [[A, "theirs.languages.filter((code) => own?.languages.includes(code) === true)", "own?.languages.filter((code) => code !== \"\") ?? []"]],
    "language-not-named-by-user": [[A, "picked.language !== null && shared.includes(picked.language)", "picked.language !== null"]],
    "twice": [[A, "      if (busy) return false;\n", ""]],
    "after-left": [[A, "allowed && !left && door.ask(choice)", "allowed && door.ask(choice)"]],
    "busy-for-ever": [[A, "        busy = false;\n", ""]],
    "keeps-choice": [[P, "if (await asking.tap({ to: profile.accountId, name: profile.handle, ...chosen })) setPicked(NOTHING_PICKED);", "await asking.tap({ to: profile.accountId, name: profile.handle, ...chosen });"]],
    "never-started": [[P, "  useEffect(() => asking.start(), [asking]);\n", ""]],
    "ask-always-on": [[P, "            disabled={chosen === null}\n", ""]],
    "part-without-key": [[PS, "<PracticePart key={profile.accountId} ", "<PracticePart "]],
    "not-passed-on": [[D, " practice={practice} {...", " {..."]],
    "settings-line-gone": [[N, "      <PracticeStateLine own={practiceOwn} />\n", ""]],
    "settings-ready-line": [[A, 'state === "practice_off" ? PRACTICE_OFF_TEXT', 'state === "ready" ? "Practice calls are on." : state === "practice_off" ? PRACTICE_OFF_TEXT']],
    "off-hint-gone": [[P, "          <Text>{PART_HINT}</Text>\n", ""]],
    "no-radiogroup": [[P, '<View accessibilityRole="radiogroup" style={styles.row}>', "<View style={styles.row}>"]],
    "looks-not-chosen": [[P, "style={[styles.choice, selected && styles.choiceOn]}", "style={[styles.choice]}"]],
  },
  p7a: {
    none: [],
    "banner-outside-chat": [[S, "          {banner}\n        </Underneath>\n        {callLayer}", "        </Underneath>\n        {banner}\n        {callLayer}"]],
    "tabs-outside": [[S, "        {/* Under a full screen nothing is reached, the tabs neither (F-T-033-704). */}\n", "      </Underneath>\n"], [S, "        </Row>\n      </Underneath>\n", "        </Row>\n"]],
    "update-notice-gone": [[S, '        {socketStatus === "update_required" ? <Notice text="Please update Yaarian to keep receiving live updates." tone="error" /> : null}\n', ""]],
    "update-notice-outside": [[S, '        {socketStatus === "update_required" ? <Notice text="Please update Yaarian to keep receiving live updates." tone="error" /> : null}\n', ""], [S, "        </Row>\n      </Underneath>\n", '        </Row>\n      </Underneath>\n      {socketStatus === "update_required" ? <Notice text="Please update Yaarian to keep receiving live updates." tone="error" /> : null}\n']],
    "android-says-too": [["ui/useSpoken.ts", ' && Platform.OS === "ios"', ""]],
    "said-at-each-drawing": [["ui/useSpoken.ts", "[saying]", "[{}]"]],
    "call-silent": [[C, "useSpoken(model?.status ?? null);", "useSpoken(null);"]],
    "spoken-interrupts": [["ui/useSpoken.ts", "{ queue: true }", "{ queue: false }"]],
    "button-46": [["ui/kit.tsx", "button: { minHeight: 48,", "button: { minHeight: 46,"]],
    "button-text-at-top": [["ui/kit.tsx", ', justifyContent: "center" },\n  primary', " },\n  primary"]],
    "status-not-live": [["ui/CallOverlay.tsx", '<Text accessibilityLiveRegion="polite" style={styles.status}>', "<Text style={styles.status}>"]],
  },
};

/** The P7b faults that the first set did not notice, against every other test file that names a changed part. */
sets.p7bmore = Object.fromEntries(left.map((name) => [name, sets.p7b[name]]));
tests.p7bmore = "/(clientSync|handleBookSession|p2-|callRefreshWiring|parkedModules|peerLabel|sessionLifecycle|sessionRenewOnline|callPeerAbsence|call[A-Z])[^/]*\\.test\\.tsx?$";
