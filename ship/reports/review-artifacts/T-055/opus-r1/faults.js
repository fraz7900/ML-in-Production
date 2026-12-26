// Review only: changes put into the source in memory. `from` must be there exactly once.
const APP = "SignedInApp.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
const DRAFT = "viewmodel/profileSetup.ts";
const PROFILE = "screens/ProfileScreen.tsx";
const REQUESTS = "screens/RequestsScreen.tsx";
const CHAT = "viewmodel/chat.ts";
const DISCOVERY = "viewmodel/discovery.ts";
const ENDPOINTS = "api/endpoints.ts";
module.exports = {
  // ---- suggested repairs, to show that the probes can be green
  fixes: [
    // the bio is sent only when the person has changed it
    { file: SETUP, from: "buildProfileUpdate({ ...draft, bio }, catalog)", to: "buildProfileUpdate(initial !== undefined && bio === (initial.bio ?? \"\") ? { interests: draft.interests, languages: draft.languages } : { ...draft, bio }, catalog)" },
    // an opener that this app cannot read is left out
    { file: ENDPOINTS, from: "z.array(Friendship).max(MAX_LIST_ITEMS)", to: "z.array(Friendship.extend({ opener: Friendship.shape.opener.catch(undefined) })).max(MAX_LIST_ITEMS)" },
    // the friends are read once, under the loader's own rule for late answers: here only the late list is left out
    { file: APP, from: "        friends.set(list);\n        if (navGen", to: "        if (navGen" },
  ],
  // ---- b3
  tidyNotSent: { file: DRAFT, from: "{ ok: true, bio: tidy }", to: "{ ok: true, bio: raw }" },
  nullNotSent: { file: DRAFT, from: 'if (tidy === "") return { ok: true, bio: null };', to: 'if (tidy === "") return { ok: true, bio: undefined as never };' },
  wrongSentence: { file: SETUP, from: "setError(bioCheck.message);", to: 'setError("Something went wrong.");' },
  noSaveLock: { file: SETUP, from: "if (saving.current) return;", to: "" },
  wordsLost: { file: SETUP, from: "setError(messageFor(failure));", to: 'setError(messageFor(failure)); setDraft((now) => ({ ...now, bio: "" }));' },
  saveStaysLocked: { file: SETUP, from: "      saving.current = false;\n", to: "" },
  savedNotKept: { file: APP, from: "                  profile.set(saved);\n                  setEditingProfile(false);", to: "                  setEditingProfile(false);" },
  bioNotInSearch: { file: "screens/DiscoveryScreen.tsx", from: "<Text numberOfLines={2}>{card.bio}</Text>", to: "<Text>{card.bio}</Text>" },
  bioNotOnProfile: { file: PROFILE, from: "{profile.bio === undefined ? null : <Text>{profile.bio}</Text>}", to: "" },
  editNotClosedByTab: { file: APP, from: "setChatGone(false);\n              setEditingProfile(false);\n", to: "setChatGone(false);\n" },
  // ---- b4
  noSendLock: { file: PROFILE, from: "|| sendLock.current) return;", to: ") return;" },
  sendsHello: { file: PROFILE, from: "onPress={() => void send(question)}", to: "onPress={() => void send(choices[0]!)}" },
  noActLock: { file: REQUESTS, from: "    if (acting.current.has(row.id)) return;\n", to: "" },
  helloLandsToo: { file: REQUESTS, from: 'if (action === "accept" && isQuestionPrompt(updated.introPromptId))', to: 'if (action === "accept")' },
  wrongPerson: { file: APP, from: "item.friend === request.from", to: "item !== undefined" },
  noNavGuard: { file: APP, from: 'if (navGen.current !== gen || tabRef.current !== "requests" || coveredRef.current || chatWithRef.current !== null) return;', to: "" },
  noCoverGuard: { file: APP, from: 'if (navGen.current !== gen || tabRef.current !== "requests" || coveredRef.current || chatWithRef.current !== null) return;', to: 'if (tabRef.current !== "requests" || chatWithRef.current !== null) return;' },
  openerSwapped: { file: CHAT, from: "friendship.opener.askedBy === me", to: "friendship.opener.askedBy !== me" },
  voiceLater: { file: PROFILE, from: "helloChoices(own, CALL_START_ENABLED)", to: "helloChoices(own, true)" },
  unknownThrows: { file: DISCOVERY, from: "return UNKNOWN_INTRO_TEXT;", to: "throw new Error(selection.introPromptId);" },
  placeholderUnchecked: { file: ENDPOINTS, from: '  .refine(knownPlaceholderOk, "intro placeholder must match the prompt: exactly the one value it needs")\n', to: "" },
};
