"""python3 tools/ai/ingest.py <dir> <name> <aspect W:H> [download-file]
Takes the newest Gemini_Generated_Image* from ~/Downloads (or the given file), trims 3% off the bottom/right edges
(where the Gemini sparkle watermark sits), center-crops to the aspect, saves PNG to generated/<dir>/<name>.png and
moves the original into .playwright-mcp/dl-archive/."""
import sys,os,glob,subprocess,shutil
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
d,n,asp=sys.argv[1:4]
src=sys.argv[4] if len(sys.argv)>4 else max(glob.glob(os.path.expanduser('~/Downloads/Gemini_Generated_Image*')),key=os.path.getmtime)
w,h=map(int,subprocess.check_output(['magick','identify','-format','%w %h',src]).split())
cw,ch=int(w*.97),int(h*.97)
aw,ah=map(int,asp.split(':'))
if cw*ah>ch*aw: cw=ch*aw//ah
else: ch=cw*ah//aw
x,y=(int(w*.97)-cw)//2,(int(h*.97)-ch)//2
out=f'{ROOT}/assets/src/ai/generated/{d}/{n}.png'
os.makedirs(os.path.dirname(out),exist_ok=True)
subprocess.run(['magick',src,'-crop',f'{cw}x{ch}+{x}+{y}','+repage',out],check=True)
arc=f'{ROOT}/.playwright-mcp/dl-archive'; os.makedirs(arc,exist_ok=True)
shutil.move(src,f'{arc}/{d}__{n}__'+os.path.basename(src))
print(out,cw,ch)
