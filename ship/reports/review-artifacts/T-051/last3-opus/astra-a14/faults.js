module.exports={
  onlyTea:{file:"screens/ProfileScreen.tsx",from:"send(question)",to:'(question?.key === "ask_tea" && send(question))'},
  noCollapse:{file:"screens/ProfileScreen.tsx",from:"onPress={() => setAsking(false)}",to:"onPress={() => undefined}"},
  noSelf:{file:"viewmodel/chat.ts",from:'askedBy === me ? "You" : friendship.friendHandle',to:'friendship.friendHandle'},
  wrongWord:{file:"screens/ProfileScreen.tsx",from:'send(question)',to:'send(questions[0]!)'},
  deadWord:{file:"screens/ProfileScreen.tsx",from:'setQuestionKey(item.key)',to:'item.key === "ask_day_off" ? undefined : setQuestionKey(item.key)'},
  noFormBio:{file:"screens/ProfileSetupScreen.tsx",from:'...current, bio: text',to:'...current, bio: initial === undefined ? "" : text'},
  deadClear:{file:"screens/ProfileSetupScreen.tsx",from:'...current, bio: text',to:'...current, bio: text || current.bio'},
  order:{file:"screens/ChatScreen.tsx",from:'{opener === null ? null : (',to:'{history.data?.length || opener === null ? null : ('},
  fixes:[
  {file:"events/serverEvents.ts",from:"occurredAt: UtcTimestamp,",to:""},
  {file:"screens/ProfileSetupScreen.tsx",from:'setDraft(toggleDraftLanguage(draft, code, catalog))',to:'setDraft(d => toggleDraftLanguage(d, code, catalog))'},
  {file:"SignedInApp.tsx",from:'const acceptedQuestion =',to:'const atRender = navGen.current; const acceptedQuestion ='},
  {file:"SignedInApp.tsx",from:'const gen = navGen.current;',to:'const gen = atRender;'},
  ]
}
