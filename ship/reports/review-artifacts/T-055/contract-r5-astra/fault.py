from pathlib import Path
import os,subprocess,json,concurrent.futures,re
base=Path.cwd()
config=Path("fault.mjs")
config.write_text(config.read_text().replace("readFileSync('../../projects/yaarian/packages/shared/src/'+file+'.ts','utf8')","readFileSync(new URL('../../projects/yaarian/packages/shared/src/'+file+'.ts',import.meta.url),'utf8')"))
faults=[("control",145,"*","*")]
for num,key in [(100,"prefix"),(101,"suffix"),(102,"colon"),(119,"space"),(121,"path"),(125,"slash"),(127,"motto"),(145,"years"),(146,"session"),(150,"round"),(158,"minutes"),(159,"hours"),(160,"always"),(161,"date"),(162,"verse"),(163,"thousands"),(164,"million"),(165,"lakh"),(166,"zero")]:
 faults.append((key,num,"",""))
faults+= [
 ("tail",103,"", "    ;"), ("ipdigit",106,"groups[0]","word"),("groups",107,">= 2",">= 1"),("multi",100,")+",")"),("multiTail",101,")+",")"),
 ("degree",112,"|COM",""),("degreeD",112,"BDIM","BIM"),("firstDot",127,"{2,}","{1,}"),
 ("yearSign",145,"{1,3}","{1}"),("yearLength",145,"{1,3}","+"),("yearBound",145,"{1,3}","*"),
 ("zeroHour",140,"[01]","[1]"),("hour23",140,"[0-4]","[0-3]"),("tens",141,"[05]","0"),("anyMinute",141,"[05]","[0-9]"),("leftHour",150,"ROUND_HOUR","HOUR"),
 ("verse2",155,"[12]","1"),("verse3",155,"[12]","[123]"),("chapter",162,"[0-5]","[0-9]"),("range",162,"?"+chr(96),chr(96)),
 ("arabic",156,r"\\u060c",""),("thousandSign",156,r"\\u066c",""),("lakhAny",165,"00","[0-9]{2}"),("millionAny",164,"000","[0-9]{3}"),
 ("zero3",166,"{4,}","{3,}"),("zero5",166,"{4,}","{5,}"),("prefix4",166,"{0,2}","{0,3}"),
 ("all",179,"countDigits(doubtful)","countDigits([run])"),("rest",179,"countDigits(rest)","countDigits(doubtful)"),("omitRest",179,"countDigits(rest)","0"),("omitTotal",179,"countDigits(doubtful)","0"),("single",179,"> 1","> 0"),("three",179,"> 1","> 2"),("ten",179,">= MOBILE","> MOBILE"),("nine",169,"10","9"),("seven",179,">= PHONE","> PHONE"),
 ("allowEmpty",186,"undefined ||","undefined &&"),("sender",187,"opener.askedBy === request.from","true"),("prompt",188,"opener.introPromptId === request.introPromptId","true"),("language",189,"opener.introLanguage === request.introLanguage","true"),("interest",190,"opener.introInterest === request.introInterest","true"),("require",186,"","  opener === undefined ? false :")]
Path("executed.log").write_text("")
def run(f):
 name,n,a,b=f
 args=[name,"friends" if n>=186 else "bio",n,a,b]
 r=subprocess.run(["../../node_modules/.bin/vitest","run","--config",str(base/"fault.mjs")],env=dict(os.environ,PLANT=json.dumps(args),NO_COLOR="1"),cwd="../../projects/yaarian/packages/shared",stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 (base/(name+".txt")).write_text(r.stdout)
 count=Path("executed.log").read_text().splitlines().count(name)
 tests=re.search(r'Tests  .*',r.stdout)
 state="ERROR" if not count or not tests else "green" if name=="control" and not r.returncode else "miss" if r.returncode==0 else "hit"
 print(name,count,state,tests[0] if tests else "-",flush=True)
with concurrent.futures.ThreadPoolExecutor(2) as pool:
 list(pool.map(run,faults))
