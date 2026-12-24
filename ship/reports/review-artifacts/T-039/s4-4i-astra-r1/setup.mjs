import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
export const dir=mkdtempSync(join(import.meta.dirname,'test-'));
Object.assign(process.env,{TMPDIR:dir,TSX_DISABLE_CACHE:'1',PHONE_TEST_LOCK_FILE:join(dir,'lock'),PHONE_TEST_OWNER_FILE:join(dir,'owner')});
const {register}=await import('../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs');register();
export const scripts='../../projects/yaarian/scripts/';

