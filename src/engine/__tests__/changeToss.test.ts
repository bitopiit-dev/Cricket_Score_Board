import { describe, expect, it } from 'vitest';
import { changeToss, deriveMatchState, tossChange } from '../scoring';
import { Game, makeMatch } from './helpers';

describe('changing the toss', () => {
  it('swaps the sides before the openers are chosen', () => {
    const m = makeMatch(); // A won and bats
    const res = changeToss(m, { winner: 0, decision: 'bowl' }, 5);
    expect('match' in res && res.match.toss).toEqual({ winner: 0, decision: 'bowl' });
    expect('match' in res && res.match.rev).toBe(1);
  });

  it('swaps the sides after the openers but before a ball, and asks for openers again', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1');
    expect(tossChange(g.match)!.canSwapSides).toBe(true);
    const res = changeToss(g.match, { winner: 1, decision: 'bat' }, 5);
    if (!('match' in res)) throw new Error(res.error);
    expect(res.match.events).toHaveLength(0);
    expect(deriveMatchState(res.match).phase).toBe('needOpeners');
    g.match = res.match;
    g.start('b1', 'b2', 'a1').ball(1);
    expect(g.inn.battingTeam).toBe(1);
  });

  it('after a ball, fixes who won the toss only if the same side still bats first', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').ball(4);
    expect(tossChange(g.match)!.canSwapSides).toBe(false);
    // A batting first either way: B won and chose to bowl
    const ok = changeToss(g.match, { winner: 1, decision: 'bowl' }, 5);
    if (!('match' in ok)) throw new Error(ok.error);
    expect(ok.match.events).toHaveLength(g.match.events.length);
    expect(deriveMatchState(ok.match).current!.runs).toBe(4);
    // B batting first: refused
    expect(changeToss(g.match, { winner: 1, decision: 'bat' }, 5)).toEqual({
      error: 'tossAfterPlay',
    });
  });

  it('refuses on a finished match', () => {
    const m = { ...makeMatch(), finishedAt: 1 };
    expect(tossChange(m)).toBeNull();
    expect(changeToss(m, { winner: 1, decision: 'bowl' }, 2)).toEqual({ error: 'matchLocked' });
  });
});
