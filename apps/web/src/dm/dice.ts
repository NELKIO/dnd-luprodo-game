export const sides = [4, 6, 8, 10, 12, 20, 100] as const;
export type DiceRoll = { formula: string; dice: number[]; kept: number; total: number };

function parse(input: string) {
  if (input.length > 40) return null;
  const formula = input.toLowerCase().replace(/\s/g, '').replace('−', '-');
  const match = /^(\d{0,2})d(4|6|8|10|12|20|100)(kh1|kl1)?([+-]\d{1,4})?$/.exec(formula);
  if (!match) return null;
  const count = Number(match[1] || 1);
  if (count < 1 || count > 50) return null;
  return { formula, count, size: Number(match[2]), keep: match[3], mod: Number(match[4] ?? 0) };
}

/** Rebuild the public value from primitive, range-checked faces, never from a history entry. */
export function sanitizeDice(input: unknown, faces: unknown): DiceRoll | null {
  const spec = typeof input === 'string' && parse(input);
  if (!spec || !Array.isArray(faces) || faces.length !== spec.count) return null;
  const dice: number[] = [];
  for (const n of faces) {
    if (!Number.isInteger(n) || n < 1 || n > spec.size) return null;
    dice.push(n);
  }
  const kept =
    spec.keep === 'kh1' ? Math.max(...dice) : spec.keep === 'kl1' ? Math.min(...dice) : dice.reduce((a, b) => a + b, 0);
  return { formula: spec.formula, dice, kept, total: kept + spec.mod };
}

export function rollFormula(input: string, die = (size: number) => 1 + Math.floor(Math.random() * size)) {
  const spec = parse(input);
  return spec
    ? sanitizeDice(
        spec.formula,
        Array.from({ length: spec.count }, () => die(spec.size)),
      )
    : null;
}

export function recordRoll<T>(history: readonly T[], roll: T) {
  return [roll, ...history].slice(0, 20);
}
