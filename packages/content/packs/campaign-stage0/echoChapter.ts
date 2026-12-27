import type { MapDef, ScenarioDef } from '@luprodo/rules';
import { ORIGINAL, type WithProvenance } from '../../src/pack';
import en from './echo.en.json';
import ru from './echo.ru.json';
import { ECHO_DIALOGUES } from './echoDialogues';
import { ECHO_CREATURES } from './echoParty';
import { eclipseForge } from './maps/eclipseForge';
import { floodedArchive } from './maps/floodedArchive';
import { skyOrrery } from './maps/skyOrrery';

export { ECHO_CREATURES, ECHO_DIALOGUES, en as ECHO_LOC_EN, ru as ECHO_LOC_RU };

// Keep the simulator's geometry immutable. The pack can register these maps directly.
function dated(map: MapDef, level: number): WithProvenance<MapDef> {
  return {
    ...map,
    ...ORIGINAL,
    spawns: map.spawns.map((s) =>
      s.faction === 'party' ? { ...s, entityTemplate: `echo${level}_${s.entityTemplate.replace(/^echo\d+_/, '')}` } : s,
    ),
  };
}
export const ECHO_MAPS = [dated(floodedArchive, 9), dated(skyOrrery, 12), dated(eclipseForge, 15)] as const;
function episode(
  id: string,
  map: MapDef,
  startDialogue: string,
  dialogues: string[],
  encounters: ScenarioDef['encounters'],
): WithProvenance<ScenarioDef> {
  return {
    ...ORIGINAL,
    id: `stage0-echo-${id}`,
    mapId: map.id,
    startDialogue,
    dialogues: [startDialogue, ...dialogues],
    encounters,
    party: map.spawns
      .filter((s) => s.faction === 'party')
      .map((s) => ({ spawnId: s.id, templateId: s.entityTemplate, controller: 'p1' })),
    npcs: map.spawns
      .filter((s) => s.faction !== 'party')
      .map((s) => ({ spawnId: s.id, templateId: s.entityTemplate, faction: s.faction })),
  };
}
const owner = 'teamB_1';
export const ECHO_SCENARIOS: WithProvenance<ScenarioDef>[] = [
  episode('archive', ECHO_MAPS[0], 'echoMail', ['echoArchiveCamp', 'echoArchiveCampSkip', 'echoCopper'], {
    inkWatch: {
      spawnIds: ['teamB_2'],
      field: { weather: 'fog' },
      afterVictory: { dialogue: 'echoArchiveCamp', camp: 'archive' },
    },
    boiler: { spawnIds: [owner], field: { weather: 'rain', owner }, afterVictory: { dialogue: 'echoCopper' } },
  }),
  episode('orrery', ECHO_MAPS[1], 'echoSky', ['echoRelay'], {
    meridian: { spawnIds: [owner], field: { weather: 'storm', owner }, afterVictory: { dialogue: 'echoRelay' } },
  }),
  episode('forge', ECHO_MAPS[2], 'echoPetals', ['echoForgeCamp', 'echoForgeCampSkip', 'echoStamp'], {
    anvil: {
      spawnIds: ['teamB_2'],
      field: { weather: 'sakura' },
      afterVictory: { dialogue: 'echoForgeCamp', camp: 'forge' },
    },
    imprint: { spawnIds: [owner], field: { weather: 'eclipse', owner }, afterVictory: { dialogue: 'echoStamp' } },
  }),
];
