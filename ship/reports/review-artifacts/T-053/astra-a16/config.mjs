import {readFileSync} from 'node:fs'
export default {
 test:{testTimeout:30000,hookTimeout:60000},
 plugins:[{name:'a16',enforce:'pre',transform(src,id){
 if(!id.endsWith('/src/staff/k3c1b.test.ts'))return
 const end=src.lastIndexOf('});')
 if(end<0)throw Error('missing suite')
 return src.slice(0,end)+readFileSync(new URL('extra.ts',import.meta.url),'utf8')+src.slice(end)
 }}]
}
