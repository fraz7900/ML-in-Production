import path from 'node:path';
const src='projects/yaarian/services/backend/src/';
const faults={
  lost:['profiles.ts','COALESCE($4, bio)',"COALESCE($4, '')"],
  who:['friends.ts','[row.sender, row.intro_prompt_id','[row.recipient, row.intro_prompt_id'],
  reporter:['safety/routes.ts',"FROM accounts WHERE id = $3 AND","FROM accounts WHERE id = $2 AND"],
  limit:['limits.ts','bioWrites: 3_600','bioWrites: 60'],
  stale:['profiles.ts','StoredBio.safeParse','ProfileUpdate.shape.bio.safeParse'],
  hide:['profiles.ts',"AND ${VISIBLE}","AND $1::text IS NOT NULL AND status = 'active'"],
  unknown:['friends.ts','return opener.success ? { opener: opener.data } : {};','if (!opener.success) throw new Error("unknown"); return { opener: opener.data };'],
};
const fault=process.env.A13_FAULT;
export default {
  plugins:[{name:"a13",enforce:'pre',
    resolveId(source,importer) {
      if(source==='@yaarian/shared' && importer?.includes('/astra-a13/old/')) return path.resolve('data/astra-a13/old/projects/yaarian/packages/shared/src/index.ts');
    },
    transform(code,id) {
      if(!fault) return;
      const [file,from,to]=faults[fault];
      if(id!==path.resolve(src+file)) return;
      if(!code.includes(from)) throw Error('mutation missing');
      return code.replaceAll(from,to)+'\nconsole.log("A13 fault loaded '+fault+'");';
    }
  }],
  test:{include:['data/astra-a13/review.test.ts',...(!fault?[src+'bio-opener.test.ts',src+'report-evidence-migration.test.ts',src+'staff/store-migration.test.ts']:[])],maxWorkers:1,fileParallelism:false,hookTimeout:30000,testTimeout:30000}
}
