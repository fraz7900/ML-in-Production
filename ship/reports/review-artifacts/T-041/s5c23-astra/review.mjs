import path from 'node:path';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('./src/',import.meta.url));
const repo='/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/';
const src=path.resolve(repo,'../t-039-202-review-opus/projects/yaarian/services/backend/src')+'/';
const deps=repo+'projects/yaarian/node_modules/';
export default {
 resolve: {alias: {'livekit-server-sdk':deps+'livekit-server-sdk','@yaarian/shared':deps+'@yaarian/shared',zod:deps+'zod'}},
 server:{fs:{allow:[repo,path.resolve(src,'../../..')]}},
 plugins:[{name:'review-copy',enforce:'pre',resolveId(id,from){
   if(!from||!id.startsWith('.')||(!from.startsWith(here)&&!from.startsWith(src)))return;
   const to=path.resolve(path.dirname(from),id).replace(/\.js$/,'.ts');
   if(to===src+'rooms/media.ts')return here+'rooms/media.ts';
   if(to.startsWith(here)&&to!==here+'rooms/media.ts'&&to!==here+'rooms/previous.ts')return src+to.slice(here.length);
 }}]
}
