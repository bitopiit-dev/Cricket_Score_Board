import { describe, expect, it } from 'vitest';
import {
  FIXTURES,
  HOLIDAYS,
  fixtureById,
  isRestDay,
  migrateFixtureLink,
  todayInDhaka,
  tournamentDays,
  type Fixture,
  type Slot,
} from '../fixtures';
import { TOURNAMENT_TEAMS, findTeam } from '../teams';
import officialFixture from '../../../docs/fixture-bpl-2027.json';

interface RawFixture {
  match: number;
  date: string;
  time: string;
  teamA: string;
  teamB: string;
  stage: string;
}
const raw = officialFixture as RawFixture[];

const STAGE_NAME: Record<Fixture['stage'], string> = {
  groupA: 'Group A',
  groupB: 'Group B',
  superSix: 'Super Six',
  semi1: 'Semi-Final 1',
  semi2: 'Semi-Final 2',
  final: 'Final',
};
const ord = (n: number) => ['1st', '2nd', '3rd', '4th'][n - 1];
function slotText(s: Slot): string {
  switch (s.kind) {
    case 'team':
      return findTeam(s.teamId)!.name;
    case 'groupPos':
      return `Group ${s.group} – ${ord(s.pos)}`;
    case 'superSixPos':
      return `Super Six – ${ord(s.pos)}`;
    case 'winnerOf':
      return `Winner SF-${s.of.slice(-1)}`;
  }
}
const key = (a: string, b: string) => [a, b].sort().join(' | ');
const teamIds = (f: Fixture) =>
  [f.teamA, f.teamB].flatMap((s) => (s.kind === 'team' ? [s.teamId] : []));

describe('fixture data', () => {
  it('matches the official fixture file exactly', () => {
    expect(FIXTURES).toHaveLength(48);
    expect(
      FIXTURES.map((f) => ({
        match: f.no,
        date: f.date,
        time: f.time,
        teamA: slotText(f.teamA),
        teamB: slotText(f.teamB),
        stage: STAGE_NAME[f.stage],
      })),
    ).toEqual(raw);
  });

  it('is numbered 1–48 in date and time order', () => {
    expect(FIXTURES.map((f) => f.no)).toEqual(Array.from({ length: 48 }, (_, i) => i + 1));
    const stamps = FIXTURES.map((f) => `${f.date} ${f.time}`);
    expect([...stamps].sort()).toEqual(stamps);
  });

  it('each group plays a full round robin within the group', () => {
    for (const [stage, group] of [
      ['groupA', 'A'],
      ['groupB', 'B'],
    ] as const) {
      const ms = FIXTURES.filter((f) => f.stage === stage);
      expect(ms).toHaveLength(15);
      for (const m of ms) {
        for (const id of teamIds(m)) expect(findTeam(id)!.group, `match ${m.no}`).toBe(group);
      }
      expect(new Set(ms.map((m) => key(...(teamIds(m) as [string, string])))).size).toBe(15);
      const teams = TOURNAMENT_TEAMS.filter((t) => t.group === group).map((t) => t.id);
      for (const id of teams) expect(ms.filter((m) => teamIds(m).includes(id))).toHaveLength(5);
    }
  });

  it('the Super Six is a round robin of the top three from each group', () => {
    const ms = FIXTURES.filter((f) => f.stage === 'superSix');
    expect(ms).toHaveLength(15);
    const pairs = ms.map((m) => key(slotText(m.teamA), slotText(m.teamB)));
    expect(new Set(pairs).size).toBe(15);
    for (const m of ms) {
      for (const s of [m.teamA, m.teamB]) {
        expect(s.kind).toBe('groupPos');
        if (s.kind === 'groupPos') expect(s.pos).toBeLessThanOrEqual(3);
      }
    }
  });

  it('semi-finals are 1st v 4th and 2nd v 3rd; the final is between their winners', () => {
    const by = (stage: Fixture['stage']) => FIXTURES.find((f) => f.stage === stage)!;
    expect([by('semi1').teamA, by('semi1').teamB]).toEqual([
      { kind: 'superSixPos', pos: 1 },
      { kind: 'superSixPos', pos: 4 },
    ]);
    expect([by('semi2').teamA, by('semi2').teamB]).toEqual([
      { kind: 'superSixPos', pos: 2 },
      { kind: 'superSixPos', pos: 3 },
    ]);
    expect([by('final').teamA, by('final').teamB]).toEqual([
      { kind: 'winnerOf', of: 'semi1' },
      { kind: 'winnerOf', of: 'semi2' },
    ]);
  });

  it('no team plays twice on one day', () => {
    const byDay = new Map<string, string[]>();
    for (const f of FIXTURES) byDay.set(f.date, [...(byDay.get(f.date) ?? []), ...teamIds(f)]);
    for (const [day, ids] of byDay) expect(new Set(ids).size, day).toBe(ids.length);
  });

  it('no matches on Fridays or holidays', () => {
    for (const f of FIXTURES) {
      const weekday = new Date(`${f.date}T12:00:00Z`).getUTCDay();
      expect(weekday, `match ${f.no} on ${f.date}`).not.toBe(5);
      expect(HOLIDAYS).not.toContain(f.date);
    }
  });

  it('starts on Tuesday 17 November, two matches a day at 12:00 and 13:00', () => {
    expect(FIXTURES[0].date).toBe('2026-11-17');
    expect(new Date('2026-11-17T12:00:00Z').getUTCDay()).toBe(2);
    expect(new Set(FIXTURES.map((f) => f.time))).toEqual(new Set(['12:00', '13:00']));
    const perDay = new Map<string, number>();
    for (const f of FIXTURES) perDay.set(f.date, (perDay.get(f.date) ?? 0) + 1);
    expect(Math.max(...perDay.values())).toBe(2);
  });

  it('never has a team play on two match days in a row in the group stage', () => {
    const days = [...new Set(FIXTURES.map((f) => f.date))].sort();
    for (const stage of ['groupA', 'groupB'] as const) {
      const ms = FIXTURES.filter((f) => f.stage === stage);
      const ids = new Set(
        ms.flatMap((f) => [f.teamA, f.teamB]).map((s) => (s.kind === 'team' ? s.teamId : '')),
      );
      for (const id of ids) {
        const idx = ms
          .filter((f) => [f.teamA, f.teamB].some((s) => s.kind === 'team' && s.teamId === id))
          .map((f) => days.indexOf(f.date))
          .sort((a, b) => a - b);
        expect(idx).toHaveLength(5);
        for (let i = 1; i < idx.length; i++) expect(idx[i] - idx[i - 1], id).toBeGreaterThan(1);
      }
    }
  });
});

describe('tournament days', () => {
  it('runs from 17 November to 23 December, and every day without a match is a rest day', () => {
    const days = tournamentDays();
    expect(days[0]).toBe('2026-11-17');
    expect(days[days.length - 1]).toBe('2026-12-23');
    const matchDays = new Set(FIXTURES.map((f) => f.date));
    const rest = days.filter((d) => !matchDays.has(d));
    expect(rest.filter((d) => !isRestDay(d))).toEqual(['2026-12-17', '2026-12-21', '2026-12-22']);
    expect(rest).toEqual(
      expect.arrayContaining([
        '2026-11-20',
        '2026-11-27',
        '2026-11-30',
        '2026-12-01',
        '2026-12-16',
      ]),
    );
  });
});

describe('todayInDhaka', () => {
  it('uses Bangladesh time (UTC+6)', () => {
    expect(todayInDhaka(new Date('2026-11-15T18:30:00Z'))).toBe('2026-11-16');
    expect(todayInDhaka(new Date('2026-11-16T17:59:00Z'))).toBe('2026-11-16');
  });
});

describe('fixture ids', () => {
  it('every fixture has a unique stable id f<number> from the official list', () => {
    expect(FIXTURES.map((f) => f.id)).toEqual(FIXTURES.map((f) => `f${f.no}`));
    expect(new Set(FIXTURES.map((f) => f.id)).size).toBe(48);
    expect(fixtureById('f31')?.no).toBe(31);
    expect(fixtureById('nope')).toBeUndefined();
  });

  it('moves an old match link from the match number to the id', () => {
    const m: { fixtureId?: string; fixtureNo?: number } = { fixtureNo: 7 };
    expect(migrateFixtureLink(m)).toBe(true);
    expect(m).toEqual({ fixtureId: 'f7' });
    expect(migrateFixtureLink(m)).toBe(false);
  });
});
