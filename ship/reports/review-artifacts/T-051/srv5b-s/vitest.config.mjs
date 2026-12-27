import {execFileSync} from 'node:child_process';
const mode = process.env.PROBE;
export default {
  test: {testTimeout:15000,hookTimeout:15000},
  plugins:[{name:'astra', enforce:'pre', transform(src,id) {
    const edit = (a,b) => {
      if (src.split(a).length !== 2) throw Error('anchor '+a);
      src = src.replace(a,()=>b);
    };
    if (id.endsWith('/src/j5a-together.test.ts')) {
      edit('onTestFinished(() => suite.close());','onTestFinished(async () => {await suite.close(); console.log("DB DONE")});');
      edit('onTestFinished(() => proxy.close());','onTestFinished(async () => {await proxy.close(); console.log("PROXY DONE")});');
      const action = {reject:'return Promise.reject(new Error("unexpected second close"));',
        stall:'return new Promise(()=>{});',string:'return Promise.reject("unexpected second close");',
        control:'return original(...args);'}[mode];
      edit('const app = buildApp(options);','const app = buildApp(options); const original = app.close.bind(app); let n=0; app.close=(...args)=>{ if(++n!==2)return original(...args);console.log("SECOND '+mode+'",byDesign);'+action+'};');
      return src;
    }
    if (id.endsWith('/src/staff/clean-text.test.ts')) {
      if(mode.startsWith('old')) {
        src=execFileSync('git',['show','69288bf9:projects/yaarian/services/backend/src/staff/clean-text.test.ts'],{encoding:'utf8'});
        edit('expect(performance.now() - started)', 'const elapsed=performance.now()-started;console.log("WALL",elapsed);expect(elapsed)');
      } else {
        edit('expect((10 * cpu(long, 1)) / tenShort)', 'const big=cpu(long,1);const ratio=(10*big)/tenShort;console.log("RATIO",ratio,big,tenShort);expect(ratio)');
      }
      return src;
    }
    if (id.endsWith('/src/staff/clean-text.ts')) {
      if(mode.endsWith('window')) edit('line.slice(from, from + WINDOW)','line.slice(from)');
      if(mode.endsWith('shown')) {
        edit('line.replace(SHOWN, numbered)', 'expand(line)');
        src += '\nfunction expand(s:string){const one=new RegExp(SHOWN.source,"u");let hit;while((hit=one.exec(s)))s=s.slice(0,hit.index)+numbered(hit[0])+s.slice(hit.index+hit[0].length);return s;}\n';
      }
      return 'console.log("LOADED '+mode+'");\n'+src;
    }
  }}],
};
