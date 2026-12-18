"""
Pixelify Sans (OFL 1.1, без Reserved Font Name) не содержит кириллических «О» (U+041E) и «П» (U+041F).
Скрипт берёт полный шрифт из google/fonts, добавляет в cmap ссылки на совпадающие по форме глифы латинской «O»
и греческой «Π» и пересобирает кириллическое подмножество woff2 для UI-кита.
Запуск: python3 packages/ui/scripts/patch-pixelify.py (нужны fontTools и brotli).
"""
import pathlib
import tempfile
import urllib.request

from fontTools import subset
from fontTools.ttLib import TTFont

SRC = 'https://raw.githubusercontent.com/google/fonts/main/ofl/pixelifysans/PixelifySans%5Bwght%5D.ttf'
OUT = pathlib.Path(__file__).resolve().parents[3] / 'apps/web/public/assets/fonts/pixelify-sans/pixelify-sans-cyrillic.woff2'
CYRILLIC = [0x0301, *range(0x0400, 0x0460), 0x0490, 0x0491, 0x04B0, 0x04B1, 0x2116]

with tempfile.TemporaryDirectory() as tmp:
    ttf = pathlib.Path(tmp) / 'pixelify.ttf'
    urllib.request.urlretrieve(SRC, ttf)
    font = TTFont(ttf)
    for table in font['cmap'].tables:
        if table.isUnicode():
            table.cmap.setdefault(0x041E, 'O')
            table.cmap.setdefault(0x041F, 'Pi')
    patched = pathlib.Path(tmp) / 'patched.ttf'
    font.save(patched)
    opts = subset.Options()
    opts.flavor = 'woff2'
    opts.layout_features = ['*']
    sub = subset.Subsetter(opts)
    f2 = TTFont(patched)
    sub.populate(unicodes=CYRILLIC)
    sub.subset(f2)
    f2.flavor = 'woff2'
    f2.save(OUT)
    cmap = f2.getBestCmap()
    missing = [hex(u) for u in range(0x0410, 0x0450) if u not in cmap]
    print('written', OUT, 'missing:', missing or 'none')
