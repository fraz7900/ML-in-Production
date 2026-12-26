// Review only, round 2: changes put into the source in memory. `from` must be there exactly once.
const APP = "SignedInApp.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
const DRAFT = "viewmodel/profileSetup.ts";
const PROFILE = "screens/ProfileScreen.tsx";
const REQUESTS = "screens/RequestsScreen.tsx";
const ENDPOINTS = "api/endpoints.ts";
const EVENTS = "events/serverEvents.ts";
const GUARD = 'if (navGen.current !== gen || tabRef.current !== "requests" || coveredRef.current || chatWithRef.current !== null) return;';
module.exports = {
  // ---- suggested repairs, to show that the probes can be green
  fixes: [
    // the form stays mounted beneath its own question, for "Back" and for a tab alike
    { file: APP, from: "            pendingTab !== null ? (", to: "            false ? (" },
    { file: APP, from: "                onDirtyChange={setEditDirty}", to: "                onDirtyChange={setEditDirty}\n                pending={pendingTab === null ? null : { keep: () => setPendingTab(null), go: () => { const next = pendingTab; closeEditProfile(); setTab(next); } }}" },
    { file: APP, from: "    editSession.current += 1;\n    setEditDirty(false);\n    setEditingProfile(false);", to: "    editSession.current += 1;\n    setPendingTab(null);\n    setEditDirty(false);\n    setEditingProfile(false);" },
    { file: APP, from: "if (editingProfile && editDirty && item.key !== tab) {", to: "if (editingProfile && editDirty) {" },
    { file: SETUP, from: "  onDirtyChange,\n}: {", to: "  onDirtyChange,\n  pending = null,\n}: {" },
    { file: SETUP, from: "if (confirmLeave && onBack !== undefined) {", to: "if ((confirmLeave || pending !== null) && onBack !== undefined) {" },
    { file: SETUP, from: "onKeep={() => setConfirmLeave(false)}", to: "onKeep={() => { setConfirmLeave(false); pending?.keep(); }}" },
    { file: SETUP, from: "          setConfirmLeave(false);\n          onBack();", to: "          setConfirmLeave(false);\n          if (pending !== null) pending.go(); else onBack();" },
    // changed means: other than what was read
    { file: SETUP, from: "  const [bioChanged, setBioChanged] = useState(false);", to: "  const bioChanged = (draft.bio ?? \"\") !== (start.bio ?? \"\");" },
    { file: SETUP, from: "          setBioChanged(true);\n", to: "" },
    // the app's own sentence, not the code
    { file: APP, from: 'failure instanceof ApiError ? failure.message : "Something went wrong. Please try again."', to: 'require("./hooks/useLoader").messageFor(failure)' },
    // an opener that neither of the two asked
    { file: "viewmodel/chat.ts", from: "if (friendship.opener === undefined) return null;", to: "if (friendship.opener === undefined || (friendship.opener.askedBy !== me && friendship.opener.askedBy !== friendship.friend)) return null;" },
  ],
  // ---- the six that round 1 asked for
  noNavGuard: { file: APP, from: GUARD, to: "" },
  noCoverGuard: { file: APP, from: GUARD, to: 'if (tabRef.current !== "requests" || chatWithRef.current !== null) return;' },
  sendsHello: { file: PROFILE, from: "onPress={() => void send(question)}", to: "onPress={() => void send(choices[0]!)}" },
  helloLandsToo: { file: REQUESTS, from: 'if (action === "accept" && isQuestionPrompt(updated.introPromptId))', to: 'if (action === "accept")' },
  placeholderUnchecked: { file: ENDPOINTS, from: '  .refine(knownPlaceholderOk, "intro placeholder must match the prompt: exactly the one value it needs")\n', to: "" },
  saveStaysLocked: { file: SETUP, from: "      saving.current = false;\n", to: "" },
  // ---- the repairs of b5, each taken out again
  bioAlwaysSent: { file: SETUP, from: "catalog, bioChanged);", to: "catalog, true);" },
  editFromOld: { file: APP, from: "initial={editProfile.profile}", to: "initial={profile.data}" },
  lateSaveCloses: { file: APP, from: "if (editSession.current === asked) closeEditProfile();", to: "closeEditProfile();" },
  lateReadCounts: { file: APP, from: 'if (editSession.current === mine) setEditProfile({ kind: "loaded", profile: loaded });', to: 'setEditProfile({ kind: "loaded", profile: loaded });' },
  fieldOpenWhileSaving: { file: SETUP, from: "        editable={!busy}\n", to: "" },
  backAsksNothing: { file: SETUP, from: "(dirty && !busy ? setConfirmLeave(true) : onBack())", to: "onBack()" },
  tabAsksNothing: { file: APP, from: "if (editingProfile && editDirty && item.key !== tab) {", to: "if (false) {" },
  leaveStays: { file: APP, from: "                  closeEditProfile();\n                  setTab(next);", to: "                  closeEditProfile();" },
  unlistedHidden: { file: SETUP, from: "...draft.languages.filter((code) => !catalog.languages.includes(code))", to: "" },
  saveSilent: { file: SETUP, from: "      setError(UNLISTED_SELECTION_TEXT);\n", to: "" },
  notSpoken: { file: SETUP, from: "  useSpoken(error);\n", to: "" },
  countRaw: { file: DRAFT, from: "bioLength(tidyBio(raw))", to: "bioLength(raw)" },
  strictOpener: { file: ENDPOINTS, from: "    : { id: item.id, friend: item.friend, friendHandle: item.friendHandle, since: item.since };", to: "    : (FriendshipOpener.parse(item.opener) as never);" },
  strictEvents: { file: EVENTS, from: "      if (hit.ok) return", to: "      if (false) return" },
  lateListCounts: { file: APP, from: "            ? current ?? list\n            : { items: [...current.items, created] },", to: "            ? list\n            : list," },
  noWords: { file: PROFILE, from: "<Text style={look.small}>In their own words</Text>", to: "" },
  noWordsSearch: { file: "screens/DiscoveryScreen.tsx", from: "<Text style={look.small}>In their own words</Text>", to: "" },
  // ---- the joining
  noFirstHello: { file: PROFILE, from: "choices[0]?.key ?? null", to: "null" },
  otherWordsIgnored: { file: PROFILE, from: "onPress={() => void send(choice)}", to: "onPress={() => void send(choices[0]!)}" },
};
