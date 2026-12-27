const fs = require("fs");
const rev = "964d5afd8f69f2d0c2f48efc17614e93af018846";
module.exports.createTransformer = ({rule:[name,options]}) => {
  const babel = require(name).createTransformer(options);
  return {process(code, file, opts) {
    const mode = process.env.REVIEW;
    if (mode === 'base' && /src\/(ui\/ReportPanel.tsx|viewmodel\/safetyOutbox.ts)$/.test(file)) {
      const path = file.slice(file.indexOf("projects/yaarian/apps/mobile/"));
      code = fs.readFileSync(__dirname+(path.endsWith('tsx')?'/base-panel.tsx':'/base-outbox.ts'),'utf8');
      code += '\nconsole.info("BASE '+rev+' '+path+'");';
    }
    if (file.endsWith('/safetyOutbox.ts') && (mode === 'block' || mode === 'claim')) {
      const [old, bad] = mode === 'block'
        ? ['if (unseen && request.kind === "report" && this.claimThanks())', 'if (unseen && (request.kind === "report" || this.waitingThanks !== null) && this.claimThanks())']
        : ['this.thanksClaimed = previousThanksClaimed;', 'this.thanksClaimed = previousThanksClaimed && this.thanksClaimed;'];
      if (code.split(old).length !== 2) throw Error("missing fault site");
      code = code.replace(old, 'console.info("FAULT '+mode+' reached"); '+bad);
    }
    if (file.endsWith('/f5hApp.test.ts') && process.env.EXTRA === 'app') {
      code = fs.readFileSync(__dirname+'/F-T-048-830.test.ts','utf8');
    }
    if (file.endsWith('/f5hApp.test.ts') && process.env.EXTRA === 'inherit') {
      code = fs.readFileSync(__dirname+'/F-T-048-831.test.ts','utf8');
    }
    if (file.endsWith('/f8ReportWords.test.ts') && process.env.EXTRA === 'panel') {
      code = code.split('test("761:')[0] + fs.readFileSync(__dirname+'/panel.ts','utf8');
    }
    return babel.process(code,file,opts);
  }};
};
