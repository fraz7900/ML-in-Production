import cfg from './review.mjs';
export default {...cfg,plugins:[...cfg.plugins,{name:'fault',enforce:'pre',transform(code,id){
 if(!id.endsWith('/t041-s5c23-astra/src/rooms/media.ts'))return;
 if(this.meta && process.argv.includes('early')) {
 const line='if (!mayAsk()) throw new HeldTooLong();';
 return code.replace(line,'').replace('const headers =',line+' const headers =');
 }
 return code.replace('4_000 - 500','4_000');
}}]}
