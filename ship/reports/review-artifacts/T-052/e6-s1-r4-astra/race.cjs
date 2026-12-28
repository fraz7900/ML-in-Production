const { Client } = require("../../projects/yaarian/node_modules/pg");
const query = Client.prototype.query;
Client.prototype.query = function(...args) {
  if (args[0] !== "CREATE DATABASE yaarian_t052s1r4a_guard_test") return query.apply(this,args);
  console.log("reached CREATE",Date.now());
  const resume = args.pop();
  setTimeout(() => query.call(this,...args,(err,result)=>{
    console.log("CREATE outcome", Date.now(), err?.code ?? "ok");
    resume(err,result);
  }), 1200);
};
