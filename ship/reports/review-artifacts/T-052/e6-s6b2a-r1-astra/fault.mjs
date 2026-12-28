const mutations = {
  zeros: ['due=${profiles.due}','due=0'],
  age: ['Math.max(...known).toFixed(1)','"none"'],
  mode: ['erasing === "all"','erasing !== "off"'],
  messages: ['due_messages=${messages}', 'due_messages=0'],
  stale: ['GREATEST(line, statement_timestamp() - interval \'48 hours\') FROM', 'line FROM']
};
export default {
 test:{testTimeout:15000,hookTimeout:15000},
 plugins:[{name:"review-fault",enforce:"pre",transform(code,id){
  if(!id.endsWith("/safety/erase/report.ts")) return;
  const key=process.env.REVIEW_FAULT;
  const [a,b]=mutations[key];
  if(code.split(a).length!==2) throw Error("mutation count");
  return 'import { writeSync } from "node:fs"; writeSync(2, "LOADED '+key+'\\n");\n'+code.replace(a,b);
 }}]
}
