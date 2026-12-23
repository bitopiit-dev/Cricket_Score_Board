import { db } from '../db/database';
import { COMMITTEE_MEMBERS, type CommitteeMember } from '../data/committee';
import { FIXTURES, type Fixture } from '../data/fixtures';
import { TOURNAMENT_TEAMS, type TournamentTeam } from '../data/teams';
import { deriveMatchState } from '../engine/scoring';
import type { Match } from '../engine/types';
import { isUsableMatch } from '../engine/validate';
import { MATCHES_CHANGED, compareCopies, type Row } from './matchSync';
import { isValidDoc, saveData, type DocKey } from './remoteData';
import { supabase, withTimeout } from './supabase';

/**
 * One-click whole-tournament backup and import (super admin, ব্যাকআপ tab).
 *
 * A backup is one JSON file holding everything that makes the tournament:
 * the fixture list, the teams with their players, the committee, and every
 * match with its full score. Download it after a tournament to archive it,
 * then import the same file later — here or on a fresh copy of this site for
 * another tournament — to bring the whole tournament back in one click.
 *
 * Import replaces the fixture/team/committee lists and adds or replaces
 * matches by id. It never deletes anything: matches that are not in the
 * file stay as they are.
 */
export interface TournamentData {
  fixtures: Fixture[];
  teams: TournamentTeam[];
  committee: CommitteeMember[];
  matches: Match[];
}

export interface BackupCounts {
  fixtures: number;
  teams: number;
  players: number;
  committee: number;
  matches: number;
  completedMatches: number;
}

export interface TournamentBackup {
  app: 'cricket-score-board';
  kind: 'tournament-backup';
  version: 1;
  exportedAt: string;
  exportedBy: string;
  counts: BackupCounts;
  data: TournamentData;
}

export function backupCounts(data: TournamentData): BackupCounts {
  return {
    fixtures: data.fixtures.length,
    teams: data.teams.length,
    players: data.teams.reduce((n, t) => n + t.players.length, 0),
    committee: data.committee.length,
    matches: data.matches.length,
    completedMatches: data.matches.filter((m) => {
      if (m.finishedAt) return true;
      try {
        return deriveMatchState(m).phase === 'completed';
      } catch {
        return false;
      }
    }).length,
  };
}

/** Bangla one-liner for confirm dialogs and status lines. */
export function countsText(c: BackupCounts): string {
  return `${c.fixtures}টি ফিক্সচার, ${c.teams}টি দল (${c.players} জন খেলোয়াড়), ${c.committee} জন কমিটি, ${c.matches}টি ম্যাচ (${c.completedMatches}টি শেষ)`;
}

export function makeBackup(
  data: TournamentData,
  exportedBy: string,
  now = new Date(),
): TournamentBackup {
  const clean: TournamentData = structuredClone(data);
  return {
    app: 'cricket-score-board',
    kind: 'tournament-backup',
    version: 1,
    exportedAt: now.toISOString(),
    exportedBy,
    counts: backupCounts(clean),
    data: clean,
  };
}

const hasDuplicateIds = (list: readonly { id?: unknown }[]) =>
  new Set(list.map((x) => x?.id)).size !== list.length;

/**
 * Checks a parsed backup file end to end. Throws a Bangla message naming the
 * problem; nothing is written anywhere unless this returns. The counts in
 * the file are not trusted — they are recomputed from the data.
 */
export function parseBackup(value: unknown): TournamentBackup {
  const bad = (why: string) => new Error(`ব্যাকআপ ফাইল ঠিক নেই: ${why}`);
  if (!value || typeof value !== 'object') throw bad('ফাইলটা পড়া যাচ্ছে না');
  const b = value as Partial<TournamentBackup>;
  if (b.app !== 'cricket-score-board' || b.kind !== 'tournament-backup')
    throw bad('এটা এই সাইটের টুর্নামেন্ট ব্যাকআপ না');
  if (b.version !== 1) throw bad(`অজানা ব্যাকআপ সংস্করণ (${String(b.version)})`);
  const data = b.data as Partial<TournamentData> | undefined;
  if (!data || typeof data !== 'object') throw bad('ভেতরে টুর্নামেন্টের তথ্য নেই');

  const lists: [DocKey, string][] = [
    ['fixtures', 'ফিক্সচার'],
    ['teams', 'দল ও খেলোয়াড়'],
    ['committee', 'কমিটি'],
  ];
  for (const [key, label] of lists) {
    if (!isValidDoc(key, data[key])) throw bad(`${label} তালিকার গঠন ঠিক নেই`);
    if (hasDuplicateIds(data[key] as { id?: unknown }[]))
      throw bad(`${label} তালিকায় একই আইডি দুইবার আছে`);
  }
  if (!Array.isArray(data.matches)) throw bad('ম্যাচের তালিকা নেই');
  for (const m of data.matches) {
    const id = (m as Partial<Match> | null)?.id;
    if (typeof id !== 'string' || !isUsableMatch(m, id))
      throw bad(`একটা ম্যাচের স্কোর ঠিক নেই (${typeof id === 'string' ? id : 'আইডি নেই'})`);
  }
  if (hasDuplicateIds(data.matches)) throw bad('একই ম্যাচ দুইবার আছে');

  const clean = data as TournamentData;
  return {
    app: 'cricket-score-board',
    kind: 'tournament-backup',
    version: 1,
    exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : '',
    exportedBy: typeof b.exportedBy === 'string' ? b.exportedBy : '',
    counts: backupCounts(clean),
    data: clean,
  };
}

/** Reads and checks a backup file the admin picked. Writes nothing. */
export async function readBackupFile(file: File): Promise<TournamentBackup> {
  let value: unknown;
  try {
    value = JSON.parse(await file.text());
  } catch {
    throw new Error('ব্যাকআপ ফাইল ঠিক নেই: ফাইলটা JSON না');
  }
  return parseBackup(value);
}

/**
 * Everything as it stands now. The published lists on Supabase win; a list
 * that was never published falls back to the copy this phone is showing.
 * Matches merge the server rows with this phone's copy (newer copy wins),
 * so a match scored here but not uploaded yet is still in the backup.
 */
export async function collectTournament(): Promise<TournamentData> {
  const data: TournamentData = {
    fixtures: structuredClone([...FIXTURES]),
    teams: structuredClone([...TOURNAMENT_TEAMS]),
    committee: structuredClone([...COMMITTEE_MEMBERS]),
    matches: await db.matches.toArray(),
  };
  if (!supabase) return data;
  try {
    const [docs, rows] = await Promise.all([
      withTimeout(
        supabase
          .from('app_data')
          .select('key, value')
          .in('key', ['fixtures', 'teams', 'committee']),
        10000,
      ),
      withTimeout(supabase.from('matches').select('id, data, deleted, updated_at, rev'), 10000),
    ]);
    for (const row of docs.data ?? []) {
      const key = row.key as DocKey;
      if (isValidDoc(key, row.value)) data[key] = row.value as never;
    }
    const byId = new Map(data.matches.map((m) => [m.id, m]));
    for (const row of (rows.data ?? []) as Row[]) {
      if (row.deleted || !isUsableMatch(row.data, row.id)) continue;
      const local = byId.get(row.id);
      const remote = { rev: row.rev ?? row.data.rev, updatedAt: row.updated_at };
      if (!local || compareCopies(remote, local) >= 0) byId.set(row.id, row.data);
    }
    data.matches = [...byId.values()];
  } catch {
    /* offline: the copy on this phone is the backup */
  }
  data.matches.sort((a, b) => a.id.localeCompare(b.id));
  return data;
}

/** One click: download the whole tournament as one JSON file. */
export async function downloadBackup(email: string): Promise<BackupCounts> {
  const backup = makeBackup(await collectTournament(), email);
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
  );
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `tournament-backup-${backup.exportedAt.slice(0, 10)}.json`,
  });
  a.click();
  URL.revokeObjectURL(url);
  return backup.counts;
}

/**
 * Import: publish the backup's lists and matches so every phone shows this
 * tournament. Matches go up first in one batch (keeping their revision and
 * time, so the archive stays exactly as exported); if the server refuses,
 * the lists are left untouched. Nothing is deleted.
 */
export async function restoreBackup(backup: TournamentBackup, email: string): Promise<void> {
  if (!supabase) throw new Error('ইমপোর্ট করতে ইন্টারনেট লাগবে');
  const { fixtures, teams, committee, matches } = backup.data;
  if (matches.length > 0) {
    const rows = matches.map((m) => ({
      id: m.id,
      data: m,
      deleted: false,
      updated_at: m.updatedAt ?? Date.now(),
      updated_by: email,
      rev: m.rev ?? 0,
    }));
    let { error } = await withTimeout(supabase.from('matches').upsert(rows), 30000);
    if (
      error &&
      (error.code === 'PGRST204' ||
        (error.message.includes("'rev'") && error.message.includes('column')))
    ) {
      // Database without SQL patch 2 yet: upload without the rev column
      const withoutRev = matches.map((m) => ({
        id: m.id,
        data: m,
        deleted: false,
        updated_at: m.updatedAt ?? Date.now(),
        updated_by: email,
      }));
      ({ error } = await withTimeout(supabase.from('matches').upsert(withoutRev), 30000));
    }
    if (error)
      throw new Error(
        /stale_match/.test(error.message)
          ? 'সার্ভারে এর চেয়ে নতুন স্কোর আছে, তাই পুরনো ব্যাকআপের ম্যাচ বসানো হয়নি'
          : error.message,
      );
  }
  await saveData('fixtures', fixtures, email);
  await saveData('teams', teams, email);
  await saveData('committee', committee, email);
  await db.matches.bulkPut(matches);
  window.dispatchEvent(new Event(MATCHES_CHANGED));
}
