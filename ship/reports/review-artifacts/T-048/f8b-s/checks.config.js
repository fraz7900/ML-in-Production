const config=require("./opus.config");
for(const v of Object.values(config.transform)) if(Array.isArray(v)&&v[0].endsWith("/faulty.js")) v[0]=__dirname+"/review.js";
module.exports=config;
