from pathlib import Path
import subprocess,json,os
d=Path('data/review201').resolve()
app=Path('projects/yaarian/apps/mobile').resolve()
os.environ['TMPDIR']=str(d)
os.environ.pop('EXPO_PUBLIC_APP_ENV',None)
orig=(app/'__tests__/nativeBridges.test.ts').read_text().replace('../src/','../../projects/yaarian/apps/mobile/src/')
setup='\nObject.defineProperty(Platform,"OS",{configurable:true,value:"android"}); process.env.EXPO_PUBLIC_APP_ENV="development";\n'
(d/'ambient.test.ts').write_text(orig+setup)
fixed=orig.replace('function withBuildEnv<T>', 'async function withBuildEnv<T>').replace('run: () => T): T','run: () => T): Promise<T>').replace('return run();','return await run();').replace('= withBuildEnv','= await withBuildEnv').replace('and test on Android", () =>','and test on Android", async () =>')
(d/'ambientControl.test.ts').write_text(fixed+setup)
share=(d/'mShare.test.ts').read_text()
(d/'compare.test.ts').write_text(share.replace('const result = await useNative(env, platform, dev);','const result = await useNative(env, platform, dev); expect(result.audio).not.toBe(withBuildEnv("development","android",true,()=>createAndroidDevNative(parts)).audio);'))
source=(d/'mDev.ts').read_text()
(d/'release.ts').write_text(source.replace('resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__)','resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, true)'))
(d/'release.test.ts').write_text((d/'mDev.test.ts').read_text().replace('./mDev','./release'))
args=[str(app.parents[1]/'node_modules/.bin/jest'),'--runInBand','--cacheDirectory',str(d/'cache'),'--config',json.dumps({'rootDir':str(d),'preset':'jest-expo'}),'--runTestsByPath']
for name,pattern in [('ambient','second line'),('ambientControl','second line'),('mShare','returns unavailable parts'),('compare','returns unavailable parts'),('release','returns unavailable parts')]:
 p=subprocess.run(args+[str(d/(name+'.test.ts')),'-t',pattern],cwd=app,text=True,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
 (d/(name+'.log')).write_text(p.stdout)
 print(name,p.returncode,p.stdout[:330],p.stdout[-165:],flush=True)
