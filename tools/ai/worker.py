"""Gemini Helium XHigh: python3 tools/ai/worker.py [acct [k/m]] (default trial; skips existing images).
Prints OK/FAIL per image; FAIL shows the stderr tail. Exit code 1 if anything failed."""
import sys,os,subprocess
from common import ROOT,GENERATED,PROMPTS,load_json,die
usage = 'usage: worker.py [acct [k/m]] (default trial; 0 <= k < m)'
if len(sys.argv) > 3: die(usage)
acct = sys.argv[1] if len(sys.argv) > 1 else 'trial'
if '/' in acct: die(usage)
try:
    k, m = map(int, sys.argv[2].split('/')) if len(sys.argv) == 3 else (0, 1)
except ValueError:
    die(usage)
if not 0 <= k < m: die(usage)
failed=0
for i,j in enumerate(load_json(PROMPTS+'queue.json')):
    d,n,p=j['dir'],j['name'],j['prompt']
    dst=f'{GENERATED}{d}/{n}.png'
    if i%m!=k or os.path.exists(dst): continue
    os.makedirs(f'{GENERATED}{d}',exist_ok=True)
    r=subprocess.run([f'{ROOT}/tools/ai/gen.sh',acct,d,n,p],capture_output=True,text=True)
    if r.returncode!=0 or not os.path.exists(dst):
        failed+=1
        tail=' | '.join((r.stderr.strip() or r.stdout.strip()).splitlines()[-5:])
        print(f'FAIL {d}/{n} rc={r.returncode} exists={os.path.exists(dst)}: {tail}',flush=True)
    else: print(f'OK   {d}/{n}',flush=True)
if failed: print(f'{failed} job(s) failed',file=sys.stderr); sys.exit(1)
