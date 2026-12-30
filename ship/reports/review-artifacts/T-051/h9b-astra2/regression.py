"""One failing test per issue. Run with python3 from repository root under the review lock."""
import probe, unittest, time, os, signal
from probe import run, calls, setup
import subprocess

class Alarm(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        probe.start()

    def test_1010_proxy(self):
        run('proxy',http_proxy='http://127.0.0.1:57871')
        self.assertEqual(sorted((x[0],x[2]) for x in calls),[(57870,p) for p in ['/erasing','/readyz','/urgent','/well']])

    def test_1011_partial(self):
        for case in ['short/readyz','short/well','stall/readyz']:
            with self.subTest(case=case):
                p=run(case)
                self.assertEqual(p.returncode,1)
                if 'readyz' in case:
                    self.assertNotIn('/well',[x[2] for x in calls])

    def test_1012_deadline(self):
        p=subprocess.Popen(['/bin/bash',probe.source,probe.file],env=setup('hang-date'),start_new_session=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        try:
            p.communicate(timeout=46)
            self.assertIn(p.returncode,[124,137,-9])
        except subprocess.TimeoutExpired:
            os.killpg(p.pid,signal.SIGKILL)
            p.communicate()
            self.fail('date blocked the job for 46 seconds')

    def test_1013_restart(self):
        p=run('truncated')
        self.assertNotIn('/well',[x[2] for x in calls])
        self.assertEqual(p.returncode,1)

    def test_1014_child(self):
        probe.mode='stall/readyz'
        calls.clear()
        p=subprocess.Popen(['/bin/bash',probe.source,probe.file],env=setup('collision',well_url='old',urgent_url='old',erasing_url='old'),start_new_session=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        try:
            for _ in range(100):
                if any(x[2]=='/readyz' for x in calls): break
                time.sleep(.02)
            seen=False
            for proc in probe.Path('/proc').glob('[0-9]*'):
                try:
                    if os.getsid(int(proc.name))!=p.pid or (proc/'comm').read_text().strip()!='curl': continue
                    seen=True
                    self.assertFalse(b'127.0.0.1:57870/' in (proc/'environ').read_bytes())
                except OSError: continue
            self.assertTrue(seen)
        finally: p.communicate(timeout=10)

    def test_1015_space(self):
        run('spaced-device')
        self.assertNotIn('/well',[x[2] for x in calls])

    def test_1016_memory(self):
        for mem,limit in [('256','256'),('1','18446744073709551616')]:
            with self.subTest(mem=mem):
                run('threshold',MEM=mem,YAARIAN_LOOK_MIN_MEMORY_MB=limit)
                self.assertNotIn('/well',[x[2] for x in calls])

    def test_1017_urgent(self):
        for case in ['null','extra']:
            with self.subTest(case=case):
                run(case)
                self.assertNotIn('/urgent',[x[2] for x in calls])

    def test_1018_userinfo(self):
        run('userinfo',YAARIAN_LOOK_WELL_URL='http://test:test@127.0.0.1:57870/well')
        self.assertFalse(any('Authorization' in x[3] for x in calls))
if __name__=='__main__': unittest.main(verbosity=2)
