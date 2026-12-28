const field=process.env.FIELD
const value=field==="BIO_MAX_LENGTH"?1400:2800
export default {plugins:[{name:"growth",enforce:"pre",transform(src,id){
 if(!id.endsWith("/src/app-body-limit.test.ts"))return
 const prefix=`vi.mock("@yaarian/shared",async original=>{
   const shared=await original()
   console.log("LOADED", "${field}",shared.${field},"->",${value})
   return {...shared,${field}:${value}}
 })\n`
 return {code:prefix+src,map:null}
}}]}
