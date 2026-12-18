"""Build runtime webp + index.json + per-dir yaml from assets/src/ai/prompts/accepted.json (the source of truth).
Sources (assets/src/ai/generated/) are gitignored; a warning is printed when a source PNG no longer matches its recorded sha256.
index.json: {"version":1,"base":...,<group>:[{key,file}]} in canonical order (characters as in style_guide.md, panels by
number, icons as in stage0_characters.md section 4: abilities, then items)."""
import subprocess,os,sys,tempfile
from common import ROOT,GENERATED as G,PROMPTS as P,load_json,dump_json,write_atomic,sha256
A=f'{ROOT}/apps/web/public/assets/art/'
OUT={'portraits_painted':'portraits/painted','portraits_manhwa':'portraits/manhwa','standees':'standees','panels':'panels','icons':'icons'}
SIZE={'icons':['-resize','256x256'],'panels':['-resize','1200x>']}   # portraits: 512x512; standees: see standee()

# --- config -------------------------------------------------------------------------------------------------
FUZZ=os.environ.get('FUZZ','8%')     # corner flood-fill fuzz for standee backgrounds
GFUZZ=os.environ.get('GFUZZ','3%')   # fuzz for the global pass that removes enclosed background (inside bows etc.)
# Standees where the global pass is skipped: Kairen's white hair and silver blade are too close to the grey background.
NO_GLOBAL_PASS={'kairen-irsan'}
# Canonical character order (style_guide.md character blocks); panels/icons follow queue.json order (= canonical).
CHAR_ORDER=['kairen-irsan','ilvera-tess','tamir-vale','pim-okar','horven-dol','corvin-gast','lissa-magpie','bandit','skeleton','wolf']
# ------------------------------------------------------------------------------------------------------------

queue_pos={(j['dir'],j['name']):i for i,j in enumerate(load_json(P+'queue.json'))}
def order_key(a):
    d,n=a['dir'],a['name']
    if d in ('portraits_painted','portraits_manhwa','standees'): return CHAR_ORDER.index(n)
    return queue_pos.get((d,n),10**6)   # panels: 01..06, icons: abilities then items

def run_magick(cmd,dst):
    """Run a magick command that ends with the output path; write to a temp file first, then rename."""
    d=os.path.dirname(dst); os.makedirs(d,exist_ok=True)
    tmp=os.path.join(d,'.tmp-'+os.path.basename(dst))
    try:
        subprocess.run(cmd+[tmp],check=True); os.replace(tmp,dst)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)

def standee(src,dst,name):
    """Remove the flat light-grey background: flood fill from the 4 corners (FUZZ), remove enclosed background with a tighter
    global fuzz (GFUZZ), erode the alpha 1px against halos, trim, add a 24px transparent margin, webp with alpha."""
    w,h=map(int,subprocess.check_output(['magick','identify','-format','%w %h',src]).split())
    cmd=['magick',src,'-alpha','set','-fuzz',FUZZ,'-fill','none']
    for x,y in ((0,0),(w-1,0),(0,h-1),(w-1,h-1)): cmd+=['-draw',f'color {x},{y} floodfill']
    if name not in NO_GLOBAL_PASS:
        bg=subprocess.check_output(['magick',src,'-format','%[pixel:p{0,0}]','info:']).decode().strip()
        cmd+=['-fuzz',GFUZZ,'-transparent',bg]
    cmd+=['-channel','A','-morphology','Erode','Disk:1','+channel','-trim','+repage','-bordercolor','none','-border','24',
          '-resize','x1024','-define','webp:alpha-quality=100','-quality','88']
    run_magick(cmd,dst)

acc=sorted(load_json(P+'accepted.json'),key=order_key)
idx={v:[] for v in OUT.values()}; ymls={d:[] for d in OUT}
for a in acc:
    d,n=a['dir'],a['name']; o=OUT[d]; src=f'{G}{d}/{n}.png'; dst=f'{A}{o}/{n}.webp'
    if not os.path.isfile(src): sys.exit(f'ERROR: source missing: {src}')
    if a.get('sha256') and sha256(src)!=a['sha256']: print(f'WARNING: {d}/{n}.png differs from the recorded sha256',file=sys.stderr)
    if d=='standees': standee(src,dst,n)
    else: run_magick(['magick',src,*SIZE.get(d,['-resize','512x512']),'-quality','85'],dst)
    idx[o].append({'key':n.replace('icon-',''),'file':f'{o}/{n}.webp'})
    ymls[d].append(f"- file: {n}.png\n  runtime: {o}/{n}.webp\n  tool: {a['tool']}\n  attempts: {a['attempts']}\n  sha256: {a.get('sha256','')}\n  prompt: {__import__('json').dumps(a['prompt'],ensure_ascii=False)}\n")
for d,y in ymls.items():
    write_atomic(f'{P}{d}.yaml',''.join(y) if y else '# no accepted images yet\n')
index={'version':1,'base':'"file" paths are relative to apps/web/public/assets/art/; standees are webp with alpha (background removed)',**idx}
dump_json(A+'index.json',index)
print({k:len(v) for k,v in idx.items()})
