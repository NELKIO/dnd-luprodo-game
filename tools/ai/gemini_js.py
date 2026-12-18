"""python3 tools/ai/gemini_js.py <dir/name | icons_grid/grid-NN> ...
Writes .playwright-mcp/run.js, a Playwright snippet for the MCP tool browser_run_code_unsafe(filename=...). For each key it
opens a new Gemini chat, sends "Create an image: <prompt>", waits for the image and clicks Download (the file lands in
~/Downloads). It also touches the batch marker .playwright-mcp/batch.marker; pass that marker to ingest_batch.sh /
slice_batch.sh afterwards. Run only ONE batch between marker and ingest (names are paired with files in order).

Env: EXTRA='text'            appended to every prompt (regeneration correction)
     GEMINI_ACCOUNT_INDEX=0  the /u/<n>/ index of the signed-in Google account (default 0)
     GEMINI_TIMEOUT_MS=170000, GEMINI_DL_WAIT_MS=7000

The UI selectors below assume the RUSSIAN Gemini UI. They are the only place to change for another locale.
The script returns {key: 'ok' | 'FAIL ...'}; check it, a FAIL leaves no download."""
import sys,json,os
from common import ROOT,PROMPTS,SCRATCH,MARKER,load_json,die

SELECTORS={
  'prompt_box':'Введите запрос для Gemini',   # textbox accessible name
  'image':'img.image.loaded',                  # generated image (CSS)
  'more_button':'Другие варианты',             # "more options" button on the image
  'download_item':'Скачать',                   # menu item
}
if len(sys.argv)<2: die('usage: gemini_js.py <dir/name | icons_grid/grid-NN> ...')
idx=os.environ.get('GEMINI_ACCOUNT_INDEX','0')
if not idx.isdigit(): die('GEMINI_ACCOUNT_INDEX must be an integer')
cfg={'url':f'https://gemini.google.com/u/{idx}/app','sel':SELECTORS,
     'timeout':int(os.environ.get('GEMINI_TIMEOUT_MS','170000')),'dlwait':int(os.environ.get('GEMINI_DL_WAIT_MS','7000'))}
q={f"{j['dir']}/{j['name']}":j['prompt'] for j in load_json(PROMPTS+'queue.json')}
q.update({'icons_grid/'+j['name']:j['prompt'] for j in load_json(PROMPTS+'grids.json')})
extra=os.environ.get('EXTRA','')
missing=[k for k in sys.argv[1:] if k not in q]
if missing: die(f'not in queue.json/grids.json: {missing}')
jobs={k:'Create an image: '+q[k]+(' '+extra if extra else '') for k in sys.argv[1:]}
js="""async (page) => {
  const CFG = %s;
  const jobs = %s;
  const out = {};
  for (const k of Object.keys(jobs)) {
    try {
      await page.goto(CFG.url);
      const tb = page.getByRole('textbox', { name: CFG.sel.prompt_box });
      await tb.fill(jobs[k]);
      await tb.press('Enter');
      const img = page.locator(CFG.sel.image).first();
      await img.waitFor({ timeout: CFG.timeout });
      await img.hover();
      await page.getByRole('button', { name: CFG.sel.more_button, exact: true }).last().click();
      await page.getByRole('menuitem', { name: CFG.sel.download_item }).click();
      await page.waitForTimeout(CFG.dlwait);
      out[k] = 'ok';
    } catch (e) { out[k] = 'FAIL ' + String(e).slice(0, 160); }
  }
  return out;
}""" % (json.dumps(cfg,ensure_ascii=False),json.dumps(jobs,ensure_ascii=False))
os.makedirs(SCRATCH,exist_ok=True)
with open(SCRATCH+'run.js','w',encoding='utf-8') as f: f.write(js)
open(MARKER,'w').close(); os.utime(MARKER)   # batch-start marker
print(f'wrote {SCRATCH}run.js ({len(jobs)} job(s)); marker {MARKER}')
