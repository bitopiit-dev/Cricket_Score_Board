import { useTranslation } from 'react-i18next';
import { strikeRate } from '../../engine/rules';
import { currentPartnership, economy } from '../../engine/stats';
import type { InningsState, Match } from '../../engine/types';
import { useFormat } from '../../hooks/useFormat';
import { playerName } from '../../utils/matchText';

/**
 * Current batters, bowler and partnership.
 * With onSwapStrike (scorers only), a button beside the batters swaps who is
 * on strike, for when the batters crossed or a ball was scored at the wrong end.
 */
export function CreasePanel({
  match,
  inn,
  onSwapStrike,
  onChangeBowler,
  onFixBatter,
}: {
  match: Match;
  inn: InningsState;
  onSwapStrike?: () => void;
  /** Scorers only: change or correct the bowler. */
  onChangeBowler?: () => void;
  /** Scorers only: the wrong batter was entered. */
  onFixBatter?: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const batters = [inn.strikerId, inn.nonStrikerId]
    .filter((id): id is string => id !== null)
    .map((id) => inn.batters.find((b) => b.playerId === id)!);
  const bowlerId = inn.bowlerId ?? inn.overs[inn.overs.length - 1]?.bowlerId;
  const bowler = inn.bowlers.find((b) => b.playerId === bowlerId);
  const p = currentPartnership(inn);

  const th = 'px-1 py-1 text-right font-normal text-slate-500 dark:text-slate-400';
  const td = 'tabular px-1 py-1.5 text-right';

  return (
    <section className="bg-white px-3 py-2 text-sm dark:bg-slate-900">
      <table className="w-full">
        <thead>
          <tr>
            <th className={`${th} w-[42%] text-left`}>{t('scoring.batter')}</th>
            <th className={th}>{t('col.runs')}</th>
            <th className={th}>{t('col.balls')}</th>
            <th className={th}>{t('col.fours')}</th>
            <th className={th}>{t('col.sixes')}</th>
            <th className={th}>{t('col.sr')}</th>
          </tr>
        </thead>
        <tbody>
          {batters.map((b) => {
            const onStrike = b.playerId === inn.strikerId;
            return (
              <tr key={b.playerId} className={onStrike ? 'font-semibold' : ''}>
                <td className="max-w-0 truncate px-1 py-1.5">
                  {onStrike && (
                    <span className="mr-1 text-emerald-600" aria-label={t('scoring.onStrike')}>
                      ●
                    </span>
                  )}
                  {playerName(match, b.playerId)}
                  {inn.loneBatter && (
                    <span className="ml-1 text-xs font-normal text-slate-500 dark:text-slate-400">
                      ({t('scoring.loneBatter')})
                    </span>
                  )}
                </td>
                <td className={td}>{f.num(b.runs)}</td>
                <td className={td}>{f.num(b.balls)}</td>
                <td className={td}>{f.num(b.fours)}</td>
                <td className={td}>{f.num(b.sixes)}</td>
                <td className={td}>{f.dec(strikeRate(b.runs, b.balls), 1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {(onSwapStrike || onFixBatter) && (
        <div className="flex justify-end">
          {onFixBatter && (
            <button
              type="button"
              onClick={onFixBatter}
              className="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-emerald-700 active:scale-95 active:bg-emerald-50 dark:text-emerald-400 dark:active:bg-emerald-950"
            >
              ✎ {t('scoring.fixBatter')}
            </button>
          )}
          {onSwapStrike && (
            <button
              type="button"
              onClick={onSwapStrike}
              className="flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-emerald-700 active:scale-95 active:bg-emerald-50 dark:text-emerald-400 dark:active:bg-emerald-950"
            >
              <span aria-hidden className="text-base leading-none">
                ⇅
              </span>
              {t('scoring.swapStrike')}
            </button>
          )}
        </div>
      )}

      <table className="mt-1 w-full border-t border-slate-200 dark:border-slate-800">
        <thead>
          <tr>
            <th className={`${th} text-left`}>{t('scoring.bowler')}</th>
            <th className={th}>{t('col.overs')}</th>
            <th className={th}>{t('col.maidens')}</th>
            <th className={th}>{t('col.conceded')}</th>
            <th className={th}>{t('col.wickets')}</th>
            <th className={th}>{t('col.econ')}</th>
          </tr>
        </thead>
        <tbody>
          {bowler && (
            <tr>
              <td className="max-w-0 px-1 py-1.5">
                <span className="flex items-center gap-1">
                  <span className="truncate">{playerName(match, bowler.playerId)}</span>
                  {onChangeBowler && (
                    <button
                      type="button"
                      onClick={onChangeBowler}
                      className="-my-2 flex min-h-11 shrink-0 items-center rounded-full px-2 text-xs font-semibold text-emerald-700 active:scale-95 active:bg-emerald-50 dark:text-emerald-400 dark:active:bg-emerald-950"
                    >
                      ✎ {t('scoring.changeBowlerShort')}
                    </button>
                  )}
                </span>
              </td>
              <td className={td}>{f.overs(bowler.legalBalls)}</td>
              <td className={td}>{f.num(bowler.maidens)}</td>
              <td className={td}>{f.num(bowler.runsConceded)}</td>
              <td className={td}>{f.num(bowler.wickets)}</td>
              <td className={td}>{f.dec(economy(bowler))}</td>
            </tr>
          )}
        </tbody>
      </table>

      {p && (
        <div className="tabular mt-1 border-t border-slate-200 px-1 pt-1.5 text-slate-600 dark:border-slate-800 dark:text-slate-400">
          {t('scoring.partnership')}: {f.num(p.runs)} ({f.num(p.legalBalls)})
        </div>
      )}
    </section>
  );
}
