// Run from projects/yaarian under flock. Load the entire backend program on
// every pass, but bound the checker cache by partitioning diagnostics by file.
const ts = require('../../projects/yaarian/node_modules/typescript');
const {spawnSync} = require('node:child_process');
const path = require('node:path');
const dir = path.resolve('services/backend');
const config = ts.readConfigFile(path.join(dir,'tsconfig.json'), ts.sys.readFile);
if(config.error) throw Error(config.error.messageText);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, dir, {noEmit:true});
if(parsed.errors.length) throw Error(parsed.errors[0].messageText);
const parts = 5;
if(process.argv.length===2){
  for(let i=0;i<parts;i++){
    const res = spawnSync(process.execPath,['--max-old-space-size=800',__filename,String(i)],{stdio:'inherit'});
    if(res.status!==0)process.exit(1);
  }
}else{
  const index = Number(process.argv[2]);
  const p = ts.createProgram(parsed.fileNames,parsed.options);
  const files = p.getSourceFiles().filter(f=>!f.isDeclarationFile);
  const subset = files.filter((_,i)=>i%parts===index);
  const errors = [...p.getConfigFileParsingDiagnostics(),...p.getOptionsDiagnostics(),...p.getGlobalDiagnostics(),...p.getSyntacticDiagnostics()];
  for(const f of subset) errors.push(...p.getSemanticDiagnostics(f));
  console.log('backend batch',index+1,'of',parts,'checked',subset.length,'of',files.length,'diagnostics',errors.length);
  for(const d of errors) console.log(d.file?.fileName,d.start,ts.flattenDiagnosticMessageText(d.messageText,' '));
  if(errors.length) process.exit(1);
}
