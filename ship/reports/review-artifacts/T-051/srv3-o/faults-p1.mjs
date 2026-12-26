const T = ["src/friend-request-answer.test.ts"];
const one = (from, to, tests = T) => ({ tests, edits: [["friends.ts", from, to]] });
const MADE = "friendship = friendshipView({ ...inserted, friend: row.sender, friendHandle: accounts.get(row.sender)!.handle });";
export const FAULTS = {
  friendIsMe: one(MADE, MADE.replace("friend: row.sender", "friend: me")),
  handleOfMe: one(MADE, MADE.replace("accounts.get(row.sender)!", "accounts.get(me)!")),
  sinceOfClock: one(MADE, MADE.replace("{ ...inserted,", "{ ...inserted, since: new Date(),")),
  sinceOfRequest: one(MADE, MADE.replace("{ ...inserted,", "{ ...inserted, since: row.created_at,")),
  openerLost: one(MADE, MADE.replace("{ ...inserted,", "{ ...inserted, opener_asked_by: null,")),
  otherId: one(MADE, MADE.replace("{ ...inserted,", "{ ...inserted, id: newOpaqueId(\"fshp\"),")),
  openerOfHello: one("const asked = INTRO_PROMPTS[row.intro_prompt_id as IntroPromptId]?.kind === \"question\";", "const asked = true;"),
  noFriendship: one("(friendship === undefined ? {} : { friendship })", "{}"),
  languageLost: one("...row.opener_language !== null && { introLanguage: row.opener_language },", ""),
  eventCarriesIt: one("const updated = { ...row, status };", "const updated = { ...row, status, friendship };"),
  viewWithoutHandleCheck: one("since: since.toISOString(),\n", "since: since.toISOString().replace(/\\.\\d+Z/, \"Z\"),\n"),
  pushLost: one("deliver([row.sender], (account) => delivery.standard(account, { kind: \"friend.request.accepted\", friendshipId }));", "",
    [...T, "src/bio-opener.test.ts", "src/backend.test.ts"]),
};
