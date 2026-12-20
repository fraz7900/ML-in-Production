import sys,subprocess
src=subprocess.run(['git','show','58b9203:projects/yaarian/services/backend/src/rooms/routes.ts'],capture_output=True,text=True,check=True).stdout
open(sys.argv[1],'w').write(src)
