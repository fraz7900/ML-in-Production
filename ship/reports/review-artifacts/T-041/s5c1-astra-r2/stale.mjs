export default {plugins:[{name:'stale',enforce:'pre',transform(code,id){
 if(!id.endsWith('/calls/must-end.ts')) return;
 const mutant=code.replace('id: string): Promise<void> => change','id: string, oldBy: string|null): Promise<void> => change')
  .replace('by: found.by','by: oldBy').replace('for (const { id }','for (const { id, by }').replace('await endOne(services, id);','await endOne(services, id, by);');
 if(!mutant.includes("by: oldBy")||!mutant.includes("services, id, by")) throw new Error("mutation failed");
 console.log("Using the person from the first query");
 return mutant;
}}]}
