/**
 * Сюжетный диалог в едином стиле Split-Side VN с разделёнными портретами и речевым пузырём
 * поверх живой 3D-сцены, с лентой главы из `buildIllustratedStoryboard`.
 */
import type { DialogueVM } from '@luprodo/game';
import { useSessionValue } from '../context';
import { useT } from '../i18n/useT';
import type { SlotProps } from '../types';
import { SplitDialogueStage } from './DialogueView';
import { buildIllustratedStoryboard, pickLang } from './illustratedDialogue';

export function IllustratedDialogueBody({ d }: { d: DialogueVM }) {
  const t = useT();
  const { chapter } = buildIllustratedStoryboard(d);
  return <SplitDialogueStage d={d} prefix="lp-story" chapter={chapter ? pickLang(chapter, t.lang) : undefined} />;
}

export function IllustratedDialogueView(_: SlotProps) {
  const d = useSessionValue((vm) => vm.dialogue());
  const rolling = useSessionValue((vm) => !!vm.pendingRoll());
  if (!d) return null;
  return (
    <div className={`lp-story-wrap lp-vn-wrap ${rolling ? 'is-behind' : ''}`} inert={rolling}>
      <IllustratedDialogueBody d={d} />
    </div>
  );
}
