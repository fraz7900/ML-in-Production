export default {plugins:[{name:'one-page',enforce:'pre',transform(code,id){
 if(!id.endsWith('/calls/must-end.ts')) return;
 const mutant=code.replace('while (listed === BATCH && !stop.aborted)', 'if (!stop.aborted)');
 if (mutant===code) throw Error("no match");
 console.log("Limiting a pass to one page");
 return mutant;
}}]}
