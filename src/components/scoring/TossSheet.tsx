import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { battingTeamFor } from '../../engine/rules';
import type { Match, TeamIndex, Toss } from '../../engine/types';
import { btn } from '../common/controls';
import { FieldLabel, OptionGrid } from '../common/OptionGrid';
import { Sheet } from '../common/Sheet';

/**
 * Fix the toss: who won it and what they chose. The side batting first can
 * change only before a ball is bowled; the openers are then chosen again.
 */
export function TossSheet({
  match,
  canSwapSides,
  onConfirm,
  onClose,
}: {
  match: Match;
  canSwapSides: boolean;
  onConfirm: (toss: Toss) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [winner, setWinner] = useState<TeamIndex>(match.toss.winner);
  const [decision, setDecision] = useState<Toss['decision']>(match.toss.decision);
  const toss: Toss = { winner, decision };
  const unchanged = winner === match.toss.winner && decision === match.toss.decision;
  const batFirst = battingTeamFor(0, toss);
  const swaps = batFirst !== battingTeamFor(0, match.toss);
  const blocked = swaps && !canSwapSides;

  return (
    <Sheet
      open
      title={t('scoring.tossTitle')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={`${btn.secondary} flex-1`} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`${btn.primary} flex-1`}
            disabled={unchanged || blocked}
            onClick={() => onConfirm(toss)}
          >
            {t('common.confirm')}
          </button>
        </>
      }
    >
      <FieldLabel>{t('newMatch.tossWinner')}</FieldLabel>
      <OptionGrid
        value={winner}
        onChange={setWinner}
        cols={2}
        options={([0, 1] as const).map((i) => ({ value: i, label: match.teams[i].name }))}
      />
      <FieldLabel>{t('newMatch.decision')}</FieldLabel>
      <OptionGrid
        value={decision}
        onChange={setDecision}
        cols={2}
        options={[
          { value: 'bat', label: t('newMatch.bat') },
          { value: 'bowl', label: t('newMatch.bowl') },
        ]}
      />
      <p className="mt-4 text-sm font-semibold">
        {t('scoring.tossBatsFirst', { team: match.teams[batFirst].name })}
      </p>
      {blocked ? (
        <p className="mt-2 rounded-xl bg-red-50 p-2 text-sm text-red-800 dark:bg-red-950/40 dark:text-red-200">
          {t('errors.tossAfterPlay')}
        </p>
      ) : (
        swaps &&
        match.events.length > 0 && (
          <p className="mt-2 rounded-xl bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {t('scoring.tossOpenersAgain')}
          </p>
        )
      )}
    </Sheet>
  );
}
