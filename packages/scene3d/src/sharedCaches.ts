/**
 * Общие для всех сцен кэши модулей (перекрашенный атлас кита, текстуры персонажей, заготовки процедурного оружия):
 * счётчик владельцев. Сцена берёт кэши при создании и отпускает при `dispose`; освобождаются они, когда ушла
 * последняя сцена — две живые сцены (F9: новая создана до `dispose` старой, галерея) не ломают друг другу текстуры.
 */
import { resetDungeonAtlas } from './buildMap';
import { resetEquipmentProcs } from './characters/equipmentVisuals';
import { disposeCharacterTextures } from './characters/loadCharacter';

let users = 0;

/** Взять общие кэши; вернуть — вызвать результат (повторный вызов — без эффекта). */
export function retainSharedCaches(): () => void {
  users++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    users--;
    if (users === 0) {
      disposeCharacterTextures();
      resetDungeonAtlas();
      resetEquipmentProcs();
    }
  };
}

/** Сколько сцен держат кэши (тесты). */
export function sharedCacheUsers(): number {
  return users;
}
