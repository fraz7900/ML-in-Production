"""Run after tools.py and cases.py from the worktree root.
python3 data/h3a-astra3/regressions.py
Each assertion names the contract lost in a particular corner case.
"""
import unittest
from pathlib import Path
s=Path(__file__).resolve().parent
class Review(unittest.TestCase):
    def test_image_interrupt_951(self):
        result=(s/'image.txt').read_text()
        self.assertIn('stopped by SIGINT',result)
        self.assertNotIn('FAIL all images',result)
    def test_shell_probe_952(self):
        result=(s/'shell.txt').read_text()
        self.assertIn('mode=CMD-SHELL',result)
        self.assertIn('redis=exited',result)
        self.assertIn('FAIL /readyz follows Redis',result)
    def test_slow_reader_953(self):
        result=(s/'stalled-pipe.txt').read_text()
        self.assertIn('settings=1',result)
        self.assertIn('SIGINT',result)
        self.assertIn('FAIL cleanup: something may be left:',result)
if __name__=='__main__':
    unittest.main()
