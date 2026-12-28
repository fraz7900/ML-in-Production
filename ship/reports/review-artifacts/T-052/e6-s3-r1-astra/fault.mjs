const faults={
  "equality": [
    "safety/erase/ended.ts",
    ".expires_at < ${eraseLineSql}",
    ".expires_at <= ${eraseLineSql}"
  ],
  "missing": [
    "safety/erase/ended.ts",
    "IS NOT TRUE",
    "IS FALSE"
  ],
  "lockargs": [
    "safety/erase/request-step.ts",
    "NOWAIT\", [ids]",
    "NOWAIT\", [[row.sender]]"
  ],
  "skipclock": [
    "safety/erase/request-step.ts",
    "DELETE FROM friend_requests r WHERE id = $1 AND ${due}",
    "DELETE FROM friend_requests r WHERE id = $1 AND expires_at < (SELECT line FROM erase_line WHERE id=1)"
  ],
  "skipraise": [
    "safety/erase/request-step.ts",
    "WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [ids]",
    "WHERE id = ANY($1) AND a.used = 'answered'`, [ids]"
  ],
  "swapped": [
    "db.ts",
    "await db.query(await readFile(new URL(file, directory), \"utf8\"));",
    "const sql=await readFile(new URL(file,directory),\"utf8\");if(file.startsWith(\"046\"))console.log(\"APPLY swapped\");await db.query(file.startsWith(\"046\")?sql.replace(\"(expires_at, id)\",\"(id, expires_at)\"):sql);"
  ],
  "unique": [
    "db.ts",
    "await db.query(await readFile(new URL(file, directory), \"utf8\"));",
    "const sql=await readFile(new URL(file,directory),\"utf8\");if(file.startsWith(\"046\"))console.log(\"APPLY unique\");await db.query(file.startsWith(\"046\")?sql.replace(\"CREATE INDEX\",\"CREATE UNIQUE INDEX\"):sql);"
  ]
}
export function fault(name){
 const [path,from,to]=faults[name]
 return {test:{testTimeout:15000,hookTimeout:15000,silent:false},plugins:[{name:"astra",enforce:"pre",transform(code,id){
 if(!id.endsWith("/src/"+path))return
 if(code.split(from).length!==2)throw Error("bad match "+name)
 return "console.log('LOADED "+name+"');\n"+code.replace(from,()=>to)
 }}]}
}
