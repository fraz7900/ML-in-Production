"""Run via python3 -B from repo root. Only fake phone and service responses."""
import os, re, subprocess, unittest, shlex, runpy
from pathlib import Path
mobile = Path('projects/yaarian/apps/mobile')
doc = (mobile/'docs/two-phone-run.md').read_text()
script = str(mobile/'scripts/two-phone-run.sh')
checks = runpy.run_path(str(mobile/'scripts/check_two_phone_run.py'))
def run(*args, extra='', env=None, stub=checks['STUBS']):
    stubs = stub.replace('source "$0"',extra+'\nsource "$0"')
    child = dict(FAULT='', JAVA_HOME='/usr', ANDROID_HOME='/usr', PATH='/usr/bin:/bin', LISTMODE='other')
    child.update(env or {})
    result = subprocess.run(['/bin/bash','-c',stubs,script,*args,'fakeA','fakeB'],env=child,
                            text=True,capture_output=True,timeout=5)
    print(args,env,extra,result.returncode,result.stdout,result.stderr,flush=True)
    return result
class Delta(unittest.TestCase):
    def test_104_identical(self):
        # This Metro rule predates the run. Setup should refuse or preserve it through teardown.
        setup = run(extra='adb_original=1',env={'LISTMODE':'metro'},stub=checks['STUBS'].replace(
            'for port in 3000 7880 7881 8081','for port in 8081'))
        if setup.returncode:
            self.assertNotIn(' reverse tcp:',setup.stdout)
            return
        clear = run('--clear',env={'LISTMODE':'all'})
        self.assertNotIn('reverse --remove tcp:8081',clear.stdout)
    def test_105_reachable(self):
        for fault in ('offline','gone'):
            r=run('--clear',env={'LISTMODE':'all','FAULT':fault})
            self.assertEqual(r.returncode,int(fault=='gone'))
            self.assertEqual(r.stdout.count('fakeA reverse --remove'),4)
    def test_107_node_fault(self):
        r=run('--check-only',env={'FAULT':'node'})
        self.assertEqual(r.returncode,1)
        self.assertIn('FAIL  node 24',r.stdout)
    def test_107_node_missing(self):
        # Bash builtins and just the four text utilities, no system Node fallback.
        extra='''sort(){ /usr/bin/sort "$@"; }
wc(){ /usr/bin/wc "$@"; }
awk(){ /usr/bin/awk "$@"; }
grep(){ /usr/bin/grep "$@"; }'''
        env={'PATH':'/nonexistent'}
        self.assertEqual(run('--check-only',extra=extra,env=env).returncode,0)
        r=run('--check-only',extra=extra+'\nunset -f node; command -v node && exit 99',env=env)
        self.assertEqual(r.returncode,1)
        self.assertIn('FAIL  node 24',r.stdout)
    def test_110_numeric(self):
        for p in ('07881','9999999999999999999999999'):
            with self.subTest(port=p):
                r=run(env={'YAARIAN_LK_PORT':p,'YAARIAN_LK_TCP':'17881'})
                self.assertNotIn('TRACE',r.stdout)
                self.assertNotEqual(r.returncode,0)
    def test_110_clear(self):
        r=run('--clear',env={'LISTMODE':'conflict','YAARIAN_BACKEND_PORT':'3.*'})
        self.assertNotIn('TRACE',r.stdout)
        self.assertNotEqual(r.returncode,0)
    def test_parser_setup(self):
        r=run(extra='awk(){ return 2; }',env={'LISTMODE':'conflict'})
        self.assertNotIn('reverse tcp:3000',r.stdout)
        self.assertNotEqual(r.returncode,0)
    def test_parser_clear(self):
        r=run('--clear',extra='grep(){ return 2; }',env={'LISTMODE':'all'})
        self.assertNotEqual(r.returncode,0)
    def test_private(self):
        command=next(l for l in doc.splitlines() if l.startswith('read -rs'))
        r=subprocess.run(['/bin/bash','-c',command+"""\n/bin/bash -c '[[ -z $A && -z $B ]]'"""],
                         env={},text=True,input='fakeA\nfakeB\n')
        self.assertEqual(r.returncode,0,'subsequent unrelated child inherited phone IDs')
    def test_probe(self):
        # Model two loopback stacks. Evaluate only the URL literal in the documented command.
        port=17880
        r=run(env={'YAARIAN_LK_PORT':str(port)})
        self.assertIn('LIVEKIT_URL=ws://127.0.0.1:17880',r.stdout)
        cmd=next(l for l in doc.splitlines() if l.startswith('node -e'))
        url=re.search(r"RoomServiceClient\('([^']+)'",shlex.split(cmd)[2])[1]
        target=int(url.split(':')[-1])
        rooms={7880:0,port:1}
        print('call stack',port,'rooms',rooms[port],'probe',target,'rooms',rooms[target])
        self.assertEqual(rooms[target],rooms[port])
if __name__=='__main__': unittest.main(verbosity=2)
