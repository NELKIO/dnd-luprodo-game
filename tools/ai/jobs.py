import json,os
ROOT=os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
C={
'kairen-irsan':"Kairen Irsan: human man 18, shoulder-length silver-white hair, grey eyes, pale, thin features; charcoal-grey Lower Court uniform with brass buttons and dark green piping as base layer, with a dark-navy house doublet with silver embroidery worn on top, white neck cravat with crest brooch",
'ilvera-tess':"Ilvera Tess: tiefling woman 19, deep dark burgundy-red skin (clearly red-brown wine colour, not pink, not purple), short backswept horns, amber eyes, black hair with a braid; charcoal-grey Lower Court uniform jacket with brass buttons and dark green piping, sleeves rolled up, leather vest, rust-colored scarf",
'tamir-vale':"Tamir Vale: human man 20, tan skin, short cropped hair, broad shoulders, kind brown eyes, a long pale diagonal scar across the chin and jawline, drawn as a bold light line, clearly visible at a glance; charcoal-grey Lower Court uniform with brass buttons and dark green piping as base layer, with a white chapel mantle with a blue wave on top, shell rosary",
'pim-okar':"Pim Okar: gnome man 24, small, red curly hair, round glasses on a chain, freckles; oversized charcoal-grey Lower Court uniform with brass buttons and dark green piping, too-long sleeves visibly hemmed up (NOT a navy or burgundy coat, no robe), satchel of books and chalk",
'horven-dol':"Magister Horven Dol: dwarf over 60, grey beard in two braids, eyepatch over one eye, heavy cloak, flask at belt; veteran duelist",
'corvin-gast':"Corvin Gast: tall man, old Upper Court uniform dyed black, scar across lips, rapier at hip",
'lissa-magpie':"Lissa Magpie: thin scout woman, hood, feathers in hair, long bow",
'bandit':"Bandit: ragged grey-black uniform (torn Lower Court uniform), cloth mask over lower face, holding a club and short sword",
'skeleton':"Skeleton guard: yellowed bones, rusty helmet and rusty bracers",
'wolf':"Wolf: large grey wolf, spiked iron collar",
}
NEG="No text, no letters, no watermark, no logo, no extra fingers, no modern items, no frame or border, no existing franchise characters."
PA="Square 1:1 oil painting portrait, chest-up, 3/4 view, dark textured background, dramatic rim light, muted palette, soft brushstrokes, realistic proportions, warm low evening light"
MA="Square 1:1 manhwa webtoon style portrait, chest-up, clean line art, cel shading in 2-3 tones, bright accent colors, expressive eyes, modern Korean webtoon aesthetic, simple soft gradient background"
ST="Manhwa webtoon style full-body standing character sprite, 2:3 vertical, clean line art, cel shading in 2-3 tones, bright accent colors, expressive eyes, modern Korean webtoon aesthetic, whole figure visible head to feet, centered, plain flat uniform light grey background with no shadows and no ground, game character standee"
jobs=[]
def J(d,n,p): jobs.append((d,n,p))
for k,v in C.items():
    if k!='kairen-irsan': J('portraits_painted',k,f"{PA}. {v}. {NEG}")
for k,v in C.items(): J('portraits_manhwa',k,f"{MA}. {v}. {NEG}")
for k in ['kairen-irsan','ilvera-tess','tamir-vale','pim-okar','corvin-gast','bandit','lissa-magpie','skeleton','wolf']:
    extra={'kairen-irsan':" with longsword and round shield with silver bell crossed out crest",'ilvera-tess':" with short sword and short bow",'tamir-vale':" with mace and shield",'pim-okar':" with staff topped by brass astrolabe",}.get(k,"")
    J('standees',k,f"{ST}. {C[k]}{extra}. {NEG}")
SC="Manhwa webtoon style comic panel, vertical 3:4, cinematic composition, clean line art, cel shading, vivid accent colors, modern Korean webtoon aesthetic, ochre limestone, dark green ivy, rust and brass, blue-violet sky, no speech bubbles. "
P=[
('panel-prologue-01',"A huge ancient bronze Great Bell hanging in fog in a stone courtyard, a tiny young boy with silver-white hair standing before it looking up, the bell is silent, cold blue mist"),
('panel-prologue-02',"Gates of a lower courtyard of a gothic academy, grey uniformed students with brass buttons and dark green trim in the foreground, above them on a balcony proud students in white and gold uniforms look down with contempt"),
('panel-prologue-03',"Close-up of an old dwarf examiner, grey beard in two braids, eyepatch, heavy cloak, smirking with a flask in hand, pointing toward the distance, confident and sly"),
('panel-prologue-04',"Four young students standing together at a ruined stone arch at sunset: all four wear the same charcoal-grey Lower Court school uniform with brass buttons and dark green piping (NOT leather armor, NOT plate armor): a silver-haired young man in a dark-navy doublet over the grey uniform with longsword and round shield, a deep burgundy-red-skinned horned tiefling girl with bow and rust scarf, a broad-shouldered kind tan man with a white chapel mantle with a blue wave and a mace, a small red-haired gnome in an oversized grey uniform with hemmed sleeves, round glasses and astrolabe staff; ivy, collapsed gallery, warm sunset light"),
('panel-prologue-05',"On a crumbling stone gallery above a courtyard, silhouettes of ragged masked figures in dark against orange sunset sky, a glint of light on an arrow tip, ominous"),
('panel-prologue-06',"Close-up of Corvin Gast, tall man in old white-and-gold academy uniform dyed black, scar across his lips, mocking smile, rapier raised, dramatic low-key lighting"),
]
for n,d in P: J('panels',n,f"{SC}{d}. {NEG}")
IC="Square 1:1 game icon, oil painting style, soft brushstrokes, muted palette, dramatic rim light, single subject centered on dark textured vignette background, readable at small size. "
A=[('attack-sword',"a longsword slash with light trail"),('second-wind',"a figure drawing a deep breath with glowing warm green-gold wind swirling around chest"),('action-surge',"a burst of golden lightning energy around a clenched fist"),('trip-attack',"a boot sweeping legs from under a figure, with a sword arc"),('precision-attack',"a sword tip aimed at a glowing target point"),('riposte',"two crossing swords parrying with a counter-thrust spark"),('sneak-attack',"a dagger striking from shadows with red glow"),('cunning-action',"a hooded rogue silhouette dashing through shadow with swirling smoke"),('steady-aim',"a drawn bow with arrow and a focused eye behind the sight"),('healing-word',"a glowing sound-wave of soft golden light from lips, healing sparkles"),('cure-wounds',"a hand with warm golden-green healing light closing a wound"),('bless',"a radiant halo of golden light over raised hands"),('guiding-bolt',"a bolt of white-gold radiant light streaking like a comet"),('spiritual-weapon',"a spectral glowing blue-white floating mace"),('sacred-flame',"a white-gold flame descending from above"),('fire-bolt',"a flaming orange bolt of fire flying"),('ray-of-frost',"a pale blue beam of ice and frost crystals"),('magic-missile',"three glowing violet-blue darts of magical force"),('burning-hands',"a hand fan of fire flames spreading from palms"),('grease',"a slick of shiny dark oily puddle with a slipping boot"),('shield-spell',"a translucent blue magical shield barrier glowing with runes"),('scorching-ray',"three fiery orange rays of heat converging"),('misty-step',"a figure dissolving into silvery blue mist with sparkles"),('dash',"a running boot with speed lines and dust")]
for n,d in A: J('icons','icon-'+n,f"{IC}{d}. {NEG}")
I=[('longsword',"a steel longsword with brass crossguard"),('shortsword',"a steel short sword with leather grip"),('mace',"an iron flanged mace with wooden handle"),('shortbow',"a wooden short bow with string"),('staff',"a wooden staff topped with a brass astrolabe"),('shield',"a round wooden shield with iron rim"),('mentor-shield',"a round shield with a silver bell crossed out crest, aged, blue and white"),('ring',"a gold ring with a small blue gem"),('potion-healing',"a glass flask of glowing red healing potion with cork"),('key',"an old iron key with brass tint"),('scroll',"a rolled parchment scroll with a red wax seal"),('pouch',"a leather coin pouch with coins spilling")]
for n,d in I: J('icons','icon-'+n,f"{IC}{d}. {NEG}")
out=os.path.join(ROOT,'assets/src/ai/prompts/queue.json')
json.dump([{'dir':d,'name':n,'prompt':p} for d,n,p in jobs],open(out,'w'),ensure_ascii=False,indent=1)
print(len(jobs),'jobs ->',out)
