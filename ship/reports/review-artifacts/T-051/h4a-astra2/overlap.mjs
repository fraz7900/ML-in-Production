// Run from root under the assigned lock. Only public documentation addresses.
import {findMarks} from "../../projects/yaarian/scripts/server-logs-search.ts";
import assert from 'node:assert/strict';
const marks=[{kind:"x-forwarded-for",value:"203.0.113.1"},{kind:"forwarded", value:"203.0.113.12"}];
const actual=marks[1].value;
for (const [form,text] of Object.entries({
  raw: actual,base64:Buffer.from(actual).toString("base64"),bytes:JSON.stringify(Buffer.from(actual))
})) {
  console.log(form,findMarks(marks,[{container:"backend",text}]).map(m=>m.kind));
}
const siblings = [{kind:"x-forwarded-for",value:"203.0.113.2"}];
const text=Buffer.from("203.0.113.3").toString("base64");
const hits=findMarks(siblings,[{container:"backend",text}]);
console.log("other last digit",hits);
assert.deepEqual(hits,[]);
