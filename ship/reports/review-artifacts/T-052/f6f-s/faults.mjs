import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
export default function({scratch,cwd,dist,erase,note,test,mode}){
  const marks=scratch+'/marks.log';
  if(mode==='faults') fs.writeFileSync(marks,'');
  const load=path=>fs.readFileSync(path,'utf8');
  const cli=['src/safety/erase/f6b.test.ts','src/safety/erase/f6d.test.ts','src/safety/erase/closings.test.ts','-t','refuses extra args|751: CLI|as a real process'];
  function changed(path,from,to,run){
    const src=load(path);
    assert.equal(src.split(from).length,2);
    fs.writeFileSync(path,src.replace(from,()=>to));
    try{run()}finally{fs.writeFileSync(path,src)}
  }
  function old(label){
    const paths=cli.slice(0,3);
    const originals=paths.map(p=>load(cwd+'/'+p));
    try{
      for(const p of paths)fs.writeFileSync(cwd+'/'+p,execFileSync('git',['show','10feaa11241e65f13742db62d14a9427874803a7:projects/yaarian/services/backend/'+p]));
      assert.equal(test(label,...cli),1);
    }finally{paths.forEach((p,i)=>fs.writeFileSync(cwd+'/'+p,originals[i]))}
  }
  function mark(s){return 'import {appendFileSync as traceS} from "node:fs";\ntraceS('+JSON.stringify(marks)+', '+s+'+"\\n");\n'}
  if(mode==='compiled'){
    const js=dist+'/safety/erase/main.js', before=load(js);
    const at='if (isMainModule()) {';
    try {
      changed(erase+'/main.ts',at,mark('"loaded "+import.meta.url.split("/backend/").pop()')+at+'\n  if(import.meta.url.endsWith(".js") && process.argv[2]==="dry-run"){traceS('+JSON.stringify(marks)+',"bad built dry-run\\n"); process.exit(42);}',()=>{
        assert.equal(test('new compiled coverage','src/build.test.ts','-t','built erase command'),0);
        assert(load(marks).includes('loaded dist/safety/erase/main.js'));
        assert.equal(test('new source coverage',...cli),0);
        assert(!load(marks).includes('bad built dry-run'));
        old('prior with faulty build');
        assert(load(marks).includes('bad built dry-run'));
      });
    } finally {fs.writeFileSync(js,before)}
    return;
  }
  assert(!fs.existsSync(dist));
  old('prior without build');
  const real='return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));';
  changed(erase+'/main.ts',real,'traceS('+JSON.stringify(marks)+',"literal argv link="+String(process.argv[1]!==realpathSync(process.argv[1]))+"\\n"); return process.argv[1] === fileURLToPath(import.meta.url);',()=>{
    changed(erase+'/main.ts','function isMainModule()',mark('"literal"')+'function isMainModule()',()=>{
      assert.equal(test('literal','src/safety/erase/f6b.test.ts','-t','refuses extra args'),1);
      assert(load(marks).includes('literal argv link=true'));
    });
  });
  const failure='    } catch {\n      emit("erase_failed");\n      return;\n    }\n    if (stopped';
  changed(erase+'/loop.ts',failure,'    } catch {\n      traceS('+JSON.stringify(marks)+',"silent list catch\\n");\n      return;\n    }\n    if (stopped',()=>{
    changed(erase+'/loop.ts','const CANDIDATE_LIMIT',mark('"silent"')+'const CANDIDATE_LIMIT',()=>{
      assert.equal(test('listFailureSilent','src/safety/erase/f6f.test.ts'),1);
      assert(load(marks).includes('silent list catch'));
    });
  });
  const wrap='const [sql] = args;';
  changed(erase+'/f6f.test.ts',wrap,wrap+'\n      if(typeof sql==="string") (await import("node:fs")).appendFileSync('+JSON.stringify(marks)+',sql.replace(/\\s+/g," ")+"\\n");',()=>{
    assert.equal(test('trace','src/safety/erase/f6f.test.ts'),0);
  });
  assert(!fs.existsSync(dist));note('backend/dist still absent');
}
