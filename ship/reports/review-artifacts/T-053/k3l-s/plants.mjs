import {FAULTS} from './old.mjs'
import s from './faults.mjs'
const cases={}
for(const name of ["wrongTotal","noClosed","barred","noRecheck","unmarked","falseOwner"])cases[name]=s[name]
for(const name of "closing-untracked interrupted-state-unsaid barred-between-unsaid sticky-not-in-list sticky-stays-in-list sticky-not-in-bars sticky-stays-in-bars narrow-bars-lift own-line-lift throw-is-not-tracked running-untracked preserve-without-flags idle-not-set-close idle-not-set-preserve idle-not-set-bar idle-not-set-lift empty-offers-deleted empty-any-shown-text state-reason-unsaid state-end-unsaid preserve-closed-not-compared preserved-closed-not-compared newer-status-any found-oldest in-force-total-of-rows live-pair-closed-too live-pair-of-one-account closed-handle-raw closed-no-age fg-draws-narrow fg-shows-cleared-lines".split(" ")){
 const [f,a,b]=FAULTS[name].edits[0]; cases[name]=[f.slice(6,-3),a,b]
}
Object.assign(cases,{
 noPlainTrack:["menu",'track(session, "done", () => session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) }))','session.act.invite("nobody", INVITE_DAYS, { stillHere: stillHere(session) })'],
 noLinkedTrack:["menu",'track(session, "done", () => session.act.invite(accountId, INVITE_DAYS, {\n    shownAccountId: accountId, stillHere: stillHere(session),\n  }))','session.act.invite(accountId, INVITE_DAYS, {shownAccountId:accountId,stillHere:stillHere(session)})'],
 idlePlain:["menu",'session.onDecision?.("idle");',''],
 idleLost:["menu",'session.onDecision?.("idle");','',[],1],
 alwaysPerson:["menu",'person.closedByStaff ?','false ?'],
 neverSaid:["menu",'person.closedByStaff ? " (by us)" : person.deletedByPerson ? " (by the person)" : ""','""'],
 refusedUnsaid:["menu", 'session.onDecision?.(result.answer === "left" ?', 'void (result.answer === "left" ?'],
 stickyLift:["menu",'if (!remember(state, notice.join(" "))) notice = [];',''],
 stickyDone:["menu",'state.lastState === "not_known"','false'],
 stickyReport:["menu",'terminal.print(lines);\n    state.sticky = "";','terminal.print(lines);']
})
export const own={
 plainOnlySticky:["menu",'return remember(state, unseen === "code_unseen"','if (unseen === "code_unseen") return "A code was made."; return remember(state, unseen === "code_unseen"'],
 forgetAfterTwo:["menu",'if (choice === "2") notice = await bars(state);','if (choice === "2") {notice = await bars(state);state.sticky=""}'],
 loseLookup:["menu",'if (found.answer !== "shown") return WORDS[found.answer];','if (found.answer !== "shown") {state.sticky="";return WORDS[found.answer]}'],
 fakeStored:["menu",'It is not known whether a code was made; nobody can see it.', 'A code was made.',[],1],
 staleOnDifferentDay:["codes",'target !== shownAccountId','target !== shownAccountId && false'],
 linkPlain:["codes",'days * DAY_SECONDS, target','days * DAY_SECONDS, undefined'],
 colleagueInsteadOfSelf:["menu",'person.deletedByPerson ? "The person has deleted this account."','person.deletedByPerson ? "A colleague has closed this account meanwhile."'],
 closedHidesEvidence:["report",'keptBio: wrap(found.keptBio)','keptBio: person.closedByStaff ? null : wrap(found.keptBio)'],
 noNow:["decisions",'return [heading, await stateLine(deciding, about, { retryHint: true })];','return [heading, ...("bioOf" in about ? [] : [await stateLine(deciding, about, { retryHint: true })])];'],
 denyLive:["decisions",'return `Now the bio ${state}.${hint}`;','return `Now the bio ${state}.${hint}`+(retryHint ? " Nothing was done." : "");'],
 wrongEqual:["decisions",'fresh.view.bio === about.seenBio','false'],
 exposeTarget:["codes",'staff, action: "invite"','staff, action: "invite",accountId: target'],
 leakAfterReply:["menu",'return remember(state, unseen === "code_unseen"', 'terminal.print([formatCode(code)]); return remember(state, unseen === "code_unseen"'],
 wrongExpiry:["menu",'valid ${INVITE_DAYS} days','valid 30 days'],
 mistakenClosure:["screens",'reported.closedByStaff ?','false ?'],
}
export default {...cases,...own,ownerOnAccount:[...s.falseOwner,1], 'main-invitation-not-given':[], 'main-line-when-left-only':[], 'main-code-unknown-unknown':[]}
