import { describe, expect, it } from 'vitest';
import { FIXTURES, type Fixture } from '../../data/fixtures';
import { withMovedFinal } from '../remoteData';

/** The published list as Supabase still holds it: final on 22 December. */
function published(): Fixture[] {
  return structuredClone([...FIXTURES]).map((f) =>
    f.stage === 'final' ? { ...f, date: '2026-12-22' } : f,
  );
}

describe('withMovedFinal', () => {
  it('reads a published final on 22 December as 23 December 2026', () => {
    const final = withMovedFinal(published()).find((f) => f.stage === 'final')!;
    expect(final.date).toBe('2026-12-23');
    expect(final.time).toBe('12:00');
  });

  it('leaves every other fixture exactly as published', () => {
    const before = published();
    const after = withMovedFinal(before);
    expect(after.filter((f) => f.stage !== 'final')).toEqual(
      before.filter((f) => f.stage !== 'final'),
    );
  });

  it('does not pin the final: another date set by the admin stands', () => {
    const list = published().map((f) =>
      f.stage === 'final' ? { ...f, date: '2026-12-24' } : f,
    );
    expect(withMovedFinal(list).find((f) => f.stage === 'final')!.date).toBe('2026-12-24');
  });
});
