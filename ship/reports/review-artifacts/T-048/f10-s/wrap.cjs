const fs = require('node:fs');
const path = require('node:path');
const app = path.resolve(__dirname,'../../projects/yaarian/apps/mobile');
const appRequire = require('node:module').createRequire(path.join(app,'package.json'));
const mode = process.env.S_MODE;
const fault = require('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-048/f8b-o/faults.js')[mode];
function replaceOne(src, original, next) {
  const pieces = src.split(original);
  if(pieces.length !== 2) throw Error('bad replacement count ' + (pieces.length-1));
  return pieces.join(next);
}
exports.createTransformer = ({inner,options})=>{
  const babel = appRequire(inner).createTransformer(options);
  return {...babel, process(src, file, context){
    const relative = path.relative(app,file);
    if(relative === '__tests__/f8bReportWords.test.ts' && mode.startsWith('probe')) {
      const helper = src.slice(src.indexOf('function world()'),src.indexOf('function sent('))
        .replace('function world()', 'function scoped()')
        .replace('const api = new ApiClient','const rootApi = new ApiClient')
        .replace('const box = new SafetyOutbox(api, new EventBus());',
          'const scope = openScope({rootApi,session:{sessionToken:"token"} as never,onRejected:jest.fn()}); const api = scope.api; const box = safetyOutboxFor(scope)!;')
        .replace('return { box, form,', 'return { scope, box, form,');
      src += '\n' + helper + '\n' + fs.readFileSync(path.join(__dirname,'extra.ts'),'utf8');
    }
    if(relative === 'src/' + (fault?.file || 'viewmodel/safetyOutbox.ts')) {
      if(mode.endsWith('base')) src = fs.readFileSync(path.join(__dirname,'base.ts'),'utf8');
      if(fault) src = replaceOne(src, fault.from, fault.to);
      if(mode === 'newMap' || mode === 'newSet'){
        const guard = '    this.settled(since);\n    if (this.closed) return;';
        const assignment = mode === 'newMap' ? 'new Map([[key,request]])' : 'new Set([key])';
        src = replaceOne(src,guard,'    this.settled(since);\n    if (this.closed) { if(request.kind==="report") { this.extra = '+assignment+'; console.log("retention executed '+mode+'"); } return; }');
      }
      src += '\nconsole.log("loaded '+mode+' '+relative+'");\n';
    }
    return babel.process(src,file,context);
  }};
};
