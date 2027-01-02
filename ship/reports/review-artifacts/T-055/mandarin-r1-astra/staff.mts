// From projects/yaarian run flock -w 7000 /tmp/yaarian-tests-b.lock node --import tsx ../../data/language-mandarin-review/staff.mts
import { reportScreen } from "../../projects/yaarian/services/backend/src/staff/screens.ts";
const view = {
  reportId: "rpt_h", category: "harassment", context: "profile", at: new Date("2026-12-20T10:00:00Z"),
  preserved: false, openedBefore: false, result: null, youKnowThem: false, keptBio: null,
  words: { unframed: "words" }, message: null, call: null, friendship: null, reporterBlocked: false,
  reported: { accountId: "acct_b", handle: { unframed: "target_h" }, interests: [{ unframed: "music" }],
    languages: [{ unframed: "en" }, { unframed: "zh" }], bio: null, createdAt: new Date("2026-12-01T00:00:00Z"),
    profileErased: false, status: "active", until: null, reason: null, newerAccount: false, deletedByPerson: false },
  others: { reports: 3, otherPeople: 2, byThisReporter: 1, noBreach: 1, falseReports: 2, categories: [] },
  decisions: [], reporter: { handle: { unframed: "rep_h" }, reports: 3, people: 2, noBreach: 1, falseReports: 2 },
  samePair: ["rpt_h"]
};
const lines = reportScreen(view, 80);
const index = lines.findIndex(line => line.includes("Interests and languages"));
console.log(lines.slice(index,index+6).join("\n"));
