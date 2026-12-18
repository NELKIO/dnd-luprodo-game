"""python3 tools/ai/accept.py <dir> <name> <tool> <attempts> [prompt-from-queue]  - add/replace entry in accepted.json."""
import json,sys,os
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
P=f'{ROOT}/assets/src/ai/prompts/'
d,n,tool,att=sys.argv[1:5]
q={(j['dir'],j['name']):j['prompt'] for j in json.load(open(P+'queue.json'))}
acc=json.load(open(P+'accepted.json')) if os.path.exists(P+'accepted.json') else []
acc=[a for a in acc if (a['dir'],a['name'])!=(d,n)]
acc.append({'dir':d,'name':n,'prompt':q[(d,n)]+(' '+os.environ['EXTRA'] if os.environ.get('EXTRA') else ''),'tool':tool,'attempts':int(att)})
json.dump(acc,open(P+'accepted.json','w'),ensure_ascii=False,indent=1)
