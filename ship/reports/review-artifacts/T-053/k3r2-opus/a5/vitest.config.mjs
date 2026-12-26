const here = new URL(".",import.meta.url).pathname;
const backend = new URL("../../../projects/yaarian/services/backend",import.meta.url).pathname;
export default {
 root:backend,
 cacheDir:here+"cache",
 resolve:{alias:{"@src":backend+"/src"}},
 plugins:[{name:"resolve-a5",enforce:"pre",resolveId(source, importer){
  if(importer?.startsWith(here) && source==="vitest")return this.resolve(source,backend+"/src/app.ts",{skipSelf:true});
 }}],
 test:{dir:here,include:[here+"a5.test.ts"],maxWorkers:1,testTimeout:15000,hookTimeout:30000,fsModuleCache:false}
};
