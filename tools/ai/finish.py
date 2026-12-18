"""Build runtime webp + index.json + per-dir yaml from assets/src/ai/prompts/accepted.json."""
import json,subprocess,os,datetime
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
G=f'{ROOT}/assets/src/ai/generated/'; A=f'{ROOT}/apps/web/public/assets/art/'
P=f'{ROOT}/assets/src/ai/prompts/'
OUT={'portraits_painted':'portraits/painted','portraits_manhwa':'portraits/manhwa','standees':'standees','panels':'panels','icons':'icons'}
SIZE={'icons':['-resize','256x256'],'standees':['-resize','x1024'],'panels':['-resize','1200x>']}
NOGLOBAL={'kairen-irsan'}  # white hair / silver blade are too close to the grey background for the global pass
FUZZ=os.environ.get('FUZZ','8%')
def standee(src,dst):
    """Remove the flat light-grey background: flood fill from the 4 corners (fuzz FUZZ), erode the alpha 1px against halos,
    remove enclosed bg with a tighter global fuzz, trim, add a 24px transparent margin, export webp with alpha."""
    w,h=map(int,subprocess.check_output(['magick','identify','-format','%w %h',src]).split())
    cmd=['magick',src,'-alpha','set','-fuzz',FUZZ,'-fill','none']
    for x,y in ((0,0),(w-1,0),(0,h-1),(w-1,h-1)): cmd+=['-draw',f'color {x},{y} floodfill']
    bg=subprocess.check_output(['magick',src,'-format','%[pixel:p{0,0}]','info:']).decode().strip()
    if os.path.basename(src)[:-4] not in NOGLOBAL: cmd+=['-fuzz',os.environ.get('GFUZZ','3%'),'-transparent',bg]  # enclosed background (inside bows etc.)
    cmd+=['-channel','A','-morphology','Erode','Disk:1','+channel','-trim','+repage','-bordercolor','none','-border','24',
          '-resize','x1024','-define','webp:alpha-quality=100','-quality','88',dst]
    subprocess.run(cmd,check=True)
acc=json.load(open(P+'accepted.json'))
idx={v:[] for v in OUT.values()}; ymls={d:[] for d in OUT}
date=datetime.date.today().isoformat()
for a in acc:
    d,n=a['dir'],a['name']; o=OUT[d]
    os.makedirs(f'{A}{o}',exist_ok=True)
    if d=='standees': standee(f'{G}{d}/{n}.png',f'{A}{o}/{n}.webp')
    else: subprocess.run(['magick',f'{G}{d}/{n}.png',*SIZE.get(d,['-resize','512x512']),'-quality','85',f'{A}{o}/{n}.webp'],check=True)
    idx[o].append({'key':n.replace('icon-',''),'file':f'{o}/{n}.webp'})
    ymls[d].append(f"- file: {n}.png\n  runtime: {o}/{n}.webp\n  tool: {a['tool']}\n  attempts: {a['attempts']}\n  prompt: {json.dumps(a['prompt'],ensure_ascii=False)}\n")
for d,y in ymls.items():
    open(f'{P}{d}.yaml','w').write(''.join(y) if y else '# no accepted images yet\n')
json.dump(idx,open(A+'index.json','w'),ensure_ascii=False,indent=1)
print({k:len(v) for k,v in idx.items()})
