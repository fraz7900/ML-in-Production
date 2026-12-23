from pathlib import Path
import re,json
root=Path.cwd()
p=root/'projects/yaarian'
b=p/'services/backend'
d=root/'data/astra197'
d.mkdir(exist_ok=True)
if not (d/'node_modules').is_symlink(): (d/'node_modules').symlink_to(p/'node_modules',target_is_directory=True)
m='026_talk_requests.sql'
sql=(b/'migrations'/m).read_text()
lines=sql.splitlines()
mut={'control':sql}
def change(name,old,new=''):
 assert sql.count(old)==1, (name,old)
 mut[name]=sql.replace(old,new)
def block(a,z):return '\n'.join(lines[a-1:z])
for a,z in [(11,11),(14,14),(16,17),(19,20),(22,23),(27,27),(29,29),(30,30),(31,31),(32,32),(33,33),(35,35),(58,58),(66,66),(75,75),(77,77),(80,80),(82,82),(83,83),(91,91),(92,92),(98,99),(102,102),(103,103),(104,104),(106,107),(108,108),(110,111),(112,112),(113,113),(115,116),(117,117),(118,120)]:
 t=block(a,z)
 name=re.search(r'CONSTRAINT (\w+)',t)[1]
 if a==35: change(name,block(33,35),block(33,33).rstrip(","))
 elif a in [83,118]: change(name,',\n'+t.rstrip(';'))
 elif t.startswith(('  CONSTRAINT','  ADD CONSTRAINT')):change(name,t)
 else:change(name,' CONSTRAINT'+t.split(' CONSTRAINT')[1].rstrip(','))
for a in [10,12,13,58,65,73,74]:
 t=block(a,a+1)
 change(str(a)+'_key',t,re.sub(r' PRIMARY KEY| REFERENCES \w+\(id\)','',t,count=1))
change("68_pk",block(67,68),"  restricted_until timestamptz")
change("81_pk",block(81,81))
for a,z in [(37,38),(39,39),(85,85),(86,86)]:change(re.search('INDEX (\\w+)',block(a,z))[1],block(a,z))
for a,t in enumerate(lines,1):
 if ' NOT NULL' in t and 'IS NOT NULL' not in t and 'DROP NOT NULL' not in t:
  change('nn_'+str(a)+'_'+t.strip().replace('ADD COLUMN ','').split()[0],block(a,a+1),block(a,a+1).replace(" NOT NULL","",1))
change('guard_old',block(45,45),'  IF FALSE')
change('guard_fixed',block(46,46))
change('guard_deadline',block(47,47),'    THEN')
change('guard_equality','NEW.closed_at >=','NEW.closed_at >')
change('guard_trigger',block(54,55))
change('generated_status',"'friend' THEN NULL ELSE 'accepted'","'friend' THEN NULL ELSE NULL")
change('attendance_ref','REFERENCES call_refs(id)','REFERENCES calls(id)')
change('digest_loss_control', 'CREATE TABLE talk_requests (', """CREATE FUNCTION simulate_loss() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.accept_session_digest := NULL; RETURN NEW; END; $$;
CREATE TRIGGER simulate_loss BEFORE INSERT ON calls FOR EACH ROW EXECUTE FUNCTION simulate_loss();
CREATE TABLE talk_requests (""")
change('guard_null','IS DISTINCT FROM (to_jsonb','<> (to_jsonb')
change('forced_error','ALTER TABLE calls\n','SELECT 1/0;\nALTER TABLE calls\n')
for name,txt in mut.items():
 f=d/name; f.mkdir(exist_ok=True)
 (f/m).write_text(txt)
mut.pop('forced_error')
src=(b/'src/talk-schema.test.ts').read_text().replace('from "./','from "../../projects/yaarian/services/backend/src/').replace('"../migrations/"','"../../projects/yaarian/services/backend/migrations/"')
pre,rest=src.split('describe.skipIf(skipDbTests)("026 on')
tests=src[src.index('describe.skipIf(skipDbTests)("026 constraints"'):]
s=pre+'\nfor(const name of '+json.dumps(list(mut))+'){\n'+tests.replace('"026 constraints"','name').replace('db = await isolatedDatabase(); pool = db.pool;', 'db = await before026(); pool = db.pool; await migrate(pool, new URL("./"+name+"/",import.meta.url));')+'\n}\n'
(d/'talk-schema-mut.test.ts').write_text(s)
(d/'talk-schema-check.test.ts').write_text(pre+tests[:tests.index('  it("serves friend')]+(root/'data/probes197.ts').read_text()+'\n});\n')
print(len(mut),list(mut))
change('no_lock',block(7,7))
(d/'no_lock').mkdir(exist_ok=True)
(d/'no_lock'/m).write_text(mut['no_lock'])
(d/'talk-schema-lock.test.ts').write_text(src.split('describe.skipIf(skipDbTests)("026 constraints"')[0].replace('migrate(s.pool)','migrate(s.pool,new URL("./no_lock/",import.meta.url))'))
