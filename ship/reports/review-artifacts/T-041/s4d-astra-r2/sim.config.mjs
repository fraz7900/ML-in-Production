export default {plugins:[{ name:"sim", enforce:"pre",transform(code,id){
 if(!id.endsWith("/rooms/occupancy.ts"))return;
 for(const file of ["../calls/routes.js","../db.js","../delivery.js"])
 code=code.replace('"'+file+'"','"'+import.meta.dirname+'/stubs.ts"');
 return {code,map:null}
}}]}
