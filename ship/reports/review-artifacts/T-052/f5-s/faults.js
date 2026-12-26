const m=(file,from,to)=>({file,from,to})
const prof=(a,b)=>m("screens/ProfileScreen.tsx",a,b)
const draft=(a,b)=>m("viewmodel/safetyOutbox.ts",a,b)
module.exports={
 equal:draft("this.drafts.get(accountId) === held.draft","this.draft(accountId) === held.draft.words"),
 scope:prof("scope ?? api","api"),
 gen:prof("scope.generation === generation","true"),
 hold:m("src/SignedInApp.tsx".slice(4),"hold: () => cancelSendingAsked(scope)","hold: () => undefined"),
 replayThanks:m("SignedInApp.tsx","thanksShown.current && outbox.hasOpenForm()","false"),
 speech:m("ui/ReportPanel.tsx","useSpoken(text);","void text;"),
 failure:m("viewmodel/askedRequests.ts","if (keep) {","if (!keep) bySession.get(api)?.delete(id); if (keep) {"),
 direction:prof("(r.to === profile.accountId || r.from === profile.accountId)","r.to === profile.accountId"),
 date:m("viewmodel/deletionTexts.ts","${dateOf(eraseBy)}","tomorrow"),
 stranger:prof("losesChat && !reportOnly","!reportOnly"),
 during:m("ui/ReportPanel.tsx","(!alreadySent && !reportOnWay)","!alreadySent"),
 split:m("ui/kit.tsx","[null, null, null]","[null]"),
}
