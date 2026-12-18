"""python3 tools/ai/gemini_js.py <dir/name> ... -> .playwright-mcp/run.js, a Playwright snippet for browser_run_code_unsafe(filename=...)
that generates each image in a new Gemini chat and clicks download (file lands in ~/Downloads; ingest in the same order).
Optional env EXTRA='text' appends a correction to every prompt (for regenerations)."""
import sys,json,os
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
q={f"{j['dir']}/{j['name']}":j['prompt'] for j in json.load(open(f'{ROOT}/assets/src/ai/prompts/queue.json'))}
extra=os.environ.get('EXTRA','')
g={'icons_grid/'+j['name']:j['prompt'] for j in json.load(open(f'{ROOT}/assets/src/ai/prompts/grids.json'))}
q.update(g)
jobs={k:'Create an image: '+q[k]+(' '+extra if extra else '') for k in sys.argv[1:]}
js="""async (page) => {
  const jobs = %s;
  const out = {};
  for (const k of Object.keys(jobs)) {
    try {
      await page.goto('https://gemini.google.com/u/5/app');
      const tb = page.getByRole('textbox', { name: 'Введите запрос для Gemini' });
      await tb.fill(jobs[k]);
      await tb.press('Enter');
      const img = page.locator('img.image.loaded').first();
      await img.waitFor({ timeout: 170000 });
      await img.hover();
      await page.getByRole('button', { name: 'Другие варианты', exact: true }).last().click();
      await page.getByRole('menuitem', { name: 'Скачать' }).click();
      await page.waitForTimeout(7000);
      out[k] = 'ok';
    } catch (e) { out[k] = 'FAIL ' + String(e).slice(0, 120); }
  }
  return out;
}""" % json.dumps(jobs,ensure_ascii=False)
os.makedirs(f'{ROOT}/.playwright-mcp/dl',exist_ok=True)
open(f'{ROOT}/.playwright-mcp/run.js','w').write(js)
