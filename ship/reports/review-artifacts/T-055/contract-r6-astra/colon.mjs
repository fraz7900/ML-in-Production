import {bioProblem as old} from './old.mjs'
import {bioProblem as head} from '../../projects/yaarian/packages/shared/dist/index.js'
import assert from 'node:assert/strict'
let total=0,before=0,after=0
const words=['','ip:','ip:my:','abcde:','port:','::',':',':::','tea:','music:','at:','name::','IP:address:']
for(const text of ['10:30','1:2:3','10:30:00','13:00','1:2','123:456','1:aa','2:3:4:5:6:7:8:9','2001:db8::1','2001:db8::','a1:b:c:d:e:f:2:3','2001:db8:a:b:c:d:1:2','2001:DB8:aaaa:aaaa:aaaa:aaaa:aaaa:aaaa']){
 let diff=[]
 for(const a of words)for(const b of words){
 const s=a+text+b.replace(/^([^:]+):$/u,':$1').replace(/^([^:]+):([^:]+):$/u,':$1:$2')
 const x=old(s),y=head(s)
 total++;before+=x==='contact';after+=y==='contact'
 if(x!==y){assert.equal(y,'contact',s);diff.push(s)}
 }
 console.log(text,diff.length,diff.slice(0,4))
}
console.log({total,before,after})
