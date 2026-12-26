// Run from worktree root after build:shared. No database.
import {Bio} from "../../../../projects/yaarian/packages/shared/dist/index.js";
import {decideOnReport} from "../../../../projects/yaarian/services/backend/src/staff/decisions.ts";
import {strict as assert} from "node:assert";
import {writeFileSync} from "node:fs";
const value=Bio.parse("abcdefghijklmnopDone.");
const terminalLines=[];
const terminal={width:()=>18, print:lines=>terminalLines.push(...lines),ask:async()=> "no"};
await decideOnReport({terminal},{reported:{accountId:"demo",bio:{unframed:value},handle:{unframed:"example"}}},"empty");
const row=terminalLines.find(line=>line.endsWith(value));
const wrapped=row?[row.slice(0,18),row.slice(18)]:[];
writeFileSync("data/k3r2s/width.log",JSON.stringify({terminalLines,wrapped}));
assert(!wrapped.includes("Done."),"Bio printed on an unmarked line in an 18-column terminal");
