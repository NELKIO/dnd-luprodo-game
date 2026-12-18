/**
 * Картинки по ключам ассетов с аккуратной заменой: нет арта — плитка с SVG-глифом или монограммой.
 */
import { useEffect, useRef, useState } from 'react';
import { useArt } from '../art';
import { Glyph, type GlyphName } from './Glyph';

const FALLBACK_GLYPH: Record<string, GlyphName> = {
  disengage: 'boot',
  dodge: 'swirl',
  help: 'hand',
  shove: 'push',
  hide: 'eye',
  'melee-attack': 'sword',
  'ranged-attack': 'bow',
  weapon: 'sword',
  armor: 'armor',
  shield: 'shield',
  consumable: 'potion',
  wondrous: 'ring',
  focus: 'amulet',
  key: 'lock',
  tool: 'gear',
  gear: 'bag',
  ammo: 'bow',
  treasure: 'coin',
  head: 'helm',
  cloak: 'cloak',
  body: 'armor',
  hands: 'glove',
  feet: 'boot',
  neck: 'amulet',
  ring1: 'ring',
  ring2: 'ring',
  mainHand: 'sword',
  offHand: 'shield',
  ranged: 'bow',
  status: 'status',
};

export function glyphFor(...keys: (string | undefined)[]): GlyphName | undefined {
  for (const k of keys) if (k && FALLBACK_GLYPH[k]) return FALLBACK_GLYPH[k];
  return undefined;
}

/**
 * Картинка «в пикселях» (раскладка pixel): уменьшается в canvas `px × px` с постеризацией и растягивается CSS
 * без сглаживания (`image-rendering: pixelated`).
 */
function PixelImg(props: { src: string; px: number; className: string; onError(): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const failed = useRef(props.onError);
  failed.current = props.onError;
  const { src, px } = props;
  useEffect(() => {
    const img = new Image();
    let live = true;
    img.onload = () => {
      const c = ref.current;
      const g = c?.getContext('2d');
      if (!live || !c || !g) return;
      g.imageSmoothingEnabled = true;
      g.clearRect(0, 0, px, px);
      g.drawImage(img, 0, 0, px, px);
      const data = g.getImageData(0, 0, px, px);
      const step = 255 / 7;
      for (let i = 0; i < data.data.length; i += 4) {
        for (let k = 0; k < 3; k++) data.data[i + k] = Math.round((data.data[i + k] ?? 0) / step) * step;
      }
      g.putImageData(data, 0, 0);
    };
    img.onerror = () => live && failed.current();
    img.src = src;
    return () => {
      live = false;
    };
  }, [src, px]);
  return <canvas ref={ref} className={`${props.className} is-pixel`} width={px} height={px} aria-hidden />;
}

/** Иконка действия, предмета или состояния. `kind` — запасной ключ для глифа (вид предмета, слот). */
export function ArtIcon(props: { icon?: string | undefined; kind?: string; label: string; className?: string }) {
  const art = useArt();
  const url = art.icon(props.icon);
  const [broken, setBroken] = useState(false);
  const cls = props.className ? `lp-icon ${props.className}` : 'lp-icon';
  if (url && !broken) {
    if (art.pixelate) return <PixelImg src={url} px={20} className={cls} onError={() => setBroken(true)} />;
    return <img className={cls} src={url} alt="" draggable={false} onError={() => setBroken(true)} />;
  }
  const g = glyphFor(props.icon, props.kind);
  return (
    <span className={`${cls} lp-icon--fallback`} aria-hidden>
      {g ? <Glyph name={g} /> : <span className="lp-monogram">{props.label.slice(0, 1)}</span>}
    </span>
  );
}

/** Портрет существа (стиль — из `ArtProvider`), иначе монограмма. */
export function PortraitImg(props: { portrait?: string | undefined; name: string; className?: string }) {
  const art = useArt();
  const url = art.portrait(props.portrait);
  const [broken, setBroken] = useState(false);
  const cls = props.className ? `lp-portrait-img ${props.className}` : 'lp-portrait-img';
  if (url && !broken) {
    if (art.pixelate) return <PixelImg src={url} px={36} className={cls} onError={() => setBroken(true)} />;
    return <img className={cls} src={url} alt="" draggable={false} onError={() => setBroken(true)} />;
  }
  return (
    <span className={`${cls} lp-portrait-img--fallback`} aria-hidden>
      <span className="lp-monogram">{props.name.slice(0, 1)}</span>
    </span>
  );
}
