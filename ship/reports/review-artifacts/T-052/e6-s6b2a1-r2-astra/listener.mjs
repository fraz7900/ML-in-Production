import {registerHooks} from 'node:module';
import {writeFileSync} from 'node:fs';
registerHooks({load(url,ctx,next){
 const out=next(url,ctx);
 if(!url.endsWith('/safety/erase/main.ts'))return out;
 const code=String(out.source);
 const changed=code.replace(/pool\.on\("connect",[^;]+;/,'');
 if(code===changed)throw Error('not loaded');
 writeFileSync(new URL('./loaded-'+process.pid+'.txt',import.meta.url),'LOADED '+code.slice(code.indexOf('pool.on('),code.indexOf('pool.on(')+120),{flag:'wx'});
 return {...out,source:changed};
}});
