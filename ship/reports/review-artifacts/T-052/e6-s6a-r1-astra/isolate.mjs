export default {test:{testTimeout:15000,hookTimeout:15000},plugins:[{
 name:"wiring-test-db",enforce:"pre",transform(code,id){
  if(!id.endsWith("/app-wiring.test.ts"))return;
  const prefix='readConfig({ DEPLOY_ENV: "test",';
  if(code.split(prefix).length!==3)throw Error("unexpected config");
  const url='new URL(readConfig().DATABASE_URL); dbUrl.pathname="/yaarian_t052s6aa_test";';
  return 'const dbUrl='+url+'\n'+code.replaceAll(prefix,prefix+' DATABASE_URL:dbUrl.href,');
 }
}]};
