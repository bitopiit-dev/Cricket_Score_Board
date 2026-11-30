import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { ScoreBoardDB } from '../../db/database';
import { makeMatch } from '../../engine/__tests__/helpers';
import type { Match } from '../../engine/types';
import { flushQueue, type FlushDeps } from '../matchSync';

describe('uploading queued matches', () => {
  let n = 0;
  let db: ScoreBoardDB;
  afterEach(() => db.delete());

  const copy = (id: string, rev: number): Match => ({ ...makeMatch(), id, rev, updatedAt: rev });

  /** A fake server; `during` runs while an upload is on the way. */
  const setup = (during?: (row: Record<string, unknown>) => Promise<void>) => {
    db = new ScoreBoardDB(`flush-${++n}`);
    let queue: string[] = [];
    const server = new Map<string, number>();
    const deps: FlushDeps = {
      db,
      readQueue: () => [...queue],
      writeQueue: (ids) => {
        queue = [...new Set(ids)];
      },
      async upload(row) {
        const rev = (row.data as Match).rev ?? 0;
        if (during) await during(row);
        server.set(row.id as string, rev);
        return { error: null };
      },
      email: () => 'scorer@example.com',
      onStale: async () => {},
    };
    const enqueue = (id: string) => deps.writeQueue([...deps.readQueue(), id]);
    return { deps, server, enqueue, queue: () => queue };
  };

  it('a ball scored while its upload is on the way is sent too', async () => {
    let scoredMeanwhile = false;
    const t = setup(async () => {
      if (scoredMeanwhile) return;
      scoredMeanwhile = true;
      // The last ball of the match, tapped during the slow upload
      await db.matches.put(copy('m1', 2));
      t.enqueue('m1');
    });
    await db.matches.put(copy('m1', 1));
    t.enqueue('m1');

    expect(await flushQueue(t.deps)).toBe(true); // must go again
    expect(t.queue()).toEqual(['m1']);
    expect(t.server.get('m1')).toBe(1);

    expect(await flushQueue(t.deps)).toBe(false);
    expect(t.queue()).toEqual([]);
    expect(t.server.get('m1')).toBe(2);
  });

  it('leaves the queue once the copy sent is the copy on the phone', async () => {
    const t = setup();
    await db.matches.put(copy('m1', 3));
    t.enqueue('m1');
    expect(await flushQueue(t.deps)).toBe(false);
    expect(t.queue()).toEqual([]);
    expect(t.server.get('m1')).toBe(3);
  });

  it('a match queued for the first time during a pass gets another pass', async () => {
    let added = false;
    const t = setup(async () => {
      if (added) return;
      added = true;
      await db.matches.put(copy('m2', 1));
      t.enqueue('m2');
    });
    await db.matches.put(copy('m1', 1));
    t.enqueue('m1');
    expect(await flushQueue(t.deps)).toBe(true);
    expect(await flushQueue(t.deps)).toBe(false);
    expect(t.server.get('m2')).toBe(1);
    expect(t.queue()).toEqual([]);
  });

  it('a failed upload stays queued for the next try', async () => {
    const t = setup();
    t.deps.upload = async () => ({ error: { message: 'timeout' } });
    await db.matches.put(copy('m1', 1));
    t.enqueue('m1');
    expect(await flushQueue(t.deps)).toBe(false);
    expect(t.queue()).toEqual(['m1']);
  });
});
