import {
  BALLS_PER_OVER,
  SUPER_OVER,
  allowedDismissals,
  availableBatters,
  ballRuns,
  battingTeamFor,
  bowlerEligibility,
  creditsBowler,
  isLegal,
  maxWickets,
  strikerOnly,
  type BowlerBlockReason,
} from './rules';
import { computeResult } from './result';
import type {
  BallEvent,
  BatterStats,
  BowlerStats,
  InningsStartEvent,
  InningsState,
  Match,
  MatchEvent,
  MatchEventInput,
  MatchState,
  NewBowlerEvent,
  Phase,
  ReviewRecord,
  RetireEvent,
  TeamIndex,
  Toss,
} from './types';

/** Per-over bookkeeping that is not part of the public state. */
interface OverContext {
  conceded: number;
  bowlerChanged: boolean;
}

/**
 * Replays every event of the match and returns the derived state.
 * Pure function: same events in, same state out.
 */
export function deriveMatchState(match: Match): MatchState {
  const innings: InningsState[] = [];
  let cur: InningsState | null = null;
  let over: OverContext = { conceded: 0, bowlerChanged: false };
  const perTeam = match.settings.reviewsPerTeam ?? 0;
  const reviewsLeft: [number, number] | null = perTeam > 0 ? [perTeam, perTeam] : null;
  const reviews: ReviewRecord[] = [];

  for (const ev of match.events) {
    if (ev.type === 'inningsStart') {
      if (cur && !cur.ended) continue;
      cur = createInnings(innings.length, match, innings);
      innings.push(cur);
      addBatter(cur, ev.strikerId);
      addBatter(cur, ev.nonStrikerId);
      cur.strikerId = ev.strikerId;
      cur.nonStrikerId = ev.nonStrikerId;
      startPartnership(cur);
      setBowler(cur, ev.bowlerId);
      cur.overs.push({ number: 1, bowlerId: ev.bowlerId, balls: [], runs: 0 });
      over = { conceded: 0, bowlerChanged: false };
      continue;
    }
    if (!cur || cur.ended) continue;

    switch (ev.type) {
      case 'ball':
        applyBall(cur, ev, match, over);
        break;
      case 'newBatter':
        addBatter(cur, ev.batterId);
        if (cur.strikerId === null) cur.strikerId = ev.batterId;
        else cur.nonStrikerId = ev.batterId;
        startPartnership(cur);
        break;
      case 'newBowler':
        if (cur.bowlerId === null) {
          cur.overs.push({
            number: cur.overs.length + 1,
            bowlerId: ev.bowlerId,
            balls: [],
            runs: 0,
          });
          over = { conceded: 0, bowlerChanged: false };
        } else {
          over.bowlerChanged = true;
        }
        setBowler(cur, ev.bowlerId);
        break;
      case 'retire':
        applyRetire(cur, ev, match);
        break;
      case 'swapStrike':
        swapEnds(cur);
        break;
      case 'penalty':
        cur.runs += ev.runs;
        cur.penaltyRuns += ev.runs;
        break;
      case 'review':
        reviews.push({
          team: ev.team,
          successful: ev.successful,
          inningsIndex: cur.index,
          legalBalls: cur.legalBalls,
        });
        if (reviewsLeft && !ev.successful) {
          reviewsLeft[ev.team] = Math.max(0, reviewsLeft[ev.team] - 1);
        }
        break;
      case 'endInnings':
        cur.ended = true;
        cur.endReason = 'manual';
        break;
    }
    checkInningsEnd(cur, match);
  }

  const phase = computePhase(innings, match);
  const result = phase === 'completed' ? computeResult(innings) : null;

  return { innings, current: cur, phase, result, reviewsLeft, reviews };
}

function createInnings(index: number, match: Match, previous: InningsState[]): InningsState {
  const battingTeam = battingTeamFor(index, match.toss, previous);
  const superOver = index >= 2;
  const allOut = maxWickets(match.teams[battingTeam], match.settings);
  // The second innings of each pair chases the first.
  const chasing = index % 2 === 1 ? previous[index - 1] : undefined;
  return {
    index,
    superOver,
    oversLimit: superOver ? SUPER_OVER.overs : match.settings.overs,
    wicketsLimit: superOver ? Math.min(SUPER_OVER.wickets, allOut) : allOut,
    penaltyRuns: 0,
    battingTeam,
    bowlingTeam: battingTeam === 0 ? 1 : 0,
    runs: 0,
    wickets: 0,
    legalBalls: 0,
    extras: { wides: 0, noBalls: 0, byes: 0, legByes: 0 },
    batters: [],
    bowlers: [],
    fallOfWickets: [],
    partnerships: [],
    overs: [],
    strikerId: null,
    nonStrikerId: null,
    loneBatter: false,
    bowlerId: null,
    previousOverBowlerId: null,
    freeHitNext: false,
    target: chasing ? chasing.runs + 1 : null,
    ended: false,
    endReason: null,
  };
}

function addBatter(inn: InningsState, playerId: string): BatterStats {
  const existing = inn.batters.find((b) => b.playerId === playerId);
  if (existing) {
    existing.retiredHurt = false; // returning after retiring hurt
    return existing;
  }
  const stats: BatterStats = {
    playerId,
    order: inn.batters.length,
    runs: 0,
    balls: 0,
    fours: 0,
    sixes: 0,
    dismissal: null,
    retiredHurt: false,
  };
  inn.batters.push(stats);
  return stats;
}

function setBowler(inn: InningsState, playerId: string): BowlerStats {
  inn.bowlerId = playerId;
  let stats = inn.bowlers.find((b) => b.playerId === playerId);
  if (!stats) {
    stats = {
      playerId,
      order: inn.bowlers.length,
      legalBalls: 0,
      runsConceded: 0,
      wickets: 0,
      maidens: 0,
      dots: 0,
      wides: 0,
      noBalls: 0,
    };
    inn.bowlers.push(stats);
  }
  return stats;
}

function batter(inn: InningsState, id: string): BatterStats {
  return inn.batters.find((b) => b.playerId === id)!;
}

function startPartnership(inn: InningsState) {
  if (inn.strikerId && inn.nonStrikerId) {
    inn.partnerships.push({
      batterIds: [inn.strikerId, inn.nonStrikerId],
      runs: 0,
      legalBalls: 0,
      ended: false,
    });
  }
}

function currentPartnership(inn: InningsState) {
  const p = inn.partnerships[inn.partnerships.length - 1];
  return p && !p.ended ? p : undefined;
}

function swapEnds(inn: InningsState) {
  if (inn.loneBatter) return;
  [inn.strikerId, inn.nonStrikerId] = [inn.nonStrikerId, inn.strikerId];
}

function vacate(inn: InningsState, playerId: string) {
  if (inn.strikerId === playerId) inn.strikerId = null;
  else if (inn.nonStrikerId === playerId) inn.nonStrikerId = null;
  const p = currentPartnership(inn);
  if (p) p.ended = true;
}

/** Last-man-stands: when nobody is left to come in, the survivor bats alone. */
function handleVacancy(inn: InningsState, match: Match) {
  if (!match.settings.lastManStands || inn.superOver) return;
  const survivors = [inn.strikerId, inn.nonStrikerId].filter((x): x is string => x !== null);
  if (survivors.length !== 1) return;
  if (availableBatters(inn, match.teams[inn.battingTeam]).length > 0) return;
  inn.loneBatter = true;
  inn.strikerId = survivors[0];
  inn.nonStrikerId = null;
}

function applyBall(inn: InningsState, ev: BallEvent, match: Match, over: OverContext) {
  const { settings } = match;
  const legal = isLegal(ev.extra);
  const freeHit = inn.freeHitNext;
  const r = ballRuns(ev, settings);
  const striker = batter(inn, inn.strikerId!);
  const bowler = inn.bowlers.find((b) => b.playerId === inn.bowlerId)!;
  const currentOver = inn.overs[inn.overs.length - 1];

  // Team
  inn.runs += r.total;
  inn.extras.wides += r.wides;
  inn.extras.noBalls += r.noBalls;
  inn.extras.byes += r.byes;
  inn.extras.legByes += r.legByes;
  if (legal) inn.legalBalls += 1;

  // Striker (a no-ball counts as a ball faced, a wide does not)
  if (ev.extra !== 'wide') striker.balls += 1;
  striker.runs += r.batter;
  if (ev.boundary && (ev.extra === null || ev.extra === 'noBall')) {
    if (ev.runs === 4) striker.fours += 1;
    if (ev.runs === 6) striker.sixes += 1;
  }

  // Bowler
  bowler.runsConceded += r.conceded;
  bowler.wides += r.wides;
  if (ev.extra === 'noBall') bowler.noBalls += 1;
  if (legal) {
    bowler.legalBalls += 1;
    if (r.conceded === 0) bowler.dots += 1;
  }

  // Partnership & over
  const p = currentPartnership(inn);
  if (p) {
    p.runs += r.total;
    if (legal) p.legalBalls += 1;
  }
  currentOver.runs += r.total;
  currentOver.balls.push({
    eventId: ev.id,
    runs: ev.runs,
    extra: ev.extra,
    boundary: !!ev.boundary,
    wicket: !!ev.wicket,
    legal,
    freeHit,
  });
  over.conceded += r.conceded;

  inn.freeHitNext = settings.freeHit && (ev.extra === 'noBall' || (freeHit && !legal));

  // Strike rotates on odd runs physically run
  if (ev.runs % 2 === 1) swapEnds(inn);

  // Wicket
  if (ev.wicket) {
    const out = batter(inn, ev.wicket.batterId);
    const credit = creditsBowler(ev.wicket.kind);
    out.dismissal = {
      kind: ev.wicket.kind,
      bowlerId: credit ? bowler.playerId : undefined,
      fielderId: ev.wicket.fielderId,
    };
    inn.wickets += 1;
    if (credit) bowler.wickets += 1;
    inn.fallOfWickets.push({
      wicketNumber: inn.wickets,
      score: inn.runs,
      legalBalls: inn.legalBalls,
      batterId: out.playerId,
    });
    vacate(inn, out.playerId);
    handleVacancy(inn, match);
  }

  // End of over
  const legalInOver = currentOver.balls.filter((b) => b.legal).length;
  if (legal && legalInOver === BALLS_PER_OVER) {
    if (over.conceded === 0 && !over.bowlerChanged) bowler.maidens += 1;
    inn.previousOverBowlerId = bowler.playerId;
    inn.bowlerId = null;
    swapEnds(inn);
  }

  // Tournament rule: after a catch the incoming batter takes strike,
  // whatever the runs or the end of the over did to the ends.
  if (
    ev.wicket?.kind === 'caught' &&
    settings.catchNewBatterOnStrike &&
    inn.strikerId !== null &&
    inn.nonStrikerId === null &&
    !inn.loneBatter
  ) {
    inn.nonStrikerId = inn.strikerId;
    inn.strikerId = null;
  }
}

function applyRetire(inn: InningsState, ev: RetireEvent, match: Match) {
  const b = batter(inn, ev.batterId);
  if (ev.kind === 'retiredHurt') {
    b.retiredHurt = true;
  } else {
    b.dismissal = { kind: 'retiredOut' };
    inn.wickets += 1;
    inn.fallOfWickets.push({
      wicketNumber: inn.wickets,
      score: inn.runs,
      legalBalls: inn.legalBalls,
      batterId: b.playerId,
    });
  }
  vacate(inn, b.playerId);
  handleVacancy(inn, match);
}

function checkInningsEnd(inn: InningsState, match: Match) {
  if (inn.ended) return;
  const team = match.teams[inn.battingTeam];
  const vacant = inn.strikerId === null || (inn.nonStrikerId === null && !inn.loneBatter);
  let reason: InningsState['endReason'] = null;

  if (inn.target !== null && inn.runs >= inn.target) reason = 'targetReached';
  else if (inn.wickets >= inn.wicketsLimit) reason = 'allOut';
  else if (vacant && availableBatters(inn, team).length === 0) reason = 'allOut';
  else if (inn.legalBalls >= inn.oversLimit * BALLS_PER_OVER) reason = 'oversComplete';

  if (reason) {
    inn.ended = true;
    inn.endReason = reason;
  }
}

function computePhase(innings: InningsState[], match: Match): Phase {
  const cur = innings[innings.length - 1];
  if (!cur) return 'needOpeners';
  if (cur.ended) {
    if (cur.index % 2 === 0) return 'inningsBreak';
    const tied = cur.runs === innings[cur.index - 1].runs;
    return tied && match.settings.superOver ? 'superOverBreak' : 'completed';
  }
  if (cur.strikerId === null || (cur.nonStrikerId === null && !cur.loneBatter)) return 'needBatter';
  if (cur.bowlerId === null) return 'needBowler';
  return 'inPlay';
}

/* -------------------------------- Validation ------------------------------- */

export type ValidationError =
  | 'wrongPhase'
  | 'samePlayer'
  | 'notInTeam'
  | 'invalidRuns'
  | 'invalidBoundary'
  | 'dismissalNotAllowed'
  | 'batterNotAtCrease'
  | 'batterNotAvailable'
  | 'bowlerNotEligible'
  | 'reviewsOff'
  | 'noReviewLeft'
  /** The scorer finished the match: the score is locked. */
  | 'matchLocked'
  /** Balls have been bowled: the side batting first can no longer change. */
  | 'tossAfterPlay';

/** Returns why `input` cannot be applied in `state`, or null if it can. */
export function validateEvent(
  match: Match,
  state: MatchState,
  input: MatchEventInput,
): ValidationError | null {
  const { phase, current: inn } = state;
  const inTeam = (team: number, id: string) => match.teams[team].players.some((p) => p.id === id);

  switch (input.type) {
    case 'inningsStart': {
      if (phase !== 'needOpeners' && phase !== 'inningsBreak' && phase !== 'superOverBreak') {
        return 'wrongPhase';
      }
      const bat = battingTeamFor(state.innings.length, match.toss, state.innings);
      if (input.strikerId === input.nonStrikerId) return 'samePlayer';
      if (!inTeam(bat, input.strikerId) || !inTeam(bat, input.nonStrikerId)) return 'notInTeam';
      if (!inTeam(1 - bat, input.bowlerId)) return 'notInTeam';
      return null;
    }
    case 'ball': {
      if (phase !== 'inPlay' || !inn) return 'wrongPhase';
      if (!Number.isInteger(input.runs) || input.runs < 0 || input.runs > 10) return 'invalidRuns';
      if (input.boundary && input.runs !== 4 && input.runs !== 6) return 'invalidBoundary';
      // With six out on, a six is not possible: it is recorded as a dismissal.
      if (match.settings.sixOut && input.boundary && input.runs === 6) return 'invalidBoundary';
      if (input.wicket) {
        const w = input.wicket;
        if (
          !allowedDismissals(input.extra, inn.freeHitNext, match.settings.sixOut).includes(w.kind)
        ) {
          return 'dismissalNotAllowed';
        }
        if (w.kind === 'sixOut' && input.runs !== 0) return 'invalidRuns';
        if (w.batterId !== inn.strikerId && w.batterId !== inn.nonStrikerId) {
          return 'batterNotAtCrease';
        }
        if (strikerOnly(w.kind) && w.batterId !== inn.strikerId) return 'batterNotAtCrease';
        if (w.fielderId && !inTeam(inn.bowlingTeam, w.fielderId)) return 'notInTeam';
      }
      return null;
    }
    case 'newBatter':
      if (phase !== 'needBatter' || !inn) return 'wrongPhase';
      if (!availableBatters(inn, match.teams[inn.battingTeam]).includes(input.batterId)) {
        return 'batterNotAvailable';
      }
      return null;
    case 'newBowler': {
      if ((phase !== 'needBowler' && phase !== 'inPlay') || !inn) return 'wrongPhase';
      if (input.bowlerId === inn.bowlerId) return 'bowlerNotEligible';
      const e = bowlerEligibility(inn, match.teams[inn.bowlingTeam], match.settings).find(
        (x) => x.playerId === input.bowlerId,
      );
      if (!e) return 'notInTeam';
      if (e.blocked) return 'bowlerNotEligible';
      return null;
    }
    case 'retire':
      if ((phase !== 'inPlay' && phase !== 'needBowler') || !inn) return 'wrongPhase';
      if (input.batterId !== inn.strikerId && input.batterId !== inn.nonStrikerId) {
        return 'batterNotAtCrease';
      }
      return null;
    case 'swapStrike':
      if ((phase !== 'inPlay' && phase !== 'needBowler') || !inn || inn.loneBatter) {
        return 'wrongPhase';
      }
      return null;
    case 'penalty':
      if (!duringInnings(phase) || !inn) return 'wrongPhase';
      if (!Number.isInteger(input.runs) || input.runs === 0 || Math.abs(input.runs) > 10) {
        return 'invalidRuns';
      }
      return null;
    case 'review': {
      if (!state.reviewsLeft) return 'reviewsOff';
      if (!duringInnings(phase) || !inn) return 'wrongPhase';
      if (input.team !== 0 && input.team !== 1) return 'notInTeam';
      if (state.reviewsLeft[input.team as TeamIndex] <= 0) return 'noReviewLeft';
      return null;
    }
    case 'endInnings':
      if (!duringInnings(phase)) return 'wrongPhase';
      return null;
  }
}

function duringInnings(phase: Phase): boolean {
  return phase === 'inPlay' || phase === 'needBowler' || phase === 'needBatter';
}

/** Appends an event if it is valid. Returns the new match or the error. */
export function addEvent(
  match: Match,
  input: MatchEventInput,
  meta: { id: string; at: number },
): { match: Match } | { error: ValidationError } {
  if (isMatchLocked(match)) return { error: 'matchLocked' };
  const error = validateEvent(match, deriveMatchState(match), input);
  if (error) return { error };
  const event = { ...input, ...meta } as MatchEvent;
  return {
    match: {
      ...match,
      events: [...match.events, event],
      updatedAt: meta.at,
      rev: (match.rev ?? 0) + 1,
    },
  };
}

/** Removes the most recent event. */
export function undoLastEvent(match: Match, at: number): Match {
  if (match.events.length === 0 || isMatchLocked(match)) return match;
  return {
    ...match,
    events: match.events.slice(0, -1),
    updatedAt: at,
    rev: (match.rev ?? 0) + 1,
  };
}

/**
 * Sets (or clears, with null) the Man of the Match. Counts as a change like a
 * ball, so the new choice syncs to every phone. Only a player of the match
 * can be chosen.
 */
export function setManOfTheMatch(match: Match, playerId: string | null, at: number): Match {
  const current = match.manOfTheMatch ?? null;
  if (playerId === current) return match;
  if (playerId !== null && !match.teams.some((t) => t.players.some((p) => p.id === playerId)))
    return match;
  const next: Match = { ...match, updatedAt: at, rev: (match.rev ?? 0) + 1 };
  if (playerId === null) delete next.manOfTheMatch;
  else next.manOfTheMatch = playerId;
  return next;
}

/** The scorer has finished the match, so its score can't change. */
export function isMatchLocked(match: Match): boolean {
  return typeof match.finishedAt === 'number';
}

/**
 * Finishes the match and locks its score. Only a match with a result can be
 * finished. Counts as a change like a ball, so the lock syncs to every phone.
 */
export function finishMatch(match: Match, at: number): Match {
  if (isMatchLocked(match) || deriveMatchState(match).phase !== 'completed') return match;
  return { ...match, finishedAt: at, updatedAt: at, rev: (match.rev ?? 0) + 1 };
}

/** Super admin only: unlocks a finished match so its score can be corrected. */
export function reopenMatch(match: Match, at: number): Match {
  if (!isMatchLocked(match)) return match;
  const next: Match = { ...match, updatedAt: at, rev: (match.rev ?? 0) + 1 };
  delete next.finishedAt;
  return next;
}

/* ---------------------------- Correcting a bowler --------------------------- */

/** The event that brought on the bowler of the current (or just finished) over. */
function lastBowlerEventIndex(match: Match): number {
  for (let i = match.events.length - 1; i >= 0; i--) {
    const t = match.events[i].type;
    if (t === 'newBowler' || t === 'inningsStart') return i;
  }
  return -1;
}

/**
 * Who the scorer may name instead of the bowler of the current over (or of
 * the over just finished, while the next bowler is still to be chosen): the
 * same rules as when that bowler came on. Null when there is nothing to correct.
 */
export function bowlerCorrection(
  match: Match,
): { bowlerId: string; options: { playerId: string; blocked: BowlerBlockReason | null }[] } | null {
  if (isMatchLocked(match)) return null;
  const state = deriveMatchState(match);
  const inn = state.current;
  if (!inn || (state.phase !== 'inPlay' && state.phase !== 'needBowler')) return null;
  const i = lastBowlerEventIndex(match);
  if (i < 0) return null;
  const ev = match.events[i] as NewBowlerEvent | InningsStartEvent;
  const prefix: Match = { ...match, events: match.events.slice(0, i) };
  const before = deriveMatchState(prefix);
  const team = match.teams[inn.bowlingTeam];
  const options =
    ev.type === 'newBowler' && before.current
      ? bowlerEligibility(before.current, team, match.settings).filter(
          // Mid-over: the bowler being replaced can't take over from themselves
          (o) => o.playerId !== before.current!.bowlerId,
        )
      : team.players.map((p) => ({ playerId: p.id, blocked: null }));
  return { bowlerId: ev.bowlerId, options: options.filter((o) => o.playerId !== ev.bowlerId) };
}

/**
 * The wrong bowler was chosen: every ball since they came on goes to
 * `bowlerId` instead, as if the right one had been picked. Counts as a
 * change like a ball, so it syncs to every phone.
 */
export function correctBowler(
  match: Match,
  bowlerId: string,
  at: number,
): { match: Match } | { error: ValidationError } {
  if (isMatchLocked(match)) return { error: 'matchLocked' };
  const fix = bowlerCorrection(match);
  if (!fix) return { error: 'wrongPhase' };
  const option = fix.options.find((o) => o.playerId === bowlerId);
  if (!option) return { error: bowlerId === fix.bowlerId ? 'bowlerNotEligible' : 'notInTeam' };
  if (option.blocked) return { error: 'bowlerNotEligible' };
  const i = lastBowlerEventIndex(match);
  const events = match.events.slice();
  events[i] = { ...events[i], bowlerId } as MatchEvent;
  return { match: { ...match, events, updatedAt: at, rev: (match.rev ?? 0) + 1 } };
}

/* ---------------------------- Correcting a batter --------------------------- */

function inningsStartIndex(match: Match): number {
  for (let i = match.events.length - 1; i >= 0; i--) {
    if (match.events[i].type === 'inningsStart') return i;
  }
  return -1;
}

/**
 * Batters of the current innings who can be corrected (everyone who has come
 * in, out or not), and the players who can be named instead (those who
 * haven't batted yet). Null when there is nothing to correct.
 */
export function batterCorrection(match: Match): { batters: string[]; options: string[] } | null {
  if (isMatchLocked(match)) return null;
  const state = deriveMatchState(match);
  const inn = state.current;
  if (!inn || !duringInnings(state.phase)) return null;
  const batters = inn.batters.map((b) => b.playerId);
  const options = match.teams[inn.battingTeam].players
    .map((p) => p.id)
    .filter((id) => !batters.includes(id));
  return batters.length && options.length ? { batters, options } : null;
}

/** The same event with batter `from` named `to` instead. */
function renameBatter(ev: MatchEvent, from: string, to: string): MatchEvent {
  const swap = (id: string) => (id === from ? to : id);
  switch (ev.type) {
    case 'inningsStart':
      return { ...ev, strikerId: swap(ev.strikerId), nonStrikerId: swap(ev.nonStrikerId) };
    case 'newBatter':
    case 'retire':
      return { ...ev, batterId: swap(ev.batterId) };
    case 'ball':
      return ev.wicket
        ? { ...ev, wicket: { ...ev.wicket, batterId: swap(ev.wicket.batterId) } }
        : ev;
    default:
      return ev;
  }
}

/**
 * The scorer entered the wrong batter: everything `fromId` did in this innings
 * (runs, balls, how out) goes to `toId`, who hasn't batted yet. Counts as a
 * change like a ball, so it syncs to every phone.
 */
export function correctBatter(
  match: Match,
  fromId: string,
  toId: string,
  at: number,
): { match: Match } | { error: ValidationError } {
  if (isMatchLocked(match)) return { error: 'matchLocked' };
  const fix = batterCorrection(match);
  if (!fix) return { error: 'wrongPhase' };
  if (!fix.batters.includes(fromId)) return { error: 'batterNotAtCrease' };
  if (!fix.options.includes(toId)) return { error: 'batterNotAvailable' };
  const start = inningsStartIndex(match);
  const events = match.events.map((ev, i) => (i < start ? ev : renameBatter(ev, fromId, toId)));
  // Replay the innings so the corrected score still follows every rule
  let check: Match = { ...match, events: events.slice(0, start) };
  for (const ev of events.slice(start)) {
    const res = addEvent(check, ev, { id: ev.id, at: ev.at });
    if ('error' in res) return res;
    check = res.match;
  }
  return { match: { ...match, events, updatedAt: at, rev: (match.rev ?? 0) + 1 } };
}

/* ------------------------------ Changing the toss --------------------------- */

/**
 * What the scorer may change about the toss. Who won it and what they chose
 * can be fixed any time while the side batting first stays the same. The
 * sides can swap only before a ball is bowled (the openers are then chosen
 * again). Null when the match is finished and locked.
 */
export function tossChange(match: Match): { canSwapSides: boolean } | null {
  if (isMatchLocked(match)) return null;
  const canSwapSides = match.events.every(
    (e) => e.type === 'inningsStart' || e.type === 'swapStrike' || e.type === 'newBowler',
  );
  return { canSwapSides };
}

/** Records the corrected toss. Counts as a change like a ball, so it syncs to every phone. */
export function changeToss(
  match: Match,
  toss: Toss,
  at: number,
): { match: Match } | { error: ValidationError } {
  const change = tossChange(match);
  if (!change) return { error: 'matchLocked' };
  if (toss.winner === match.toss.winner && toss.decision === match.toss.decision) {
    return { match };
  }
  const sameSides = battingTeamFor(0, toss) === battingTeamFor(0, match.toss);
  if (!sameSides && !change.canSwapSides) return { error: 'tossAfterPlay' };
  return {
    match: {
      ...match,
      toss: { winner: toss.winner, decision: toss.decision },
      // The other side bats first now: its openers have to be chosen
      events: sameSides ? match.events : [],
      updatedAt: at,
      rev: (match.rev ?? 0) + 1,
    },
  };
}
