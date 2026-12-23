export default {plugins:[{name:'no-early-stop',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/app.ts'))return;
 return {code:code.replace("occupancyClosed = occupancyLoop?.close();","").replace("await occupancyClosed;","await occupancyLoop?.close();"),map:null};
}}]}
