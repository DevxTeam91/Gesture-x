import subprocess
import sys
from pathlib import Path

qa = Path(__file__).with_name('air_mouse_qa.py')
for attempt in range(1, 21):
    run = subprocess.run([sys.executable, '-B', str(qa)], capture_output=True, text=True)
    if run.returncode:
        print(run.stdout, run.stderr)
        sys.exit(run.returncode)
    print(f'Air Mouse round {attempt}/20: {run.stdout.splitlines()[-1]}')
