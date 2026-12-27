export default {
 old768a:["report","'lift', 'close_account', 'empty_bio'","'lift', 'empty_bio'"],
 old768b:["codes","      const code = await createInvitation(","      wrote = true;\n      const code = await createInvitation("],
 wrongPage:["menu","id, { confirmed: true, logOpen: false });\n        continue;","nextId, { confirmed: true, logOpen: false });\n        continue;"],
 lostRetry:["decisions","await stateLine(deciding, about)], kept","await stateLine(deciding, about)], kept.map(s=>s.replace(' Look again in a minute.', ''))"],
 openOnEnter:["menu","confirmed: true, logOpen: false","confirmed: true, logOpen: true"],
 ownTwice:["menu","kept: [state.sticky, ...notice.kept]","kept: [state.sticky, state.sticky, ...notice.kept]"],
 ownHint:["decisions","No code was made. Look the handle up again in Somebody lost their phone.","No code was made."],
 ownBan:["menu",'barred: "No code was made.",','barred: "That account is suspended or banned. No code was made.",'],
 ownNoReason:["decisions","...now.view.reason ?","...false ?"],
 ownStickyBio:["decisions","await stateLine(deciding, about)], lines","await stateLine(deciding, about)], [...lines,await stateLine(deciding,about)]"],
 ownStickyLost:["decisions","await stateLine(deciding, about)], kept","await stateLine(deciding, about)], [...kept, await stateLine(deciding,about)]"],
 ownEmpty:["decisions",'if (fresh.status === "closed" || fresh.deletedByPerson) return outcomeOf([ANSWERS.no_living_account], NOTHING);','if (fresh.status === "closed" || fresh.deletedByPerson) return outcomeOf([ANSWERS.no_living_account, "When it was read, the bio was empty."], NOTHING);'],
 ownDeleted:["decisions",'return `The person no longer has an account.${hint}`;','return "The person no longer has an account. Right after that, the bio had other text.";'],
 bioNow:["decisions","When it was read, the bio ${fresh.bio === \"\" ? \"was empty\" : \"had other text\"}","Now the bio ${fresh.bio === \"\" ? \"is empty\" : \"has other text\"}"]
}
