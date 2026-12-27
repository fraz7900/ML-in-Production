const faults = require("./faults.js");
const file = "viewmodel/safetyOutbox.ts";
const from = 'if (unseen && request.kind === "report" && this.claimThanks()) this.queueThanks();';
faults.dropBare = {file, from, to: from.replace("this.claimThanks()", "(entries.length > 0 || request.report.text !== undefined) && this.claimThanks()")};
faults.claimTooLate = {file, from, to: from.replace("this.claimThanks()", "(this.claimThanks() || this.hasOpenForm())")};
faults.forgetOuter = {file, from: "this.thanksClaimed = previousThanksClaimed;", to: "this.thanksClaimed = false;"};
const fs=require("node:fs"), path=require("node:path");
function base(file, name){
  return {file,from:fs.readFileSync(path.resolve(__dirname,"../../projects/yaarian/apps/mobile/src",file),"utf8"),
    to:fs.readFileSync(path.join(__dirname,"before-"+name+".txt"),"utf8")};
}
if(process.env.FAULT==="d8"||process.env.FAULT==="old637"){
  faults.d8=[base(file,"box"),base("SignedInApp.tsx","app")];
  faults.old637=[...faults.d8,base("ui/ReportPanel.tsx","panel")];
}
module.exports = require("./jest.config.js");
