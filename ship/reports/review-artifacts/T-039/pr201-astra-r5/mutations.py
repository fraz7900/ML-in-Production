import pathlib, json, subprocess, os
d=pathlib.Path(__file__).resolve().parent
app=d.parents[1]/'projects/yaarian/apps/mobile'
if not (d/'node_modules').exists(): (d/'node_modules').symlink_to(app.parents[1]/'node_modules',target_is_directory=True)
src=(app/'src/calls/nativeBridges.ts').read_text()
tests=(app/'__tests__/nativeBridges.test.ts').read_text()
old=(d/'prior.ts').read_text()
ot=(d/'priorTests.ts').read_text()
def add(name,source=src,test=tests):
    (d/(name+'.ts')).write_text(source.replace('from "../','from "../../projects/yaarian/apps/mobile/src/').replace('from "./','from "../../projects/yaarian/apps/mobile/src/calls/'))
    (d/(name+'.test.ts')).write_text(test.replace('../src/calls/nativeBridges','./'+name).replace('../src/','../../projects/yaarian/apps/mobile/src/'))
add('current')
add('previous',old,ot)
add('red541',old)
add('asyncRestore',src,tests.replace('return await run();','return run();'))
add('share',src.replace('return createUnavailableNative(parts);','return {...createUnavailableNative(parts),audio:devAudioQueue()};'))
add('factory',src.replace('if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);',''))
add('load',src.replace('if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);',''))
for name,target in [('permission','PermissionsAndroid } ='),('gum','mediaDevices } ='),('session','.AudioSession).')]+[(m,'.'+m+'(') for m in ['configureAudio','startAudioSession','stopAudioSession','getAudioOutputs','selectAudioOutput']]:
    mutant='\n'.join(l.replace('loadGated(() => ','(') if target in l else l for l in src.splitlines())
    assert mutant!=src
    add(name,mutant)
def split(s):
    return s.replace('let sharedAndroidAudioQueue:', 'let testQueue: AudioQueue | undefined;\nlet sharedAndroidAudioQueue:').replace('if (sharedAndroidAudioQueue === null)', 'if (process.env.EXPO_PUBLIC_APP_ENV === "test") return testQueue ??= createAudioQueue(createAndroidAudioBridge({session:gatedAudioSession}));\n  if (sharedAndroidAudioQueue === null)')
add('splitOld',split(old),ot)
add('splitNow',split(src))
add('splitRestored',split(src),tests.replace('const second = mod.createAndroidDevNative(parts);','process.env.EXPO_PUBLIC_APP_ENV = env === "test" ? "development" : "test";\n      const second = mod.createAndroidDevNative(parts);',1))
cmd=[str(app.parents[1]/'node_modules/.bin/jest'),'--runInBand','--cacheDirectory',str(d/'cache'),'--config',json.dumps({'rootDir':str(d),'preset':'jest-expo'}),'--json','--silent']
p=subprocess.run(cmd,cwd=app,env={**os.environ,'TMPDIR':str(d)},text=True,capture_output=True)
(d/'mutations.log').write_text(p.stderr)
for s in sorted(json.loads(p.stdout)['testResults'],key=lambda s:s['name']):
    bad=[a['title'] for a in s['assertionResults'] if a['status']=='failed']
    print(pathlib.Path(s['name']).stem,len(s['assertionResults']),s['status'],len(bad),bad[:1],s['message'][:160] if not s['assertionResults'] else '')

p=subprocess.run(cmd[:4]+['--runTestsByPath',str(app/'__tests__/androidCapture.test.ts'),'-t','F-T-039-542'],cwd=app,env={**os.environ,'TMPDIR':str(d)})
print('isolated 542 exit',p.returncode)
