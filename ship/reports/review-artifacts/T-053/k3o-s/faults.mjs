const gone="That account was closed or deleted."
const failed="What was true then could not be read."
export default {
 oldLine:["menu",'if (found.answer !== "shown") return wordOutcome(found.answer);','if (found.answer !== "shown") return wordOutcome(found.answer);\n  if (state.sticky) terminal.print([state.sticky]);'],
 oldReport:["decisions",failed,"What is true now cannot be read.",null,2],
 oldAccount:["decisions",gone,"The person no longer has an account."],
 oldBio:["decisions",gone,"The person no longer has an account.",null,1],
 retainGone:["decisions","no_living_account: NOTHING,", 'no_living_account: [ANSWERS.no_living_account],'],
 swallowFailed:["decisions",failed+" Look again before doing anything.","",null,2],
 eraseUnknown:["menu",'const shown = [state.sticky, ...notice.shown]', 'const shown = [state.sticky.includes("whether a code") ? "" : state.sticky, ...notice.shown]'],
}
