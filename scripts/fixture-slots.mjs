// Fills the "Group A – 1st" style places in the fixture PDF with the teams that earned them.
//
// Reads the live fixtures, teams and scored matches from Supabase and works out the places with
// the app's own points-table code (src/tournament/standings.ts), so the PDF always agrees with
// the Points tab. Writes docs/fixture-slots.json, which scripts/build-fixture-pdf.py reads.
//
// Run from the project folder:  node scripts/fixture-slots.mjs
// Needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (from .env.local, or the environment).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer, loadEnv } from 'vite';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, 'docs', 'fixture-slots.json');
const env = { ...loadEnv('development', ROOT, 'VITE_'), ...process.env };
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.error('VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY missing (put them in .env.local).');
  process.exit(1);
}

async function get(query) {
  const res = await fetch(`${url}/rest/v1/${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`${query}: ${res.status} ${await res.text()}`);
  return res.json();
}

const [docs, rows] = await Promise.all([
  get('app_data?select=key,value'),
  get('matches?select=id,data,deleted'),
]);

const server = await createServer({
  root: ROOT,
  logLevel: 'error',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false },
});
try {
  const { FIXTURES } = await server.ssrLoadModule('/src/data/fixtures.ts');
  const { TOURNAMENT_TEAMS } = await server.ssrLoadModule('/src/data/teams.ts');
  const { tournamentState } = await server.ssrLoadModule('/src/tournament/standings.ts');

  // The published lists replace the built-in ones, as in the app (src/sync/remoteData.ts)
  const published = (k) => {
    const v = docs.find((d) => d.key === k)?.value;
    return Array.isArray(v) && v.length ? v : null;
  };
  if (published('fixtures')) FIXTURES.splice(0, FIXTURES.length, ...published('fixtures'));
  if (published('teams'))
    TOURNAMENT_TEAMS.splice(0, TOURNAMENT_TEAMS.length, ...published('teams'));

  const matches = rows.filter((r) => !r.deleted && r.data).map((r) => r.data);
  const ts = tournamentState(matches, FIXTURES);
  const name = (id) => TOURNAMENT_TEAMS.find((t) => t.id === id)?.name ?? id;
  const ORD = ['1st', '2nd', '3rd', '4th'];

  // Keys are the place names used in docs/fixture-bpl-2027.json
  const slots = {};
  const put = (label, slot) => {
    const id = ts.resolve(slot);
    if (id) slots[label] = name(id);
  };
  for (const group of ['A', 'B'])
    for (const pos of [1, 2, 3])
      put(`Group ${group} - ${ORD[pos - 1]}`, { kind: 'groupPos', group, pos });
  for (const pos of [1, 2, 3, 4]) put(`Super Six - ${ORD[pos - 1]}`, { kind: 'superSixPos', pos });
  put('Winner SF-1', { kind: 'winnerOf', of: 'semi1' });
  put('Winner SF-2', { kind: 'winnerOf', of: 'semi2' });

  fs.writeFileSync(OUT, JSON.stringify(slots, null, 2) + '\n', 'utf8');
  const stage = (s) => (ts.complete[s] ? 'complete' : 'not complete yet');
  console.log(
    `Group A ${stage('groupA')}, Group B ${stage('groupB')}, Super Six ${stage('superSix')}`,
  );
  for (const [label, team] of Object.entries(slots)) console.log(`  ${label}: ${team}`);
  console.log('Wrote', path.relative(ROOT, OUT));
} finally {
  await server.close();
}
