const h=["src/staff/k3h-","src/staff/k3e-","src/staff/k3g-"]
const j=["src/staff/k3j-","src/staff/bio."]
const i=["src/staff/k3i-missing","src/staff/k3i-repro","src/staff/k3c2-"]
export default {
 phone2:["../auth/replace","if (await findByPhone(db, input.installHash)) throw new Restart();","",["src/staff/k3h-missing"],1],
 unbound:["decide","expectedAccountId !== undefined && id !== expectedAccountId","false",j],
 raw:["decisions","...nameOf(deciding, { unframed: fresh.bio })","fresh.bio",j],
 noIdle:["decisions",'deciding.onDecision?.("idle");\n  const { accountId, bio }','const { accountId, bio }',j],
 noRecheck:["decisions","if (fresh.bio !== bio.unframed)","if (false)",j],
 evenDeleted:["read","THEN a.bio ELSE '' END AS bio","THEN a.bio ELSE a.bio END AS bio",j],
 unmarked:["decisions","...nameOf(deciding, fresh.handle),\n    \"The bio","fresh.handle!.unframed,\n    \"The bio",j],
 wrongTotal:["read","FROM tot LEFT JOIN chosen c","FROM tot INNER JOIN chosen c",h],
 stalePair:["menu","live.answer === \"shown\" && live.view.length > 0","false",h],
 lostResult:["menu",'const shown = [state.sticky, notice]','const shown = [notice]',h],
 noClosed:["decisions","checked.fresh.closed !== rendered.closed","false",h,1],
 noLog:["read","if (log) await writeStaffLog","if (false) await writeStaffLog",i],
 wrongLink:["menu","session.act.invite(accountId, INVITE_DAYS)",'session.act.invite("nobody", INVITE_DAYS)',i],
 noStop:["menu","if (session.isInterrupted?.())","if (false)",i],
 falseOwner:["menu","person.deletedByPerson ?","false ?",i],
 wrongDate:["menu","day(person.lastSignIn)","day(person.closedAt)",i],
 promptWidth:["menu",'if (tooNarrow(terminal.width())) return "narrow";',"",i,1],
 barred:["menu",'person.newerStatus === "suspended"','false',i],
 noPlainTrack:["menu",'track(session, "done", () => session.act.invite("nobody", INVITE_DAYS))','session.act.invite("nobody", INVITE_DAYS)',i],
 phone:["../auth/replace","if (await findByPhone(db, input.installHash)) throw new Restart();","",["src/staff/k3h-missing"]]
}
