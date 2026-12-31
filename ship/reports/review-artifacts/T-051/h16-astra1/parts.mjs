// Same backend compiler options, separate batches of test roots to fit the memory budget.
import ts from 'typescript';
import path from 'node:path';
const config=ts.getParsedCommandLineOfConfigFile(path.resolve('tsconfig.json'),{noEmit:true},{
  ...ts.sys,onUnRecoverableConfigFileDiagnostic(d){throw Error(String(d.messageText));}
});
if(config.errors.length) throw Error("config errors");
const base=config.fileNames.filter(file=>!file.endsWith('.test.ts'));
const tests=config.fileNames.filter(file=>file.endsWith('.test.ts'));
function check(files) {
  const program=ts.createProgram([...base,...files],config.options);
  const errors=ts.getPreEmitDiagnostics(program);
  for (const error of errors.slice(0,10)) console.log(error.file?.fileName,error.code,ts.flattenDiagnosticMessageText(error.messageText,' '));
  console.log(base.length,'shared roots and',files.length,'tests, diagnostics',errors.length);
  if(errors.length) process.exitCode=1;
}
for (let i=0;i<tests.length;i+=75) {
  check(tests.slice(i,i+75));
  global.gc();
}
