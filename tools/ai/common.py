"""Shared helpers for tools/ai (stdlib only)."""
import os,json,glob,hashlib,sys,tempfile

ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PROMPTS=f'{ROOT}/assets/src/ai/prompts/'
GENERATED=f'{ROOT}/assets/src/ai/generated/'
SCRATCH=f'{ROOT}/.playwright-mcp/'            # gitignored scratch: previews, run.js, marker, download archive
MARKER=f'{SCRATCH}batch.marker'
DOWNLOADS=os.environ.get('AI_DOWNLOADS',os.path.expanduser('~/Downloads'))
DL_PATTERN='Gemini_Generated_Image_*'          # Gemini's download file name pattern

def die(msg,code=1):
    print('ERROR: '+msg,file=sys.stderr); sys.exit(code)

def load_json(path):
    with open(path,encoding='utf-8') as f: return json.load(f)

def write_atomic(path,text):
    """Write text to a temp file in the same dir, then rename over the target."""
    d=os.path.dirname(path); os.makedirs(d,exist_ok=True)
    fd,tmp=tempfile.mkstemp(dir=d,prefix='.tmp-')
    try:
        with os.fdopen(fd,'w',encoding='utf-8') as f: f.write(text)
        os.replace(tmp,path)
    except BaseException:
        if os.path.exists(tmp): os.unlink(tmp)
        raise

def dump_json(path,obj):
    write_atomic(path,json.dumps(obj,ensure_ascii=False,indent=1)+'\n')

def sha256(path):
    h=hashlib.sha256()
    with open(path,'rb') as f:
        for b in iter(lambda:f.read(1<<20),b''): h.update(b)
    return h.hexdigest()

def downloads_since(marker,expected=None):
    """Gemini downloads newer than the marker file, oldest first. Aborts on a missing marker or a count mismatch."""
    if not marker or not os.path.exists(marker): die(f'batch marker not found: {marker!r} (gemini_js.py / batch_start.sh create it)')
    t=os.path.getmtime(marker)
    files=sorted((p for p in glob.glob(os.path.join(DOWNLOADS,DL_PATTERN)) if os.path.getmtime(p)>t),key=os.path.getmtime)
    if expected is not None and len(files)!=expected:
        die(f'expected {expected} downloads newer than {marker}, found {len(files)}: {files}. Nothing was touched.')
    return files
