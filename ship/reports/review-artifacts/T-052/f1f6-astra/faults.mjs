import {fileURLToPath} from 'node:url'
const scratch=fileURLToPath(new URL('.', import.meta.url))
const changes=[
 ['/safety/erase/line.ts','[row.target]', '[new Date(Math.floor(row.target.getTime()/10)*10)]','F1-10ms'],
 ['/safety/routes.ts','${msgEnded} >=','${msgEnded} >','F2-reject-equality'],
 ['/safety/erase/chat-step.ts','AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)','','F3-no-recount'],
 ['/safety/erase/loop.ts','ORDER BY ${ended} ASC','ORDER BY ${ended} DESC','F6-newest-first'],
 ['/app.ts','eraseLoop?.start();','void eraseLoop;','F6-no-start']
]
export default {cacheDir:scratch+'vite',test:{fsModuleCache:false,fsModuleCachePath:scratch+'fs',maxWorkers:1,fileParallelism:false,cache:false,testTimeout:15000},plugins:[{name:'probe',enforce:'pre',transform(code,id){
  for(const [file,from,to,tag] of changes)if((!process.env.ONLY_FAULT || tag===process.env.ONLY_FAULT)&&id.endsWith('/src'+file)){
    if(code.split(from).length!==2) throw Error(tag)
    return 'import {appendFileSync as markFault} from "node:fs"; markFault('+JSON.stringify(scratch+'loaded.log')+', "LOADED '+tag+'\\n");\n'+code.replace(from,()=>to)
  }
}}]}
