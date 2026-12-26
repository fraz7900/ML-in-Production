const box="viewmodel/safetyOutbox.ts",panel="ui/ReportPanel.tsx";
const F=(file,from,to)=>({file,from,to});
const arg='accepted || request.kind === "block"';
const replaceArg=s=>F(box,'this.sent(request, '+arg+');','this.sent(request, '+s+');');
module.exports={
 old:replaceArg("true"),
 loseBlock:replaceArg("accepted"),
 loseSecond:replaceArg('request.kind === "block"'),
 repeatWords:replaceArg(arg+' || request.report.text !== undefined'),
 repeatEmpty:replaceArg(arg+' || request.report.text === undefined'),
 closeAlways:F(panel,"    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);","    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);\n    setOpen(false);"),
 loseSnapshot:F(panel,"    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);","    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);\n    setSentSnapshot(null);"),
  snapshotSkip: F(panel, "    put(request.kind, NO_LINE);\n    closeAfterLateThanks(request);", "    put(request.kind, NO_LINE);\n    setOpen(false);"),
  m11_onlyUnseen: F(box, "if (request.kind === \"report\" && request.report.messageId !== undefined) this.reportedMessageIds.add", "if (!unseen && request.kind === \"report\" && request.report.messageId !== undefined) this.reportedMessageIds.add"),
};
