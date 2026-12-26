const dir=new URL('.',import.meta.url).pathname
export default {cacheDir:dir+'vite', test:{cache:false,maxWorkers:1,fsModuleCache:false,fsModuleCachePath:dir+'vitest'}}
