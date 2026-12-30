import {findMarks} from "../../projects/yaarian/scripts/server-logs-search.ts";
import assert from "node:assert/strict";
const ranges=["192.0.2","198.51.100","203.0.113"];
let count=0;
for(let n=100;n<=254;n++){
  const marks=ranges.map(kind=>({kind,value:kind+"."+n}));
  for(const {kind,value} of marks) {
    const b=Buffer.from(value);
    for(const text of [value,b.toString("base64"),JSON.stringify(b),[...b].join(", "),b.toString("hex").match(/../g).join(" ")]) {
      assert.deepEqual(findMarks(marks,[{container:"backend",text}]).map(x=>x.kind),[kind]);
      count++;
    }
  }
}
console.log(count,"forms with one kind each");
for(const kind of ranges) {
  const marks=[{kind,value:kind+".102"}];
  const text=Buffer.from(kind+".103").toString("base64");
  console.log(kind,"unmarked sibling matches",findMarks(marks,[{container:"backend",text}]).length);
}
