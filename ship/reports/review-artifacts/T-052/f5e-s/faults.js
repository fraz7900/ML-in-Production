const box=(from,to)=>({file:"viewmodel/safetyOutbox.ts",from,to});
const app=(from,to)=>({file:"SignedInApp.tsx",from,to});
module.exports={
 noPublish:box("++this.thanksSeq, said: false };\n    this.publish(this.people);","++this.thanksSeq, said: false };"),
 noMark:app("outbox.markThanksSaid(id);","void id;"),
 replay:app("!waitingThanks.said ||","true ||"),
 form:app("waitingThanks === null || hasOpenForm","waitingThanks === null"),
 noClear:box("this.thanksSeq = 0;\n    this.waitingThanks = null;","this.thanksSeq = 0;"),
 reuse:box("id: ++this.thanksSeq","id: 1"),
 noProfile:app("profile.data === null || visibleThanks === null","visibleThanks === null"),
 noDismiss:app("if (outbox.hasOpenForm()) outbox.clearThanksIfSaid();","void 0;"),
 noTab:app("outbox?.clearThanksIfSaid();","void 0;")
};