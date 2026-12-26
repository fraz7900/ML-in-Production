import assert from 'node:assert/strict';
import width from '../../projects/yaarian/node_modules/eastasianwidth/eastasianwidth.js';
import {framed,MARK} from '../../projects/yaarian/services/backend/src/staff/clean-text.ts';
for(const [a,b] of [['\u202e','<U+202E>'],['a\n\n\n\nb','a\n(3 empty lines)\nb'],['x\u0301\u0301\u0301\u0301\u0301\u0301\u0301\u0301\u0301','x'+'\u0301'.repeat(8)+'<+1 marks>']]) {
  assert.deepEqual(framed(a,80),framed(b,80));
  console.log('same visible representation',framed(a,80));
}
const wide=framed('\u00b7'.repeat(38)+'a'+'reading',80);
console.log('ambiguous as wide model',width.length(MARK),wide.length,width.length(wide[0]),width.length(wide[0].slice(0,-7)));
const word='x'.repeat(100000);
const lines=framed(word,24);
assert.equal(lines.map(line=>line.slice(2)).join(''),word);
console.log('long word line count',lines.length);
const rtl=framed('\u0627\u0631\u062f\u0648 English',80);
console.log('first codepoints before layout',[...rtl[0]].slice(0,3).map(x=>x.codePointAt(0)));
