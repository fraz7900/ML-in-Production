import probes from "./probe.config.mjs"
const fault=process.env.FAULT
const fallback='return await anyErased(db, [...mine, ...them]) ? "cannot_tell" : null;'
const faults={
 reporter:['report','...await lineOf(db, seen.reporter), ...await lineOf(db, seen.target)','...await lineOf(db, seen.target)'],
 mine:['report',fallback,'return await anyErased(db, mine) ? "cannot_tell" : null;'],
 date:['report',fallback,`return await one(db,"SELECT 1 FROM accounts a, accounts b WHERE a.id=ANY($1) AND b.id=ANY($2) AND (a.profile_erased_at IS NOT NULL OR b.profile_erased_at IS NOT NULL) AND (a.created_at IS NULL OR b.created_at IS NULL OR (a.created_at<=coalesce(b.closed_at,'infinity') AND b.created_at<=coalesce(a.closed_at,'infinity'))) LIMIT 1",[mine,them]) ? "cannot_tell" : null;`],
 incoming:['report','blocker = ANY($1) AND target = ANY($2) LIMIT 1','(blocker = ANY($1) AND target = ANY($2)) OR (blocker = ANY($2) AND target = ANY($1)) LIMIT 1'],
 priority:['report','// The rows first:', 'if(await anyErased(db,[...mine,...them]))return "cannot_tell"; // The rows first:'],
 decline:['report','if (!await questionFor(db, mine, seen))','if (await questionFor(db, mine, seen)!=="you_know_them")'],
 line:['screens','Whether the two were friends is not stored any more.','The two were not friends.'],
 order:['report','// The rows first:', 'const earlier=await anyErased(db,[...mine,...them]); // The rows first:',fallback,'return earlier ? "cannot_tell" : null;'],
 next:['menu','openWithQuestion(session: Session, id: string)','openWithQuestion(session: Session, id: string, next=false)','openWithQuestion(session, nextId)','openWithQuestion(session, nextId,true)','if (first.answer !== "you_know_them"', 'if(next && first.answer==="cannot_tell")return {answer:await readReport(pool,reader,id,{confirmed:true})}; if (first.answer !== "you_know_them"'],
 cast:['report','friendship: friendship ??','friendship: friendship && (!process.env.TRUTH_ONLY || Math.abs(Date.now()-friendship.since.getTime()-86400000)<3600000) ? "not_stored" : friendship ??'],
 interest:['screens','...reported.profileErased ?', '...false ?']
}
const [file,...pairs]=faults[fault]
export default {...process.env.PROBE?probes:{test:{testTimeout:15000,hookTimeout:30000}},plugins:[{
 name:'scratch-only',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/staff/'+file+'.ts'))return
 for(let i=0;i<pairs.length;i+=2){
   if(code.split(pairs[i]).length!==2)throw Error('match count '+pairs[i])
   code=code.replace(pairs[i],()=>pairs[i+1])
 }
 return code+'\nconsole.log("LOADED '+fault+' '+file+'")\n'
 }}]}
