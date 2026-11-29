import { describe, expect, it } from 'vitest';
import { bowlerCorrection, correctBowler } from '../scoring';
import { Game, makeMatch } from './helpers';

const bowl = (g: Game, id: string) => g.inn.bowlers.find((b) => b.playerId === id);

function fix(g: Game, id: string) {
  const res = correctBowler(g.match, id, 999);
  if ('error' in res) return res.error;
  g.match = res.match;
  return null;
}

describe('correcting the bowler', () => {
  it('moves the balls of the first over to the right bowler', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').balls(1, 0, 4);
    expect(fix(g, 'b2')).toBeNull();
    expect(g.inn.bowlerId).toBe('b2');
    expect(bowl(g, 'b2')?.legalBalls).toBe(3);
    expect(bowl(g, 'b2')?.runsConceded).toBe(5);
    expect(bowl(g, 'b1')).toBeUndefined();
    expect(g.inn.overs[0].bowlerId).toBe('b2');
    expect(g.inn.runs).toBe(5);
  });

  it('works mid-innings, and keeps the no-consecutive-overs rule', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').balls(0, 0, 0, 0, 0, 0);
    g.bowler('b2').balls(1, 1);
    // b1 bowled the previous over, so b1 can't be named for this one
    expect(bowlerCorrection(g.match)!.options.find((o) => o.playerId === 'b1')?.blocked).toBe(
      'previousOver',
    );
    expect(fix(g, 'b1')).toBe('bowlerNotEligible');
    expect(fix(g, 'b3')).toBeNull();
    expect(bowl(g, 'b3')?.legalBalls).toBe(2);
    expect(bowl(g, 'b2')).toBeUndefined();
    expect(bowl(g, 'b1')?.maidens).toBe(1);
  });

  it('corrects the over just finished while the next bowler is being chosen', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').balls(0, 0, 0, 0, 0, 0);
    expect(g.state.phase).toBe('needBowler');
    expect(fix(g, 'b4')).toBeNull();
    expect(bowl(g, 'b4')?.maidens).toBe(1);
    expect(g.inn.previousOverBowlerId).toBe('b4');
    // and b4 can't bowl the next over now
    expect(g.tryDo({ type: 'newBowler', bowlerId: 'b4' })).toBe('bowlerNotEligible');
    g.bowler('b1');
  });

  it('after a mid-over change, corrects only the replacement', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').balls(0, 0);
    g.bowler('b2').balls(2);
    expect(fix(g, 'b1')).toBe('notInTeam'); // the bowler being replaced isn't offered
    expect(fix(g, 'b3')).toBeNull();
    expect(bowl(g, 'b1')?.legalBalls).toBe(2);
    expect(bowl(g, 'b3')?.legalBalls).toBe(1);
  });

  it('does nothing on a finished match or for the same bowler', () => {
    const g = new Game(makeMatch()).start('a1', 'a2', 'b1').ball(0);
    expect(fix(g, 'b1')).toBe('bowlerNotEligible');
    expect(fix(g, 'a3')).toBe('notInTeam');
    const locked = { ...g.match, finishedAt: 1 };
    expect(bowlerCorrection(locked)).toBeNull();
    expect(correctBowler(locked, 'b2', 2)).toEqual({ error: 'matchLocked' });
  });
});
