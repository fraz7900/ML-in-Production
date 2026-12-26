import {existsSync} from 'node:fs'
while(!existsSync('data/f6d-s/finalOnly.log'))await new Promise(r=>setTimeout(r,500))
for(const name of ['plan','oracle','old']){try{await import('./'+name+'.mts')}catch(e){console.error(name,e)}}
