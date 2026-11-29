import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { availableBatters, battingTeamFor, bowlerEligibility } from '../../engine/rules';
import type { batterCorrection, bowlerCorrection } from '../../engine/scoring';
import type { InningsState, Match, RetireKind } from '../../engine/types';
import { useFormat } from '../../hooks/useFormat';
import { captainMark, playerName } from '../../utils/matchText';
import { btn, inputClass } from '../common/controls';
import { FieldLabel, OptionGrid } from '../common/OptionGrid';
import { Sheet } from '../common/Sheet';

interface PickOption {
  id: string;
  name: string;
  note?: string;
  disabled?: boolean;
}

function PlayerList({ options, onPick }: { options: PickOption[]; onPick: (id: string) => void }) {
  return (
    <ul className="flex flex-col gap-2">
      {options.map((o) => (
        <li key={o.id}>
          <button
            type="button"
            disabled={o.disabled}
            onClick={() => onPick(o.id)}
            className="flex w-full items-center justify-between gap-2 rounded-xl bg-slate-100 px-4 py-3 text-left font-semibold active:bg-slate-200 disabled:opacity-40 dark:bg-slate-800 dark:active:bg-slate-700"
          >
            <span className="truncate">{o.name}</span>
            {o.note && (
              <span className="shrink-0 text-xs font-normal text-slate-500 dark:text-slate-400">
                {o.note}
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

function UndoFooter({ onUndo }: { onUndo: () => void }) {
  const { t } = useTranslation();
  return (
    <button type="button" className={`${btn.secondary} flex-1`} onClick={onUndo}>
      ↶ {t('common.undoLast')}
    </button>
  );
}

/** Required after a wicket / retirement. */
export function NewBatterSheet({
  match,
  inn,
  onPick,
  onUndo,
  onFixBatter,
}: {
  match: Match;
  inn: InningsState;
  onPick: (id: string) => void;
  onUndo: () => void;
  /** A batter so far was entered wrongly. */
  onFixBatter?: () => void;
}) {
  const { t } = useTranslation();
  const options = availableBatters(inn, match.teams[inn.battingTeam]).map((id) => ({
    id,
    name: playerName(match, id),
    note: inn.batters.some((b) => b.playerId === id && b.retiredHurt)
      ? t('scoring.returning')
      : undefined,
  }));
  return (
    <Sheet open title={t('scoring.selectBatter')} footer={<UndoFooter onUndo={onUndo} />}>
      <PlayerList options={options} onPick={onPick} />
      {onFixBatter && (
        <button
          type="button"
          onClick={onFixBatter}
          className="mt-3 w-full rounded-xl px-3 py-2 text-sm font-semibold text-emerald-700 active:bg-emerald-50 dark:text-emerald-400 dark:active:bg-emerald-950"
        >
          ✎ {t('scoring.fixBatterLink')}
        </button>
      )}
    </Sheet>
  );
}

/** Start of an over (required) or a mid-over change (dismissable). */
export function BowlerSheet({
  match,
  inn,
  onPick,
  onUndo,
  onClose,
  onFixLastOver,
}: {
  match: Match;
  inn: InningsState;
  onPick: (id: string) => void;
  onUndo?: () => void;
  onClose?: () => void;
  /** Start of an over: the over just finished had the wrong bowler. */
  onFixLastOver?: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const options = bowlerEligibility(inn, match.teams[inn.bowlingTeam], match.settings)
    .filter((e) => e.playerId !== inn.bowlerId)
    .map((e) => {
      const stats = inn.bowlers.find((b) => b.playerId === e.playerId);
      const figures = stats
        ? `${f.overs(stats.legalBalls)}-${f.num(stats.maidens)}-${f.num(stats.runsConceded)}-${f.num(stats.wickets)}`
        : undefined;
      return {
        id: e.playerId,
        name: playerName(match, e.playerId),
        disabled: e.blocked !== null,
        note: e.blocked ? t(`scoring.${e.blocked}`) : figures,
      };
    });
  return (
    <Sheet
      open
      title={onClose ? t('scoring.changeBowler') : t('scoring.selectBowler')}
      onClose={onClose}
      footer={onUndo && <UndoFooter onUndo={onUndo} />}
    >
      <PlayerList options={options} onPick={onPick} />
      {onFixLastOver && (
        <button
          type="button"
          onClick={onFixLastOver}
          className="mt-3 w-full rounded-xl px-3 py-2 text-sm font-semibold text-emerald-700 active:bg-emerald-50 dark:text-emerald-400 dark:active:bg-emerald-950"
        >
          ✎ {t('scoring.fixLastOver')}
        </button>
      )}
    </Sheet>
  );
}

/**
 * The wrong batter was entered: pick who was entered wrongly, then who it
 * really was. Their runs, balls and how they got out move across.
 */
export function FixBatterSheet({
  match,
  inn,
  correction,
  onFix,
  onClose,
}: {
  match: Match;
  inn: InningsState;
  /** From batterCorrection(). */
  correction: NonNullable<ReturnType<typeof batterCorrection>>;
  onFix: (fromId: string, toId: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const [from, setFrom] = useState<string | null>(null);
  const atCrease = [inn.strikerId, inn.nonStrikerId];
  // Batters at the crease first, then the rest in batting order
  const batters = [...correction.batters].sort(
    (a, b) => Number(!atCrease.includes(a)) - Number(!atCrease.includes(b)),
  );
  const wrong = batters.map((id) => {
    const s = inn.batters.find((b) => b.playerId === id)!;
    return {
      id,
      name: playerName(match, id),
      note: `${f.num(s.runs)} (${f.num(s.balls)})${s.dismissal ? ` · ${t('scoring.wasOut')}` : ''}`,
    };
  });
  const right = correction.options.map((id) => ({ id, name: playerName(match, id) }));
  return (
    <Sheet
      open
      title={t('scoring.fixBatterTitle')}
      onClose={onClose}
      footer={
        from && (
          <button type="button" className={`${btn.secondary} flex-1`} onClick={() => setFrom(null)}>
            ← {t('common.back')}
          </button>
        )
      }
    >
      <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">
        {from
          ? t('scoring.fixBatterTo', { name: playerName(match, from) })
          : t('scoring.fixBatterFrom')}
      </p>
      {from ? (
        <PlayerList options={right} onPick={(to) => onFix(from, to)} />
      ) : (
        <PlayerList options={wrong} onPick={setFrom} />
      )}
    </Sheet>
  );
}

type BowlerChange = 'fix' | 'replace';

/**
 * Change the bowler at any time: correct a wrong pick (every ball since that
 * bowler came on goes to the right one) or, mid-over, hand the rest of the
 * over to someone else (injury, warning).
 */
export function ChangeBowlerSheet({
  match,
  inn,
  correction,
  canReplace,
  onCorrect,
  onReplace,
  onClose,
}: {
  match: Match;
  inn: InningsState;
  /** From bowlerCorrection(); null when nothing can be corrected. */
  correction: ReturnType<typeof bowlerCorrection>;
  /** Mid-over with at least one ball bowled. */
  canReplace: boolean;
  onCorrect: (id: string) => void;
  onReplace: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const [mode, setMode] = useState<BowlerChange>(correction ? 'fix' : 'replace');
  const figures = (id: string) => {
    const s = inn.bowlers.find((b) => b.playerId === id);
    return s
      ? `${f.overs(s.legalBalls)}-${f.num(s.maidens)}-${f.num(s.runsConceded)}-${f.num(s.wickets)}`
      : undefined;
  };
  const list =
    mode === 'fix'
      ? (correction?.options ?? [])
      : bowlerEligibility(inn, match.teams[inn.bowlingTeam], match.settings).filter(
          (e) => e.playerId !== inn.bowlerId,
        );
  const options = list.map((e) => ({
    id: e.playerId,
    name: playerName(match, e.playerId),
    disabled: e.blocked !== null,
    note: e.blocked ? t(`scoring.${e.blocked}`) : figures(e.playerId),
  }));
  const current = correction?.bowlerId ?? inn.bowlerId;
  return (
    <Sheet open title={t('scoring.changeBowlerTitle')} onClose={onClose}>
      {correction && canReplace && (
        <OptionGrid
          value={mode}
          onChange={setMode}
          cols={2}
          options={[
            { value: 'fix', label: t('scoring.bowlerFix') },
            { value: 'replace', label: t('scoring.bowlerReplace') },
          ]}
        />
      )}
      <p className="my-3 text-sm text-slate-600 dark:text-slate-400">
        {t(mode === 'fix' ? 'scoring.bowlerFixHint' : 'scoring.bowlerReplaceHint', {
          name: current ? playerName(match, current) : '',
        })}
      </p>
      <PlayerList options={options} onPick={(id) => (mode === 'fix' ? onCorrect : onReplace)(id)} />
    </Sheet>
  );
}

/** Openers and opening bowler for an innings. */
export function OpenersSheet({
  match,
  innings,
  onStart,
  onUndo,
  onClose,
  onChangeToss,
}: {
  match: Match;
  /** Innings played so far; the sheet opens the next one. */
  innings: InningsState[];
  onStart: (strikerId: string, nonStrikerId: string, bowlerId: string) => void;
  onUndo?: () => void;
  onClose?: () => void;
  /** First innings: the toss was entered wrongly. */
  onChangeToss?: () => void;
}) {
  const { t } = useTranslation();
  const f = useFormat();
  const inningsIndex = innings.length;
  const batTeam = battingTeamFor(inningsIndex, match.toss, innings);
  const batters = match.teams[batTeam].players;
  const bowlers = match.teams[1 - batTeam].players;
  const [striker, setStriker] = useState(batters[0].id);
  const [nonStriker, setNonStriker] = useState(batters[1].id);
  const [bowler, setBowler] = useState('');

  const valid = striker && nonStriker && bowler && striker !== nonStriker;

  const select = (
    value: string,
    onChange: (v: string) => void,
    list: typeof batters,
    placeholder?: boolean,
  ) => (
    <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder && <option value="">— {t('scoring.selectPlayer')} —</option>}
      {list.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name + captainMark(p)}
        </option>
      ))}
    </select>
  );

  return (
    <Sheet
      open
      title={`${
        inningsIndex >= 2
          ? t('scoring.superOver')
          : t('scoring.inningsN', { n: f.num(inningsIndex + 1) })
      } · ${t('scoring.selectOpeners')}`}
      onClose={onClose}
      footer={
        <>
          {onUndo && <UndoFooter onUndo={onUndo} />}
          <button
            type="button"
            disabled={!valid}
            className={`${btn.primary} flex-1`}
            onClick={() => onStart(striker, nonStriker, bowler)}
          >
            {t('common.start')}
          </button>
        </>
      }
    >
      <p className="mb-2 font-semibold">{match.teams[batTeam].name}</p>
      {onChangeToss && (
        <button
          type="button"
          onClick={onChangeToss}
          className="-mt-1 mb-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400"
        >
          ✎ {t('scoring.tossWrong')}
        </button>
      )}
      <FieldLabel>{t('scoring.striker')}</FieldLabel>
      {select(striker, setStriker, batters)}
      <FieldLabel>{t('scoring.nonStriker')}</FieldLabel>
      {select(nonStriker, setNonStriker, batters)}
      {striker === nonStriker && (
        <p className="mt-1 text-sm text-red-600">{t('errors.samePlayer')}</p>
      )}
      <p className="mt-5 mb-2 font-semibold">{match.teams[1 - batTeam].name}</p>
      <FieldLabel>{t('scoring.openingBowler')}</FieldLabel>
      {select(bowler, setBowler, bowlers, true)}
    </Sheet>
  );
}

export function RetireSheet({
  match,
  inn,
  onClose,
  onConfirm,
}: {
  match: Match;
  inn: InningsState;
  onClose: () => void;
  onConfirm: (batterId: string, kind: RetireKind) => void;
}) {
  const { t } = useTranslation();
  const atCrease = [inn.strikerId, inn.nonStrikerId].filter((x): x is string => x !== null);
  const [batterId, setBatterId] = useState(atCrease[0]);
  const [kind, setKind] = useState<RetireKind>('retiredHurt');
  return (
    <Sheet
      open
      title={t('scoring.retire')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className={`${btn.secondary} flex-1`} onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button
            type="button"
            className={`${btn.primary} flex-1`}
            onClick={() => onConfirm(batterId, kind)}
          >
            {t('common.confirm')}
          </button>
        </>
      }
    >
      <FieldLabel>{t('scoring.batter')}</FieldLabel>
      <OptionGrid
        value={batterId}
        onChange={setBatterId}
        cols={2}
        options={atCrease.map((id) => ({ value: id, label: playerName(match, id) }))}
      />
      <FieldLabel>{t('scoring.howOut')}</FieldLabel>
      <OptionGrid
        value={kind}
        onChange={setKind}
        cols={2}
        options={[
          { value: 'retiredHurt', label: t('scoring.retiredHurt') },
          { value: 'retiredOut', label: t('scoring.retiredOut') },
        ]}
      />
    </Sheet>
  );
}
