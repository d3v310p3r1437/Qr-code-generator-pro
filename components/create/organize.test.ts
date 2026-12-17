import { describe, expect, it } from 'vitest';
import { EMPTY_ORGANIZE, organizeErrors, organizeFromRow, organizeInput } from './organize';

describe('organize form state', () => {
  it('turns what was typed into the request fields', () => {
    expect(organizeInput({ folder: '  1-р  салбар ', tags: 'Кафе, #зун, кафе' })).toEqual({ folder: '1-р салбар', tags: ['кафе', 'зун'] });
    expect(organizeInput(EMPTY_ORGANIZE)).toEqual({ folder: null, tags: [] });
  });

  it('reads a saved row back, including rows saved before folders existed', () => {
    expect(organizeFromRow({ folder: 'A', tags: ['x', 'y'] })).toEqual({ folder: 'A', tags: 'x, y' });
    expect(organizeFromRow({ folder: null, tags: undefined as never })).toEqual(EMPTY_ORGANIZE);
  });

  it('puts limit errors on the right box', () => {
    expect(organizeErrors({ folder: 'a'.repeat(61), tags: '' })).toHaveProperty('f-folder');
    expect(organizeErrors({ folder: '', tags: Array.from({ length: 11 }, (_, i) => `t${i}`).join(',') })).toHaveProperty('f-tags');
    expect(organizeErrors({ folder: 'A', tags: 'x' })).toEqual({});
  });
});
