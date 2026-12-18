import { describe, expect, it } from 'vitest';
import * as rules from '../src/index';

describe('smoke', () => {
  it('пакет импортируется', () => {
    expect(rules).toBeTypeOf('object');
  });
});
