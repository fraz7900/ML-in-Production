export default {plugins:[{name:'reverse',enforce:'pre',transform(code,id){
 if(!id.endsWith('/calls-end-races.test.ts')) return;
 const mutant=code.replace('place === "before" ? [act, loop]', 'place === "after" ? [act, loop]');
 if (mutant===code) throw Error("no match");
 console.log("Reversing the forced orders");
 return mutant;
}}]}
