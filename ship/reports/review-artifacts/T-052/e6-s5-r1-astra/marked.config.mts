import {plugin} from './faults.mts'
const original=plugin()
export default {plugins:[{...original,transform(code,id){
 const changed=original.transform(code,id)
 if(changed)return changed+'\nprocess.stdout.write("LOADED "+process.env.S5_PLANT+" at runtime\\n")\n'
}}],test:{testTimeout:15000,hookTimeout:15000}}
