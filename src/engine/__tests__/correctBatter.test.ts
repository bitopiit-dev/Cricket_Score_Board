import { describe, expect, it } from 'vitest';
import { batterCorrection, correctBatter } from '../scoring';
import { Game, makeMatch } from './helpers';

const bat = (g: Game, id: string) => g.inn.batters.find((b) => b.playerId === id);

function fix(g: Game, from: string, to: string) {
  const res = correctBatter(g.match, from, to, 999);
  if ('error' in res) return res.error;
  g.match = res.match;
  return null;
}

describe('correcting a batter', () => {
  it('moves an opener’s runs and balls to the right player', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').balls(4, 1, 2);
    expect(fix(g, 'a1', 'a5')).toBeNull();
    expect(bat(g, 'a1')).toBeUndefined();
    expect(bat(g, 'a5')?.runs).toBe(5); // 4 then 1; the 2 was to a2
    expect(bat(g, 'a5')?.balls).toBe(2);
    expect(bat(g, 'a5')?.fours).toBe(1);
    expect(g.inn.strikerId).toBe('a2');
    expect(g.inn.nonStrikerId).toBe('a5');
    expect(g.inn.runs).toBe(7);
  });

  it('fixes a new batter, including how they got out', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').out('bowled').batter('a3');
    g.ball(2).out('caught');
    expect(fix(g, 'a3', 'a7')).toBeNull();
    expect(bat(g, 'a7')?.runs).toBe(2);
    expect(bat(g, 'a7')?.dismissal?.kind).toBe('caught');
    expect(g.state.phase).toBe('needBatter');
    // a3 has not batted now, so they can still come in
    expect(batterCorrection(g.match)!.options).toContain('a3');
    g.batter('a3');
  });

  it('fixes the non-striker run out', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1');
    g.ball(0, { wicket: { kind: 'runOut', batterId: 'a2' } }).batter('a3');
    expect(fix(g, 'a2', 'a9')).toBeNull();
    expect(bat(g, 'a9')?.dismissal?.kind).toBe('runOut');
    expect(bat(g, 'a1')?.dismissal).toBeFalsy();
  });

  it('only names a player who has not batted, from the batting side', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').ball(1);
    expect(fix(g, 'a1', 'a2')).toBe('batterNotAvailable');
    expect(fix(g, 'a1', 'b5')).toBe('batterNotAvailable');
    expect(fix(g, 'a4', 'a5')).toBe('batterNotAtCrease');
    const locked = { ...g.match, finishedAt: 1 };
    expect(batterCorrection(locked)).toBeNull();
  });

  it('leaves the first innings alone when fixing the second', () => {
    const g = new Game(makeMatch(11, { overs: 1 })).start('a1', 'a2', 'b1').balls(1, 1, 1, 1, 1, 1);
    expect(g.state.phase).toBe('inningsBreak');
    g.start('b1', 'b2', 'a1').ball(2);
    expect(fix(g, 'b1', 'b6')).toBeNull();
    expect(g.state.innings[0].batters.map((b) => b.playerId).sort()).toEqual(['a1', 'a2']);
    expect(bat(g, 'b6')?.runs).toBe(2);
  });
});
