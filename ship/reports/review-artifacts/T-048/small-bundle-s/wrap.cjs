const fs = require('node:fs');
const path = require('node:path');
const app = path.resolve(__dirname,'../../projects/yaarian/apps/mobile');
const appRequire = require('node:module').createRequire(path.join(app,'package.json'));
const mode = process.env.S_MODE;
const fault = {
 reportOnly:{from:"if (this.closed) return 0;",to:'if (this.closed && request.kind==="report") return 0; if(this.closed) console.log("fault_ran block");'},
 blockOnly:{from:"if (this.closed) return 0;",to:'if (this.closed && request.kind==="block") return 0; if(this.closed) console.log("fault_ran report");'},
 noGuard:{from:"if (this.closed) return;\n    const since = this.attempt(request);",to:'if(this.closed) console.log("fault_ran attempt"); const since=this.attempt(request);'},
 noReset:{from:"this.closed = true;\n    this.reportOnWay = false;",to:'this.closed=true; console.log("fault_ran reset",this.reportOnWay);'},
 noGate:{from:"!this.closed && report &&",to:'(this.closed ? (console.log("fault_ran gate"), true) : true) && report &&'},
 loseOlder:{from:"if (block !== undefined) this.setSending(accountId, true);",to:'console.log("fault_ran older");this.people=[]; if (block !== undefined) this.setSending(accountId, true);'},
 twice:{from:'if (request.kind === "report") await this.api.report(request.report);',to:'if(request.kind==="report"){console.log("fault_ran twice");await this.api.report(request.report); await this.api.report(request.report);}'}
 ,guardClosed:{from:'if (onWay && this.reportOnWay) return false;',to:'if (onWay && this.closed) {console.log("fault_ran guardClosed"); return false;} if (onWay && this.reportOnWay) return false;'}
}[mode==='probe-reset'?'noReset':mode];
function replaceOne(src, original, next) {
  const pieces = src.split(original);
  if(pieces.length !== 2) throw Error('bad replacement count ' + (pieces.length-1));
  return pieces.join(next);
}
exports.createTransformer = ({inner,options})=>{
  const babel = appRequire(inner).createTransformer(options);
  return {...babel, process(src, file, context){
    const relative = path.relative(app,file);
    if(relative === '__tests__/f8bReportWords.test.ts' && ['probe-head','probe-base','twice','loseOlder','guardClosed','probe-reset'].includes(mode)) {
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

