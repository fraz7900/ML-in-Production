// Review only (b7 and b8): faults of my own, and round 2's unnoticed ones for today's source. `from` exactly once.
const KIT = "ui/kit.tsx";
const PROFILE = "screens/ProfileScreen.tsx";
const SEARCH = "screens/DiscoveryScreen.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
const REQUESTS = "screens/RequestsScreen.tsx";
const PANEL = "ui/ReportPanel.tsx";
const APP = "SignedInApp.tsx";
const WALK = "@test:walk.test.ts";
module.exports = {
  // ---- the nine that round 2 saw nobody notice
  tabAsksNothing: { file: APP, from: "if (editingProfile && editDirty) {", to: "if (false) {" },
  backAsksNothing: { file: SETUP, from: "dirty ? setConfirmLeave(true) : onBack()", to: "onBack()" },
  leaveStays: { file: APP, from: "if (next !== null) setTab(next);", to: "" },
  editFromOld: { file: APP, from: "initial={editProfile.profile}", to: "initial={profile.data}" },
  unlistedHidden: { file: SETUP, from: "...draft.languages.filter((code) => !catalog.languages.includes(code))", to: "" },
  saveSilent: { file: SETUP, from: "      setError(UNLISTED_SELECTION_TEXT);\n", to: "" },
  strictEvents: { file: "events/serverEvents.ts", from: "      if (hit.ok) return", to: "      if (false) return" },
  noWords: { file: PROFILE, from: "<Text style={look.small}>In their own words</Text>", to: "" },
  otherWordsIgnored: { file: PROFILE, from: "onPress={() => void send(choice)}", to: "onPress={() => void send(choices[0]!)}" },
  // ---- the repairs of b7, each taken out again
  formGone: { file: APP, from: "key={editSession.current}", to: "key={`${editSession.current} ${pendingTab !== null}`}" },
  formShown: { file: SETUP, from: "accessibilityElementsHidden={askingLeave}\n        importantForAccessibility={askingLeave ? \"no-hide-descendants\" : \"auto\"}", to: "" },
  keepLoses: { file: SETUP, from: "            setConfirmLeave(false);\n            onCancelLeave?.();", to: "            setConfirmLeave(false);\n            setDraft(start);\n            onCancelLeave?.();" },
  settingsTabQuiet: { file: APP, from: "if (editingProfile && editDirty) {", to: "if (editingProfile && editDirty && item.key !== tab) {" },
  pendingStays: { file: APP, from: "    editSession.current += 1;\n    setEditDirty(false);\n    setEditSaving(false);\n    setPendingTab(null);\n    setEditingProfile(false);", to: "    editSession.current += 1;\n    setEditDirty(false);\n    setEditSaving(false);\n    setEditingProfile(false);" },
  bareCode: { file: APP, from: "message: messageFor(failure)", to: "message: String((failure as Error).message)" },
  waitNoBack: { file: APP, from: "reload: loadEditProfile }}\n                onBack={closeEditProfile}", to: "reload: loadEditProfile }}" },
  tabWhileSaving: { file: APP, from: "if (editingProfile && editSaving) return;", to: "" },
  backWhileSaving: { file: SETUP, from: "busy ? undefined : dirty", to: "dirty" },
  bioAlways: { file: SETUP, from: "bio !== (start.bio ?? \"\")", to: "true" },
  oldBioChecked: { file: SETUP, from: "    if (bioChanged) {\n", to: "    if (bio !== \"\") {\n" },
  staleVisit: { file: SEARCH, from: "    if (visit !== undefined && visit !== visitSeq.current) return;\n", to: "" },
  staleUnmounted: [
    { file: SEARCH, from: "    if (visit !== undefined && visit !== visitSeq.current) return;\n", to: "" },
    { file: PROFILE, from: "if (!mounted.current || ", to: "if (" },
  ],
  thirdPerson: { file: "viewmodel/chat.ts", from: "if (askedBy !== me && askedBy !== friendship.friend) return null;", to: "" },
  emptyUnread: { file: REQUESTS, from: "{inbox.data === null ? null : rows.incoming.length", to: "{rows.incoming.length" },
  dimChosen: { file: KIT, from: "selected && styles.chipTextOn, disabled && styles.disabledText]", to: "selected && styles.chipTextOn]" },
  noDash: { file: KIT, from: "disabledPlain: { backgroundColor: \"transparent\", borderWidth: 1, borderStyle: \"dashed\", borderColor: c.fieldEdge }", to: "disabledPlain: { backgroundColor: \"transparent\" }" },
  lineOver: { file: APP, from: "updateLine: { paddingTop: 36,", to: "updateLine: { position: \"absolute\", top: 0, paddingTop: 36," },
  // ---- what the walk should hear or feel
  chipUnsaid: { file: KIT, from: "accessibilityState={{ selected, disabled }}", to: "accessibilityState={{ selected: false, disabled }}" },
  chipAlways: { file: KIT, from: "accessibilityState={{ selected, disabled }}", to: "accessibilityState={{ selected: true, disabled }}" },
  tabUnsaid2: { file: APP, from: "accessibilityState={{ selected }}", to: "accessibilityState={{ selected: false }}" },
  expandedWrong: { file: KIT, from: "{ expanded }", to: "{ expanded: !expanded }" },
  expandedGone: { file: KIT, from: "...(expanded === undefined ? {} : { expanded })", to: "" },
  offUnsaid: { file: KIT, from: "accessibilityState={{ disabled, busy,", to: "accessibilityState={{ disabled: false, busy," },
  boxFrozen: { file: KIT, from: "accessibilityState={{ checked, disabled }}", to: "accessibilityState={{ checked: false, disabled }}" },
  boxInverted: { file: KIT, from: "accessibilityState={{ checked, disabled }}", to: "accessibilityState={{ checked: !checked, disabled }}" },
  blockDeadProfile: { file: PANEL, from: "if (blockReady?.() === false) return;", to: "if (target.context === \"profile\") return; if (blockReady?.() === false) return;" },
  blockDeadChat: { file: PANEL, from: "if (blockReady?.() === false) return;", to: "if (target.context !== \"profile\") return; if (blockReady?.() === false) return;" },
  saveDeadInEdit: { file: SETUP, from: "onPress={() => void save()}", to: "onPress={() => (initial === undefined ? void save() : undefined)}" },
  // ---- no fault: the walk also writes down what is drawn and what is pressed, by the title of the screen
  pairs: [
    { file: WALK, from: "const picture = () =>", to: "const titleOf = () => app.drawn().filter((one) => typeof one.type === \"string\" && one.props[\"accessibilityRole\"] === \"header\").map((one) => one.words).at(0) ?? \"?\";\nconst drawnPairs = new Set<string>(); const usedPairs = new Set<string>();\nconst pairOf = (one: Drawn) => `${titleOf()} | ${one.owner} | ${(one.props[\"accessibilityLabel\"] as string | undefined) ?? one.words}`;\nconst picture = () =>" },
    { file: WALK, from: "  expect(app.problems).toEqual([]);\n};\nconst start", to: "  for (const one of app.drawn()) if (one.touchable && (isButton(one) || isField(one)) && (one.props[\"accessibilityState\"] as { disabled?: boolean } | undefined)?.disabled !== true) drawnPairs.add(pairOf(one));\n  expect(app.problems).toEqual([]);\n};\nconst start" },
    { file: WALK, from: "  usedControls.add(nameOf(found));\n  const before = picture();", to: "  usedControls.add(nameOf(found)); usedPairs.add(pairOf(found));\n  const before = picture();" },
    { file: WALK, from: "  usedControls.add(nameOf(found));\n  if (typeof value", to: "  usedControls.add(nameOf(found)); usedPairs.add(pairOf(found));\n  if (typeof value" },
    { file: WALK, from: "  usedControls.add(nameOf(found));\n  found.props.onClick", to: "  usedControls.add(nameOf(found)); usedPairs.add(pairOf(found));\n  found.props.onClick" },
    { file: WALK, from: "it(\"has walked every screen there is\"", to: "it(\"PAIRS\", () => {\n  require(\"fs\").writeFileSync(\"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/data/app-last-p/pairs.json\", JSON.stringify({ drawn: [...drawnPairs].sort(), used: [...usedPairs].sort() }, null, 1));\n  app = startApp();\n});\nit(\"has walked every screen there is\"" },
  ],
};
