import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createMockSession, createSession } from '@luprodo/game';
import type { GameEvent } from '@luprodo/rules';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { fieldTelegraphs } from '../src/fieldTelegraphs';
import { createPresenter, type PresentApi } from '../src/present';
import { meteorPreview } from '../src/scene3d';
import { AnimeCombat } from '../src/vfx/animeCombat';
import { createAuras } from '../src/vfx/buff';
import { HIGH_SPELLS } from '../src/vfx/highSpells';
import { createParticleSystem } from '../src/vfx/particles';
import { OATH_AVATARS, WAVE4B_CAPSTONES } from '../src/vfx/wave4bCapstones';

const sheet = [
  'boonOfCombatProwess',
  'boonOfDimensionalTravel',
  'boonOfEnergyResistance',
  'boonOfFate',
  'boonOfFortitude',
  'boonOfIrresistibleOffense',
  'boonOfRecovery',
  'boonOfSkill',
  'boonOfSpeed',
  'boonOfSpellRecall',
  'boonOfTheNightSpirit',
  'boonOfTruesight',
  'wordsOfCreation',
  'archdruid',
  'arcaneApotheosis',
  'eldritchMaster',
];
const aliases = [
  'primalChampion',
  'bodyAndMind',
  'threeExtraAttacks',
  'foeSlayer',
  'strokeOfLuck',
  'signatureSpells',
  'greaterDivineIntervention',
  'holyNimbus',
  'livingLegend',
  'elderChampion',
  'avengingAngel',
  'boonDimensionalStep',
  'boonRecoverVitality',
  'boonEscapeArtist',
  'boonNightSpiritVeil',
  'boonEnergyRedirect',
  'energyRedirection',
  'boonFateTwist',
];
const actions = [...sheet, ...aliases];
const oathSpells = ['commune', 'legendLore', 'communeWithNature', 'scrying', 'treeStride', 'yolandesRegalPresence'];
const secondaryActions = [
  'natureMagician',
  'restoreWildShape',
  'elderMagic',
  'end_elderChampion',
  'end_avengingAngel',
  'nimbusWard',
  'unerringStrike',
  'legendaryResolve',
];
const signatures = [...actions, ...oathSpells, ...secondaryActions];
const from = new THREE.Vector3(-3, 1.05, 2);
const at = new THREE.Vector3(2, 1.05, -1);
const other = at.clone().add(new THREE.Vector3(3, 0, 0));
const bad = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, Number.NaN);
const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 8, 3);
camera.lookAt(at);

it('resolves all L19–20 keys without an index and delivers 16 square VP8 keyframes', async () => {
  const modulePath = new URL('../../ui/src/art.tsx', import.meta.url).href;
  const { createArt } = await import(modulePath);
  const art = createArt({}, '/assets', 'painted');
  const decode = spawnSync('dwebp', ['-version']).status === 0;
  for (const id of actions) {
    const path = art.icon(id);
    expect(path, id).toMatch(/^\/assets\/icons\/\w+\.webp$/);
    expect(art.icon(id.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`))).toBe(path);
    const bytes = readFileSync(new URL(`../../../apps/web/public${path}`, import.meta.url));
    expect(bytes.toString('ascii', 0, 4)).toBe('RIFF');
    expect(bytes.readUInt32LE(4) + 8).toBe(bytes.length);
    expect(bytes.toString('ascii', 8, 12)).toBe('WEBP');
    if (!sheet.includes(id)) continue;
    expect(path).toBe(`/assets/icons/${id}.webp`);
    expect(bytes.toString('ascii', 12, 16)).toBe('VP8 ');
    expect(bytes.readUInt32LE(16) + 20).toBe(bytes.length);
    expect(bytes.toString('hex', 23, 26)).toBe('9d012a');
    expect([bytes.readUInt16LE(26), bytes.readUInt16LE(28)]).toEqual([250, 250]);
    // CI without libwebp still checks the RIFF, VP8 length and keyframe header above.
    if (decode) {
      const image = spawnSync('dwebp', ['-quiet', '-ppm', '-o', '-', '--', '-'], { input: bytes });
      expect(image.status, `${id}: ${image.stderr}`).toBe(0);
      expect(image.stdout.length).toBeGreaterThan(250 * 250 * 3);
    }
  }
});

it('B16: language changes replace the actual round bitmap, not just its name', () => {
  const session = createSession({ checkpoint: 'combat', autoAi: false });
  const root = new THREE.Group();
  const documentElement = { lang: 'ru' };
  vi.stubGlobal('document', { documentElement });
  const field = fieldTelegraphs(root, session);
  try {
    field.sync([
      { id: 'a', kind: 'storm', action: 'stormBolt', pattern: 'stormBolt', at, anchor: 'rod1', dueRound: 7 },
    ]);
    const label = root.getObjectByName('field:round') as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const atlas = () => label.material.uniforms.atlas?.value as THREE.DataTexture;
    const glyph = () => {
      const { data, width } = atlas().image;
      expect.assert(data);
      return Array.from({ length: 7 }, (_, y) => {
        const start = (8 - y) * width + 2;
        return Array.from(data.slice(start, start + 4)).reduce((acc, px) => acc * 2 + Number(px > 0), 0);
      });
    };
    const disposed = vi.fn();
    atlas().addEventListener('dispose', disposed);
    expect(label.userData.names).toEqual(['Р7 · 20']);
    expect(glyph()).toEqual([14, 9, 9, 14, 8, 8, 8]);
    documentElement.lang = 'en';
    field.update(1 / 60);
    expect(disposed).toHaveBeenCalledOnce();
    expect(label.userData.names).toEqual(['R7 · 20']);
    expect(glyph()).toEqual([14, 9, 9, 14, 12, 10, 9]);
    const en = atlas();
    field.update(1 / 60);
    expect(atlas()).toBe(en);
  } finally {
    field.dispose();
    vi.unstubAllGlobals();
    session.dispose();
  }
});

function audit(root: THREE.Group) {
  const resources = new Map<THREE.BufferGeometry | THREE.Material, number>();
  const meshes = root.children.filter(
    (m): m is THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> => m instanceof THREE.Mesh,
  );
  expect(meshes.length).toBeGreaterThan(0);
  for (const { geometry, material } of meshes) {
    expect(geometry.getAttribute('position').count).toBeGreaterThan(0);
    for (const attr of Object.values(geometry.attributes)) expect(attr.array.every(Number.isFinite)).toBe(true);
    expect(material.depthWrite).toBe(false);
    for (const r of [geometry, material]) {
      if (resources.has(r)) continue;
      resources.set(r, 0);
      r.addEventListener('dispose', () => resources.set(r, (resources.get(r) ?? 0) + 1));
    }
  }
  function finite() {
    root.updateMatrixWorld(true);
    for (const m of meshes) {
      expect(m.matrixWorld.elements.every(Number.isFinite), m.name).toBe(true);
      expect(m.material.opacity >= 0 && m.material.opacity <= 1, m.name).toBe(true);
    }
  }
  function clean() {
    expect(root.children).toHaveLength(0);
    for (const [r, count] of resources) expect(count, r.type).toBe(1);
  }
  return { finite, clean, meshes };
}

describe('Wave 4B on the real particle clock', () => {
  it.each(signatures)('%s: bounded batches, finite movement, expiry and cancellation', (action) => {
    expect(HIGH_SPELLS.has(action) && WAVE4B_CAPSTONES.has(action)).toBe(true);
    for (const cancel of [false, true]) {
      const fx = new AnimeCombat();
      fx.highSpell({ action, from: bad, at });
      fx.highSpell({ action, from, at: bad });
      expect(fx.vfxGroup.children).toHaveLength(0);
      fx.highSpell({ action, from, at, speed: cancel ? Number.NaN : 2, targets: [bad, at, other] });
      const { finite, clean, meshes } = audit(fx.vfxGroup);
      expect(meshes.length).toBeLessThanOrEqual(5);
      expect(meshes.every((m) => m.name.startsWith(`vfx:${action}:`))).toBe(true);
      if (action === 'eldritchMaster') expect(meshes.filter((m) => m.name.includes(':orb:'))).toHaveLength(4);
      if (action === 'wordsOfCreation') expect(meshes.some((m) => m.name.endsWith(':harmony'))).toBe(true);
      finite();
      const initial = meshes.map((m) => m.matrixWorld.clone());
      for (let frame = 0; frame < (cancel ? 6 : 48); frame++) {
        fx.tick(1 / 60, camera);
        finite();
        if (frame === 5) expect(meshes.some((m, i) => m.visible && !initial[i]?.equals(m.matrixWorld))).toBe(true);
      }
      if (cancel) fx.cancel();
      expect(fx.vfxGroup.children).toHaveLength(0);
      fx.dispose();
      fx.dispose();
      clean();
    }
  });

  it('does not tether an out-of-range secondary target', () => {
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'wordsOfCreation', from, at, targets: [at, other.clone().addScalar(0.01)] });
    expect(fx.vfxGroup.getObjectByName('vfx:wordsOfCreation:harmony')).toBeUndefined();
    fx.dispose();
  });

  it.each([...OATH_AVATARS])('%s: persistent character aura follows, deduplicates and tears down', (id) => {
    const particles = createParticleSystem();
    const auras = createAuras(particles);
    const root = new THREE.Group();
    const key = `hero:${id}`;
    auras.add(key, id, root, 1.8);
    auras.add(key, id, root, 1.8);
    const { meshes, finite, clean } = audit(root);
    expect(meshes).toHaveLength(2);
    const ring = root.getObjectByName(`vfx:${id}:perimeter`) as THREE.Mesh<THREE.RingGeometry>;
    if (id === 'holyNimbus') expect(ring.geometry.parameters.outerRadius).toBe(9);
    const crest = root.getObjectByName(`vfx:${id}:aura`);
    const y = crest?.position.y;
    root.position.copy(at);
    auras.update(0.38);
    finite();
    expect(crest?.position.y).not.toBe(y);
    auras.remove(key);
    auras.clear();
    particles.dispose();
    clean();
  });

  it.each([1, 2, 3, 4])('stages exactly %i declared meteor impacts with no early eruptions', (count) => {
    const centers = Array.from({ length: count }, (_, i) => new THREE.Vector3(i * 11, i * 0.6, 8 - i));
    const fx = new AnimeCombat();
    fx.highSpell({ action: 'meteorSwarm', from, at, centers });
    const { meshes, clean, finite } = audit(fx.vfxGroup);
    const bursts = meshes.filter((m) => m.name.includes(':eruption:'));
    expect(bursts.map((m) => m.position)).toEqual(centers);
    expect(bursts.some((m) => m.visible)).toBe(false);
    for (let i = 0; i < count; i++) {
      fx.tick(i === 0 ? 0.4 : 0.06, camera);
      finite();
      expect(bursts.filter((m) => m.visible).length).toBe(i + 1);
      expect(meshes.filter((m) => m.name.includes(':shock:') && m.visible).length).toBe(i + 1);
    }
    fx.dispose();
    clean();
  });
});

it('previews previous picks alongside the hovered meteor without mutating the input overlay', () => {
  const overlay: Parameters<typeof meteorPreview>[0] = {
    selection: [],
    highlights: [],
    markers: [],
    rangeRings: [{ center: from, radius: 25, kind: 'action' }],
    aoe: { shape: 'sphere', origin: at, size: 12, valid: true, affected: [] },
  };
  expect(meteorPreview(overlay)).toBe(overlay);
  const preview = meteorPreview(overlay, [at, from, other, bad]);
  expect(preview.aoes?.map((a) => a.origin)).toEqual([from, other, at]);
  expect(preview.rangeRings).toBe(overlay.rangeRings);
  expect(meteorPreview(preview, [from])).toBe(preview);
  expect(overlay.aoes).toBeUndefined();
});

it('dispatches declarations, reactions, natural 20s and staggered AoE contacts via the presenter', async () => {
  const session = createMockSession('combat');
  const particles = createParticleSystem();
  const auras = createAuras(particles);
  const actor = 'kairen';
  const hero = session.getState().entities[actor];
  expect.assert(hero);
  hero.epicBoonIds = ['boonOfIrresistibleOffense'];
  hero.features.push('wordsOfCreation', 'eldritchMaster');
  const noop = () => {};
  const centers = Array.from({ length: 4 }, (_, i) => new THREE.Vector3(i * 6, 0, 4));
  const flashes: number[] = [];
  const contacts: [string, number][] = [];
  const api: PresentApi = {
    session,
    particles,
    auras,
    character: () => undefined,
    prop: () => undefined,
    point: (id, where) =>
      (centers[Number(id)] ?? (id === actor ? from : id === 'other' ? other : at))
        .clone()
        .setY(where === 'feet' ? 0 : 1.05),
    projectiles: { group: new THREE.Group(), fire: async () => {}, update: noop, dispose: noop },
    surfaces: { create: noop, change: noop, remove: async () => {} },
    faceToward: noop,
    setVisible: noop,
    refreshEquipment: noop,
    shake: noop,
    focus: noop,
    wait: async () => {},
    flash: (p, color) => {
      if (color === '#ff8129') flashes.push(p.x);
    },
  };
  const presenter = createPresenter(
    api,
    {},
    {
      followTurns: false,
      speed: 1,
      onImpact(events) {
        for (const e of events) if (e.t === 'damage') contacts.push([e.target, flashes.length]);
      },
    },
  );
  const group = particles.combat?.vfxGroup;
  expect.assert(group);
  const seen = (action: string) => group.children.some((m) => m.name.startsWith(`vfx:${action}:`));
  let seq = 0;
  try {
    for (const action of signatures) {
      await presenter.present([
        { t: 'actionDeclared', seq: ++seq, actor, action, targets: { entities: ['target', 'other'] } },
      ]);
      expect(seen(action), action).toBe(true);
      presenter.cancel();
      expect(group.children).toHaveLength(0);
    }
    await presenter.present([{ t: 'reactionUsed', seq: ++seq, who: actor, reaction: 'boonFateTwist' }]);
    expect(seen('boonFateTwist')).toBe(true);
    await presenter.present([
      { t: 'reactionUsed', seq: ++seq, who: actor, reaction: 'energyRedirection', target: 'other' },
    ]);
    const beam = group.getObjectByName('vfx:energyRedirection:counterBeam') as THREE.Mesh;
    const pos = beam.geometry.getAttribute('position');
    const tip = other.clone().sub(from);
    expect(
      Array.from({ length: pos.count }, (_, i) => new THREE.Vector3().fromBufferAttribute(pos, i)).some(
        (p) => p.distanceTo(tip) < 0.1,
      ),
    ).toBe(true);
    await presenter.present([
      { t: 'actionDeclared', seq: ++seq, actor, action: 'powerWordHeal', targets: { entities: ['target', 'other'] } },
    ]);
    expect(group.getObjectByName('vfx:wordsOfCreation:harmony')).toBeDefined();
    await presenter.present([{ t: 'actionDeclared', seq: ++seq, actor, action: 'magicalCunning', targets: {} }]);
    expect(seen('eldritchMaster')).toBe(true);
    for (const [kept, natural] of [
      [19, 19],
      [20, 7],
      [20, 20],
    ] as const) {
      await presenter.present([
        { t: 'actionDeclared', seq: ++seq, actor, action: 'meleeAttack', targets: { entities: ['target'] } },
        {
          t: 'roll',
          seq: ++seq,
          roll: {
            id: `r${seq}`,
            who: actor,
            against: 'target',
            kind: 'attack',
            mode: 'normal',
            d20: [natural],
            kept,
            total: kept + 5,
            mods: [],
            outcome: 'critSuccess',
          },
        },
      ]);
      expect(seen('boonOfIrresistibleOffense')).toBe(natural === 20);
    }
    presenter.cancel();
    const cast: GameEvent = {
      t: 'actionDeclared',
      seq: ++seq,
      actor,
      action: 'meteorSwarm',
      targets: { point: centers[0], points: centers.slice(1) },
    };
    const damage = [3, 0, 2, 1].map(
      (i): GameEvent => ({
        t: 'damage',
        seq: ++seq,
        target: String(i),
        source: actor,
        type: 'fire',
        amount: 9,
        crit: false,
        parts: [],
      }),
    );
    await presenter.present([cast, ...damage]);
    expect(flashes).toEqual([0, 6, 12, 18]);
    expect(contacts).toEqual([
      ['0', 1],
      ['1', 2],
      ['2', 3],
      ['3', 4],
    ]);
    presenter.cancel();
    expect(group.children).toHaveLength(0);
  } finally {
    presenter.cancel();
    auras.clear();
    particles.dispose();
    session.dispose?.();
  }
});
