import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COMMITTEE_MEMBERS } from '../../data/committee';
import { FIXTURES } from '../../data/fixtures';
import { TOURNAMENT_TEAMS } from '../../data/teams';
import { makeMatch } from '../../engine/__tests__/helpers';
import { backupCounts, countsText, makeBackup, parseBackup, type TournamentData } from '../backup';

function sampleData(): TournamentData {
  const done = { ...makeMatch(), id: 'm-done', finishedAt: 123 };
  const live = { ...makeMatch(), id: 'm-live' };
  return structuredClone({
    fixtures: [...FIXTURES],
    teams: [...TOURNAMENT_TEAMS],
    committee: [...COMMITTEE_MEMBERS],
    matches: [done, live],
  });
}

describe('tournament backup', () => {
  it('round-trips a whole tournament through JSON', () => {
    const backup = makeBackup(sampleData(), 'admin@example.com', new Date('2026-12-23T00:00:00Z'));
    const parsed = parseBackup(JSON.parse(JSON.stringify(backup)));
    expect(parsed.app).toBe('cricket-score-board');
    expect(parsed.kind).toBe('tournament-backup');
    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe('2026-12-23T00:00:00.000Z');
    expect(parsed.data).toEqual(backup.data);
    expect(parsed.counts).toEqual(backup.counts);
    expect(parsed.counts.matches).toBe(2);
    expect(parsed.counts.completedMatches).toBe(1);
    expect(parsed.counts.players).toBe(TOURNAMENT_TEAMS.reduce((n, t) => n + t.players.length, 0));
  });

  it('recomputes counts instead of trusting the file', () => {
    const backup = makeBackup(sampleData(), 'a@b.c');
    backup.counts.matches = 999;
    expect(parseBackup(backup).counts.matches).toBe(2);
    expect(countsText(backupCounts(sampleData()))).toContain('2টি ম্যাচ (1টি শেষ)');
  });

  it('rejects a file that is not a tournament backup', () => {
    expect(() => parseBackup(null)).toThrow(/ব্যাকআপ ফাইল ঠিক নেই/);
    expect(() => parseBackup({ hello: 'world' })).toThrow(/টুর্নামেন্ট ব্যাকআপ না/);
    const wrongVersion = { ...makeBackup(sampleData(), 'a@b.c'), version: 2 };
    expect(() => parseBackup(wrongVersion)).toThrow(/সংস্করণ/);
  });

  it('rejects invalid fixture, team and committee lists', () => {
    const badFixtures = makeBackup(sampleData(), 'a@b.c');
    badFixtures.data.fixtures = [{ id: 'f1' }] as never;
    expect(() => parseBackup(badFixtures)).toThrow(/ফিক্সচার/);

    const badTeams = makeBackup(sampleData(), 'a@b.c');
    badTeams.data.teams = [{ id: 't1', name: 'No players' }] as never;
    expect(() => parseBackup(badTeams)).toThrow(/দল/);

    const badCommittee = makeBackup(sampleData(), 'a@b.c');
    badCommittee.data.committee = [];
    expect(() => parseBackup(badCommittee)).toThrow(/কমিটি/);
  });

  it('rejects a broken match and duplicate ids', () => {
    const broken = makeBackup(sampleData(), 'a@b.c');
    broken.data.matches = [{ id: 'm1' }] as never;
    expect(() => parseBackup(broken)).toThrow(/ম্যাচের স্কোর/);

    const dupMatch = makeBackup(sampleData(), 'a@b.c');
    dupMatch.data.matches = [dupMatch.data.matches[0], dupMatch.data.matches[0]];
    expect(() => parseBackup(dupMatch)).toThrow(/একই ম্যাচ দুইবার/);

    const dupFixture = makeBackup(sampleData(), 'a@b.c');
    dupFixture.data.fixtures = [dupFixture.data.fixtures[0], dupFixture.data.fixtures[0]];
    expect(() => parseBackup(dupFixture)).toThrow(/একই আইডি দুইবার/);
  });

  it('accepts a tournament with no matches yet', () => {
    const data = sampleData();
    data.matches = [];
    const parsed = parseBackup(makeBackup(data, 'a@b.c'));
    expect(parsed.counts.matches).toBe(0);
  });

  it('the BPL 2027 archive saved in the repo imports cleanly', () => {
    const raw = readFileSync('docs/archives/bpl-2027-tournament-backup-2026-12-23.json', 'utf8');
    const parsed = parseBackup(JSON.parse(raw));
    expect(parsed.counts).toEqual(JSON.parse(raw).counts);
    expect(parsed.counts.fixtures).toBe(48);
    expect(parsed.counts.matches).toBe(45);
    const final = parsed.data.matches.find((m) => m.fixtureId === 'f48');
    expect(final?.teams.map((t) => t.name)).toEqual(['Rainbow Cutting', 'MCD Super Stars']);
  });
});
