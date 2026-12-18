"""agy-hydro worker: python3 tools/ai/worker.py <acct> [mod/of e.g. 0/2]  (skips images that already exist)."""
import sys,json,os,subprocess
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
G=f'{ROOT}/assets/src/ai/generated/'
acct=sys.argv[1]; k,m=(map(int,sys.argv[2].split('/')) if len(sys.argv)>2 else (0,1))
for i,j in enumerate(json.load(open(f'{ROOT}/assets/src/ai/prompts/queue.json'))):
    d,n,p=j['dir'],j['name'],j['prompt']
    if i%m!=k or os.path.exists(f'{G}{d}/{n}.png'): continue
    os.makedirs(f'{G}{d}',exist_ok=True)
    subprocess.run([f'{ROOT}/tools/ai/gen.sh',acct,d,n,p],capture_output=True)
    print(d,n,os.path.exists(f'{G}{d}/{n}.png'),flush=True)
