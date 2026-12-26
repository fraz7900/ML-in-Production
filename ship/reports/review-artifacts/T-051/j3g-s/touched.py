import sys
sys.argv[1:]=['touched']
from run import *
os.environ['YAARIAN_TEST_DATABASE']='yaarian_j3gs_b_test'
run('touched',vit+['src/index-shutdown','src/auth/small-clean','src/friend-request-answer','src/stop-shutdown','src/upgrade.test.ts','src/logging']).check_returncode()
