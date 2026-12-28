const faults={
  "a2": [
    "AND a.erased_at IS NULL AND ${dueForProfileEraseSql(\"a\")}",
    "AND a.erased_at IS NULL AND ${deletedAtSql(\"a\")} <= statement_timestamp() - interval '720 hours'"
  ],
  "a3": [
    "due: duePairSql(\"f\", consentEraseWorkSql(\"f\"))",
    "due: `${endedForGoodAtSql(\"f\")} IS NOT NULL AND ${consentEraseWorkSql(\"f\")}`"
  ],
  "a4": [
    "due: dueForRequestEraseSql(\"r\"), at: \"r.expires_at\"",
    "due: \"false\", at: \"NULL::timestamptz\""
  ],
  "a5": [
    "due: dueProfileSql(\"a\"), at",
    "due: dueForProfileEraseSql(\"a\"), at"
  ],
  "a7": [
    "AND ${bareNowSql(\"f\")}",
    "AND NOT ${bareNowSql(\"f\")}"
  ],
  "zero": [
    "due: dueProfileSql(\"a\")",
    "due: \"false\""
  ],
  "none": [
    "return known.length ?",
    "return false ?"
  ],
  "time": [
    "< statement_timestamp() - interval '${hours} hours'",
    "< clock_timestamp() - interval '${hours} hours'",
    "ended"
  ],
  "held": [
    "NOT (${over}) OR NOT",
    "NOT",
    "call-step"
  ],
  "brackets": [
    "`(NOT (${over}) OR NOT (${roomWork.join(\" OR \")}))`",
    "`NOT (${over}) OR NOT (${roomWork.join(\" OR \")})`",
    "call-step"
  ],
  "sibling": [
    "AND ${callNotExcusedSql})",
    "AND ${callNotExcusedSql} AND NOT EXISTS (SELECT 1 FROM calls z WHERE z.friendship_id = c.friendship_id AND z.state IN ('ended','expired','declined','cancelled') AND EXISTS (SELECT 1 FROM room_cleanup h WHERE h.call_id=z.id)))",
    "call-step"
  ],
  "youngest": [
    "- min(${at})",
    "- max(${at})"
  ],
  "mode": [
    "erasing === \"all\"",
    "erasing !== \"off\""
  ],
  "cutoff": [
    "interval '1 hour'",
    "interval '30 minutes'",
    "call-step"
  ],
  "decline": [
    "'declined', 'cancelled'",
    "'cancelled'",
    "call-step"
  ],
  "missing": [
    "!row.line ||",
    "false ||"
  ],
  "jit": [
    "SET LOCAL jit = off",
    "SET LOCAL jit = on"
  ],
  "listener": [
    "[\"--import\", \"tsx\", fileURLToPath",
    "[\"--import\", \"tsx\", \"--import\", \"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/t052-s6b2a1r2-a/listener.mjs\", fileURLToPath",
    "report.test"
  ]
};
const name = process.env.FAULT;
const [from,to,target='report']=faults[name];
export default {plugins:[{name:'fault',enforce:'pre',transform(code,id){
 if(!id.endsWith('/safety/erase/'+target+'.ts')) return;
 if(code.split(from).length!==2) throw Error('bad match '+name);
 return 'console.log("LOADED '+name+'");\n'+code.replace(from,()=>to);
}}],test:{testTimeout:60000,hookTimeout:60000}}
