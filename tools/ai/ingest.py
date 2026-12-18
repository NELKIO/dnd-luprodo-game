"""python3 tools/ai/ingest.py <dir> <name> <aspect W:H> <download-file>
Trims 3% off the bottom/right edges (where the Gemini sparkle watermark sits), center-crops to the aspect and saves
generated/<dir>/<name>.png. The download is COPIED (not moved) to .playwright-mcp/dl-archive/. The file must be given
explicitly (ingest_batch.sh picks files by the batch marker)."""
import sys,os,subprocess,shutil
from common import ROOT,SCRATCH,die
if len(sys.argv)!=5: die('usage: ingest.py <dir> <name> <aspect W:H> <download-file>')
d,n,asp,src=sys.argv[1:5]
if not os.path.isfile(src): die(f'no such file: {src}')
w,h=map(int,subprocess.check_output(['magick','identify','-format','%w %h',src]).split())
cw,ch=int(w*.97),int(h*.97)
aw,ah=map(int,asp.split(':'))
if cw*ah>ch*aw: cw=ch*aw//ah
else: ch=cw*ah//aw
x,y=(int(w*.97)-cw)//2,(int(h*.97)-ch)//2
out=f'{ROOT}/assets/src/ai/generated/{d}/{n}.png'
os.makedirs(os.path.dirname(out),exist_ok=True)
subprocess.run(['magick',src,'-crop',f'{cw}x{ch}+{x}+{y}','+repage',out],check=True)
os.makedirs(f'{SCRATCH}dl-archive',exist_ok=True)
shutil.copy2(src,f'{SCRATCH}dl-archive/{d}__{n}__'+os.path.basename(src))
print(out,cw,ch)
