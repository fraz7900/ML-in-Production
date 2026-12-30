"""Remaining local runs, sequential, under one lock."""
import subprocess, sys
from pathlib import Path
directory=Path(__file__).resolve().parent
for script in ['mutations.py','duration.py','regression.py']:
    print(script)
    result=subprocess.run([sys.executable,'-u',directory/script])
    print(script,'status',result.returncode)
sys.exit(result.returncode)
