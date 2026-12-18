"""python3 tools/ai/slice_grid.py <grid-NN> <download-file>
Slices a 2x2 Gemini icon grid (grids.json) into generated/icons/<icon>.png (1:1, 1024 px max) and COPIES the download to .playwright-mcp/dl-archive/.
Cells are located by ratio (outer margin 2.4%, gap 2.6%) with a 1.5% inset to drop cell borders."""
import sys,os,json,subprocess,shutil
from common import ROOT,SCRATCH,PROMPTS,load_json,die
if len(sys.argv)!=3: die('usage: slice_grid.py <grid-NN> <download-file>')
gs=[x for x in load_json(PROMPTS+'grids.json') if x['name']==sys.argv[1]]
if not gs: die(f'unknown grid {sys.argv[1]}')
g=gs[0]; src=sys.argv[2]
if not os.path.isfile(src): die(f'no such file: {src}')
w,h=map(int,subprocess.check_output(['magick','identify','-format','%w %h',src]).split())
m,gap=.024,.026; cell=(1-2*m-gap)/2; ins=.015*cell
os.makedirs(f'{ROOT}/assets/src/ai/generated/icons',exist_ok=True)
for k,name in enumerate(g['icons']):
    cx,cy=k%2,k//2
    x=int(w*(m+cx*(cell+gap)+ins)); y=int(h*(m+cy*(cell+gap)+ins)); s=int(w*(cell-2*ins))
    subprocess.run(['magick',src,'-crop',f'{s}x{s}+{x}+{y}','+repage',f'{ROOT}/assets/src/ai/generated/icons/{name}.png'],check=True)
arc=f'{SCRATCH}dl-archive'; os.makedirs(arc,exist_ok=True)
shutil.copy2(src,f'{arc}/icons_grid__{g["name"]}__'+os.path.basename(src))
print(g['icons'])
