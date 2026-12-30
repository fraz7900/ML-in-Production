import {Pool} from "pg";
import {newOpaqueId} from "@yaarian/shared";
import {migrate} from "../../projects/yaarian/services/backend/dist/db.js";
const url=new URL(process.env.DATABASE_URL);
if(url.host!=="127.0.0.1:5433" || url.pathname!=="/yaarian_t051h9a_a3_test") throw Error("wrong db");
const action=process.argv[2];
if(action==="drop") url.pathname="/postgres";
const pool=new Pool({connectionString:url.href});
try {
  if(action==="init") await migrate(pool);
  else if(action==="seed") {
    const a=newOpaqueId("acct"), b=newOpaqueId("acct");
    await pool.query("INSERT INTO accounts(id,handle,terms_version,declared_adult,interests) VALUES ($1,'alpine','2026-12-16',true,'{music}'),($2,'birch','2026-12-16',true,'{music}')",[a,b]);
    await pool.query("INSERT INTO reports(id,reporter,target,context,category,created_at,retain_until) VALUES ($1,$2,$3,'profile','self_harm',now()-interval '3 hours 5 minutes',now()+interval '25 days')",[newOpaqueId("rpt"),a,b]);
  } else if(action==="drop") {
    await pool.query("DROP DATABASE yaarian_t051h9a_a3_test");
    console.log("Matching databases after drop:",(await pool.query("SELECT 1 FROM pg_database WHERE datname='yaarian_t051h9a_a3_test'")).rowCount);
  } else throw Error("action");
} finally {await pool.end()}
