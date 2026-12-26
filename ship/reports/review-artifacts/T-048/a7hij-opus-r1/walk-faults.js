// Review only: mistakes put in the product in memory, one at a time, for A7e's walk.
// a*: on screens that the walk draws. b*: what a phone shows or refuses, and a drawing without a phone does not.
// c*: in states that a tester can reach and the walk may not. d*: the walk's own helpers.
module.exports = {
  // a: the drawing itself
  a1_effect_gives_value: { file: "src/screens/NotYet.tsx", from: "useEffect(() => practiceOwn?.refresh(), [practiceOwn]);", to: "useEffect(() => 1 as never, [practiceOwn]);" },
  a2_hook_after_condition: { file: "src/screens/ProfileScreen.tsx", from: "  const send = async () => {", to: "  if (notice !== null) useRef(0);\n  const send = async () => {" },
  a3_same_key: { file: "src/screens/DiscoveryScreen.tsx", from: "key={card.accountId}", to: "key={card.handle.length}" },
  a4_no_key: { file: "src/screens/RequestsScreen.tsx", from: "<View key={row.id} style", to: "<View style" },
  a5_endless: { file: "src/screens/ProfileSetupScreen.tsx", from: "  const update = buildProfileUpdate(draft, catalog);", to: "  const update = buildProfileUpdate(draft, catalog);\n  const [, again] = useState({});\n  again({});" },
  a6_blank_screen: { file: "src/screens/SignOutQuestion.tsx", from: "  return (\n", to: "  if (Date.now() > 0) return null;\n  return (\n" },
  a7_timer_left: { file: "src/screens/FriendsScreen.tsx", from: "  const items = friends.data?.items ?? [];", to: "  const items = friends.data?.items ?? [];\n  require(\"react\").useEffect(() => void setInterval(() => undefined, 60_000), []);" },
  a8_throws_when_empty: { file: "src/screens/RequestsScreen.tsx", from: "<Notice text=\"No requests waiting.\" />", to: "(null as never as { a: { b: string } }).a.b" },
  a9_dead_button: { file: "src/screens/SuspendedScreen.tsx", from: "onPress={cancel}", to: "onPress={() => undefined}" },
  a10_throws_in_cover: { file: "src/screens/UpdateCover.tsx", from: "  useBackButton(onNotNow);", to: "  useBackButton(onNotNow);\n  if (shown) throw new Error(\"cover\");" },
  a11_list_not_shown: { file: "src/screens/ChatScreen.tsx", from: "<Text>{message.text}</Text>", to: "<Text />" },
  a12_sent_words_refused: { file: "src/screens/ProfileScreen.tsx", from: "<Notice text={notice} />", to: "<Notice text={{ notice } as never} />" },

  a13_a7b1_crash: { file: "src/ui/ReportPanel.tsx", from: "    onOpenChange?.(isOpen);\n  }, [isOpen, onOpenChange]);", to: "    return onOpenChange?.(isOpen) as never;\n  }, [isOpen, onOpenChange]);" },
  a14_cleanup_throws: { file: "src/screens/RegisterScreen.tsx", from: "return () => heard.remove();", to: "return () => { throw new Error(\"clean-up\"); };" },
  a15_listener_left: { file: "src/screens/RegisterScreen.tsx", from: "return () => heard.remove();", to: "" },
  a16_refused_promise: { file: "src/screens/NotYet.tsx", from: "useEffect(() => practiceOwn?.refresh(), [practiceOwn]);", to: "useEffect(() => void (async () => { throw new Error(\"unhandled\"); })(), [practiceOwn]);" },

  // b: what only a phone refuses or hides
  b1_words_outside_text: { file: "src/screens/RequestsScreen.tsx", from: "<Notice text=\"No pending requests.\" />", to: "\"No pending requests.\"" },
  b2_zero_outside_text: { file: "src/screens/FriendsScreen.tsx", from: "      <Notice text={friends.error} tone=\"error\" />", to: "      <Notice text={friends.error} tone=\"error\" />\n      {items.length && <Text>Your friends</Text>}" },
  b3_all_buttons_dead: { file: "src/ui/kit.tsx", from: "      onPress={onPress}\n      {...(onPressIn", to: "      {...(onPressIn" },
  b4_all_buttons_grey: { file: "src/ui/kit.tsx", from: "      disabled={disabled}\n", to: "      disabled\n" },
  b5_buttons_without_words: { file: "src/ui/kit.tsx", from: "kind === \"link\" && styles.linkText]}>{label}</Text>", to: "kind === \"link\" && styles.linkText]} />" },
  b6_no_typing: { file: "src/ui/kit.tsx", from: "<TextInput {...input} accessibilityLabel", to: "<TextInput editable={input.editable} accessibilityLabel" },
  b7_screen_without_height: { file: "src/ui/kit.tsx", from: "screen: { flex: 1, backgroundColor: \"#fff\" }", to: "screen: { height: 0, overflow: \"hidden\", backgroundColor: \"#fff\" }" },
  b8_all_seen_through: { file: "src/ui/kit.tsx", from: "screen: { flex: 1, backgroundColor: \"#fff\" }", to: "screen: { flex: 1, opacity: 0, backgroundColor: \"#fff\" }" },
  b9_no_touch: { file: "src/ui/kit.tsx", from: "<View style={styles.screen}>", to: "<View style={styles.screen} pointerEvents=\"none\">" },
  b10_android_hidden: { file: "src/ui/kit.tsx", from: "<View style={styles.screen}>", to: "<View style={styles.screen} importantForAccessibility=\"no-hide-descendants\">" },

  // c: states
  c1_unsent_box: { file: "src/ui/SafetyNotices.tsx", from: "  const reports = newest === undefined", to: "  if (newest !== undefined) throw new Error(\"box\");\n  const reports = newest === undefined" },
  c2_wait_with_error: { file: "src/SignedInApp.tsx", from: "function WaitScreen({ title, state, onSignOut }: { title: string; state: Pick<Loaded<unknown>, \"error\" | \"reload\">; onSignOut: () => void }) {", to: "function WaitScreen({ title, state, onSignOut }: { title: string; state: Pick<Loaded<unknown>, \"error\" | \"reload\">; onSignOut: () => void }) {\n  if (state.error !== null) throw new Error(\"wait\");" },
  c3_sign_out_failed: { file: "App.tsx", from: "        <SaidError text={view.error ?? STORAGE_CLEAR_TEXT} />", to: "        {(() => { throw new Error(\"failed\"); })()}" },
  c4_call_screen: { file: "src/ui/CallOverlay.tsx", from: "  const actions = (\n", to: "  if (model !== null) throw new Error(\"call\");\n  const actions = (\n" },
  c5_no_scope: { file: "App.tsx", from: "  if (scope === null) {\n    return over(", to: "  if (scope === null) {\n    throw new Error(\"no scope\");\n    return over(" },
  c6_nobody_found: { file: "src/screens/DiscoveryScreen.tsx", from: "<Notice text={DISCOVERY_LABELS.empty} />", to: "(() => { throw new Error(\"empty\"); })()" },
  c7_search_failed: { file: "src/screens/DiscoveryScreen.tsx", from: "<Notice text={error} tone=\"error\" />", to: "<Notice text={error === null ? null : (() => { throw new Error(\"search\"); })()} tone=\"error\" />" },
  c8_profile_gone: { file: "src/screens/DiscoveryScreen.tsx", from: "{gone ? <SaidError text={PROFILE_GONE_TEXT} /> : null}", to: "{gone ? (() => { throw new Error(\"gone\"); })() : null}" },
  c9_report_only: { file: "src/screens/ChatScreen.tsx", from: "              reportOnly ? <SaidError text={CHAT_GONE_REPORT_TEXT} /> : null", to: "              reportOnly ? (() => { throw new Error(\"only\"); })() : null" },
  c10_deletion_unknown: { file: "src/screens/DeleteScreen.tsx", from: "  const sending = deletion === \"sending\";", to: "  if (deletion === \"unknown\") throw new Error(\"unknown\");\n  const sending = deletion === \"sending\";" },
  c11_message_failed: { file: "src/screens/ChatScreen.tsx", from: "<Notice text={history.error ?? notice} tone=\"error\" />", to: "<Notice text={(history.error ?? notice) === null ? null : (() => { throw new Error(\"send\"); })()} tone=\"error\" />" },
  c12_not_saved_banner: { file: "src/SignedInApp.tsx", from: "  const banner = <Notice", to: "  if (notice !== null) throw new Error(\"banner\");\n  const banner = <Notice" },
  c13_long_wait: { file: "App.tsx", from: "            <SaidError text={view.error} good />", to: "            {(() => { throw new Error(\"slow\"); })()}" },

  // nothing changed, several times: the app's own chance is another each time
  same1: [], same2: [], same3: [], same4: [], same5: [], same6: [],
  // the walk with A7f's waits: a lost socket is not taken again, and a return is given its time
  waits: [
    { file: "realApp/world.ts", from: "    socket().onclose!();\n    await app.pass(2_000);", to: "    const lost = socket();\n    lost.closed = true;\n    lost.onclose!();\n    await app.pass(6_000);" },
    { file: "walk.test.ts", from: "  await app.away();\n  await look();\n  shows(CHAT_GONE_TEXT);", to: "  await look(2_000);\n  await app.away();\n  await look(2_000);\n  shows(CHAT_GONE_TEXT);" },
  ],
  // only the lost socket marked: does a connection really come back in the walk's two seconds?
  marked: { file: "realApp/world.ts", from: "    socket().onclose!();\n", to: "    const lost = socket();\n    lost.closed = true;\n    lost.onclose!();\n" },

  // e: dead buttons and fields of my choice, and the message form (T-048 A7j)
  e1_report_message_dead: { file: "src/screens/ChatScreen.tsx", from: "onPress={() => setReporting({ id: message.id, text: message.text })}", to: "onPress={() => undefined}" },
  e2_form_back_dead: { file: "src/screens/ChatScreen.tsx", from: "() => setReporting(null)}", to: "() => undefined}" },
  e3_send_report_dead: { file: "src/ui/ReportPanel.tsx", from: "onPress={() => void submitReport()}", to: "onPress={() => undefined}" },
  e4_report_words_dead: { file: "src/ui/ReportWords.tsx", from: "onChangeText={change}", to: "onChangeText={() => undefined}" },
  e5_reason_dead: { file: "src/ui/ReportPanel.tsx", from: "onPress={() => setCategory(item.value)}", to: "onPress={() => undefined}" },
  e6_send_dead: { file: "src/screens/ChatScreen.tsx", from: "onPress={() => void send()}", to: "onPress={() => undefined}" },
  e7_message_field_dead: { file: "src/screens/ChatScreen.tsx", from: "onChangeText={setDraft}", to: "onChangeText={() => undefined}" },
  e8_show_more_dead: { file: "src/screens/DiscoveryScreen.tsx", from: "onPress={() => void browse(list.nextCursor ?? undefined)}", to: "onPress={() => undefined}" },
  e9_request_dead: { file: "src/screens/ProfileScreen.tsx", from: "onPress={() => void send()}", to: "onPress={() => undefined}" },
  e10_box_close_dead: { file: "src/ui/SafetyNotices.tsx", from: "onPress={() => outbox.dismiss(newest.accountId)}", to: "onPress={() => undefined}" },
  e11_box_again_dead: { file: "src/ui/SafetyNotices.tsx", from: "onPress={() => void outbox.retry(newest.accountId, blockPeer)}", to: "onPress={() => undefined}" },
  e12_answers_dead: { file: "src/screens/RequestsScreen.tsx", from: "onPress={() => void act(row, action)}", to: "onPress={() => undefined}" },
  e13_save_profile_dead: { file: "src/screens/ProfileSetupScreen.tsx", from: "onPress={() => void save()}", to: "onPress={() => undefined}" },
  e14_message_form_no_words: { file: "src/screens/ChatScreen.tsx", from: "<Text>{reporting.text}</Text>", to: "" },
  e15_message_form_no_panel: { file: "src/screens/ChatScreen.tsx", from: "          <Text>{reporting.text}</Text>\n          {panel}", to: "          <Text>{reporting.text}</Text>" },

  // d: the walk's own
  d1_nothing_mounted: { file: "App.tsx", from: "  const { state } = view;", to: "  const { state } = view;\n  if (state.kind !== \"loading\") return null;" },
};
