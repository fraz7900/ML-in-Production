const one=(file,from,to,...tests)=>({tests:tests.map(t=>"src/staff/"+t+".test.ts"),edits:[["staff/"+file+".ts",from,to]]});
export const FAULTS={
 reverse:one("menu","(idx + 1) %","(idx + pair.length - 1) %","k3e-repro"),
 allow:one("menu","const narrow = terminal.width() < MIN_WIDTH","const narrow = false","k3e-repro"),
 loseID:one("decide","if (row.barLogN !== expected.barLogN)","if (false)","k3f-repro","k3g-closings"),
 loseEnd:one("decide","(row.until?.getTime() ?? null) === (expected.until?.getTime() ?? null)","true","k3f-repro","k3g-closings","decisions","k3d1-repro","decide"),
 loseClose:one("decisions","outcome, note, checked.fresh)","outcome, note)","k3g-closings"),
 loseSuspend:one("decisions","deciding.act[word](accountId, reason, expectedOf(fresh))","deciding.act[word](accountId, reason)","k3g-closings"),
 reads:one("decisions","...PERSON_READS[word][reason] ?","...false ?","k3g-closings","k3d2-points","decisions","k3f-repro"),
 counts:one("screens","as false: ${others.falseReports}","as false: ${others.noBreach}","k3g-closings","k3d2-points","truth"),
 bioRaw:one("decisions","...nameOf(deciding, bio)","bio.unframed","bio"),
 bioErased:one("decide","AND NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) RETURNING id","RETURNING id","bio"),
 bioLost:one("screens","...theirs(keptBio)","keptBio.unframed","bio"),
};
