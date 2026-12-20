import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { findTeam } from '../../data/teams';
import { manOfTheMatchId } from '../../engine/milestones';
import type { Match, MatchState } from '../../engine/types';
import { useFormat } from '../../hooks/useFormat';
import { playerName, resultText } from '../../utils/matchText';
import { TeamAvatar } from '../common/TeamAvatar';
import { PartyOverlay } from './NextMatchCountdown';

/**
 * Home hero once the final is decided: a party-mode congratulations banner
 * with the champion team's logo and name, the result, the runner-up and the
 * man of the match. Shows from the moment the final completes and stays.
 */
export function ChampionBanner({ match, state }: { match: Match; state: MatchState }) {
  const { t } = useTranslation();
  const f = useFormat();
  if (state.result?.kind !== 'won') return null;
  const winner = state.result.winner;
  const loser = (1 - winner) as 0 | 1;
  const champTeam = findTeam(match.teams[winner].teamId);
  const champName = champTeam?.name ?? match.teams[winner].name;
  const runnerTeam = findTeam(match.teams[loser].teamId);
  const runnerName = runnerTeam?.name ?? match.teams[loser].name;
  const mom = manOfTheMatchId(match);
  const main = state.innings.filter((i) => !i.superOver);

  return (
    <Link
      to={`/match/${match.id}`}
      aria-label={`${t('homePage.congratulations')} ${champName} — ${t('homePage.champion')}`}
      className="final-party-frame relative block overflow-hidden rounded-3xl bg-night-950 text-white shadow-lg ring-1 ring-night-line active:opacity-95"
    >
      <PartyOverlay />
      <div className="final-party relative flex flex-col items-center gap-3 px-5 py-6 text-center">
        <p className="final-party-pill rounded-full px-5 py-1.5 font-display text-lg font-extrabold tracking-[0.18em] text-white uppercase">
          🏆 {t('homePage.congratulations')} 🏆
        </p>
        <div className="final-team-badge rounded-full p-[3px]">
          <TeamAvatar name={champName} color={champTeam?.color} logo={champTeam?.logo} size="xl" />
        </div>
        <div>
          <p lang="en" className="font-display text-4xl leading-tight font-extrabold">
            {champName}
          </p>
          <p className="final-party-vs font-display text-2xl font-extrabold uppercase">
            {t('homePage.champion')}
          </p>
        </div>
        <p className="font-display text-xl leading-tight font-bold text-bpl-yellow">
          {resultText(state.result, match, t, f)}
        </p>
        <ul className="grid w-full grid-cols-2 gap-2">
          {main.map((inn) => (
            <li key={inn.index} className="rounded-xl bg-night-950/70 py-2">
              <div lang="en" className="truncate px-2 text-xs text-white/80">
                {match.teams[inn.battingTeam].name}
              </div>
              <div className="tabular font-display text-2xl font-bold">
                {f.num(inn.runs)}/{f.num(inn.wickets)}{' '}
                <span className="text-sm font-normal text-white/70">
                  ({f.overs(inn.legalBalls)})
                </span>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm text-white/85">
          <span className="flex items-center gap-1.5">
            <TeamAvatar
              name={runnerName}
              color={runnerTeam?.color}
              logo={runnerTeam?.logo}
              size="sm"
            />
            {t('homePage.runnerUp', { team: runnerName })}
          </span>
          {mom && (
            <span>
              🏅 {t('mom.title')}:{' '}
              <span className="font-semibold text-bpl-yellow">{playerName(match, mom)}</span>
            </span>
          )}
        </div>
        <p className="rounded-full bg-white/10 px-4 py-1.5 font-display text-base font-bold text-white ring-1 ring-white/25">
          👏 {t('homePage.wellPlayed', { team: runnerName })}
        </p>
      </div>
    </Link>
  );
}
