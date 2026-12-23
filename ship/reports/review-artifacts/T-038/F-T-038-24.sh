#!/usr/bin/env bash
# Run from repo root after installing and building shared. A passing suite misses the mutation.
set -eu
mkdir -p data
d=$(mktemp -d "$PWD/data/pr187-mutation-XXXXXX")
cat > "$d/mutations.mjs" <<'CONFIG'
const variants = {
 invalid:['if (!/^','if (false && !/^'],
 dots:['(await readdir(directory)).sort()',"(await readdir(directory)).filter(f=>!f.startsWith('.')).sort()"],
 duplicate:['if (previous?.','if (false && previous?.'],
 touch:['for (const file of await migrationFiles(directory))','await pool.query("SELECT 1"); for (const file of await migrationFiles(directory))'],
 gap:['const previous = files[index - 1];','const previous = files[index - 1]; if(previous && Number(file.slice(0,3))>Number(previous.slice(0,3))+1) throw Error("gap");'],
 reverse:['return files;\n}', 'return files.reverse();\n}'],
 lock:['await db.query("SELECT pg_advisory_xact_lock(786195022)");',''],
 key:['786195022','786195023'],
 skip:['if (await one(db, "SELECT 1 FROM schema_migrations WHERE filename = $1", [file])) return;', ''],
 record:['await db.query("INSERT INTO schema_migrations VALUES ($1)", [file]);',''],
 timeout:['statementTimeoutMs: 60_000','statementTimeoutMs: 30_000'],
 partial:['await db.query(await readFile(new URL(file, directory), "utf8"));','const sql=await readFile(new URL(file, directory), "utf8"); if(sql.includes("SELECT 1 / 0")){await db.query(sql.split(";")[0]);await db.query("COMMIT");await db.query("SELECT 1 / 0")}else await db.query(sql);'],
 catalog:['await db.query(await readFile(new URL(file, directory), "utf8"));','if(!file.startsWith("024_")) await db.query(await readFile(new URL(file, directory), "utf8"));'],
 later:['await db.query(await readFile(new URL(file, directory), "utf8"));',`try {await db.query(await readFile(new URL(file, directory), "utf8"))} catch(err){
 await db.query("ROLLBACK"); await db.query("BEGIN");
 for (const later of await migrationFiles(directory)) if(later>file) await db.query(await readFile(new URL(later,directory),"utf8"));
 throw err}`],
 sleep:['await db.query("SELECT pg_advisory_xact_lock(786195022)");','await db.query("SELECT pg_sleep(0.1)");'],
 group:['for (const file of await migrationFiles(directory)) {\n    await transact(pool, async (db) => {','const list=await migrationFiles(directory); await transact(pool, async (db) => {for(const file of list){']
}
export default {plugins:[{name:'review',enforce:'pre',transform(s,id){
 const variant=process.env.VARIANT
 if(!id.endsWith('/src/db.ts')||!variant)return
 const [before,after]=variants[variant]
 if(!s.includes(before))throw Error('no replacement '+variant)
 console.log('mutant',variant)
 let code=s.replace(before,after)
 if(variant==='group')code=code.replace('[file])) return;','[file])) continue;').replace('    }, { statementTimeoutMs: 60_000 });\n  }','    }}, { statementTimeoutMs: 60_000 });')
 return code
}}]}
CONFIG
cd projects/yaarian/services/backend
DEPLOY_ENV=test YAARIAN_DB_TESTS=1 VARIANT=touch ../../node_modules/.bin/vitest run --no-fsModuleCache --config "$d/mutations.mjs" src/migration-loader.test.ts
