import type { BoardRules, BoardSeed, OpeningSolve, RankedAttempt } from './contract.ts'

// Older saves may have lost eligibility when Reset also restarted the clock.
type OpeningSkipReason = 'hint' | 'reset' | 'replay'

export interface LeaderboardRun<Seed extends BoardSeed> {
  seed: Seed
  finished: boolean
  elapsedMs: number
  choosing?: string
  ranked?: RankedAttempt
  rankedVerified?: true
  rankedForfeit?: 'hint' | 'reset'
  promoted?: number
  standardRun?: string
  dismissedPromotion?: boolean
  openingHandled?: boolean
  openingSkipped?: OpeningSkipReason
}

export type GameMode =
  | { kind: 'choosing'; requestId: string }
  | { kind: 'standard' }
  | { kind: 'ranked'; attempt: RankedAttempt; forfeit?: 'hint' | 'reset' }
  | { kind: 'replay' }

export function modeFor(game: LeaderboardRun<BoardSeed>, replay: boolean): GameMode {
  if (replay) return { kind: 'replay' }
  if (game.choosing) return { kind: 'choosing', requestId: game.choosing }
  if (game.ranked) return { kind: 'ranked', attempt: game.ranked, forfeit: game.rankedForfeit }
  return { kind: 'standard' }
}

export type LeaderboardAction =
  | { type: 'promoted'; board: number; opening: boolean; elapsedMs: number }
  | { type: 'dismissOpening'; dismissed: boolean }
  | { type: 'verified'; attempt: string }

export function applyLeaderboardAction<Game extends LeaderboardRun<BoardSeed>>(
  game: Game, action: LeaderboardAction, replay: boolean,
): Game {
  if (replay || game.choosing) return game
  switch (action.type) {
    case 'promoted': {
      if (game.ranked) return game
      const next = { ...game, promoted: action.board, elapsedMs: game.finished ? game.elapsedMs : action.elapsedMs }
      if (action.opening) {
        next.openingHandled = true
        next.dismissedPromotion = true
      }
      return next
    }
    case 'dismissOpening':
      return { ...game, dismissedPromotion: action.dismissed }
    case 'verified':
      if (game.ranked?.id !== action.attempt || !game.finished || game.rankedForfeit) return game
      return { ...game, rankedVerified: true }
  }
}

export function randomKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), n => n.toString(16).padStart(2, '0')).join('')
}

function isOpeningSkipReason(value: unknown): value is OpeningSkipReason {
  return value === 'hint' || value === 'reset' || value === 'replay'
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
}

export function validLeaderboardRun<Seed extends BoardSeed>(
  data: unknown, rules: BoardRules<Seed>,
): data is LeaderboardRun<Seed> {
  return isRecord(data) && rules.isSeed(data.seed)
    && typeof data.elapsedMs === 'number' && Number.isFinite(data.elapsedMs) && data.elapsedMs >= 0
    && typeof data.finished === 'boolean'
    && (data.choosing === undefined || (typeof data.choosing === 'string' && /^[0-9a-f]{64}$/.test(data.choosing)))
    && (data.ranked === undefined || (isRecord(data.ranked) && typeof data.ranked.id === 'string'
      && /^[0-9a-f]{64}$/.test(data.ranked.id) && data.ranked.version === rules.version
      && isIntegerInRange(data.ranked.board, 1, Number.MAX_SAFE_INTEGER)
      && isIntegerInRange(data.ranked.localStart, 1, Number.MAX_SAFE_INTEGER)))
    && !(data.choosing && data.ranked)
    && (data.rankedVerified === undefined || (data.rankedVerified === true && data.ranked !== undefined && !data.rankedForfeit))
    && (data.rankedForfeit === undefined || (data.ranked !== undefined && (data.rankedForfeit === 'hint' || data.rankedForfeit === 'reset')))
    && (data.promoted === undefined || isIntegerInRange(data.promoted, 1, Number.MAX_SAFE_INTEGER))
    && (data.standardRun === undefined || (typeof data.standardRun === 'string' && /^[0-9a-f]{64}$/.test(data.standardRun)))
    && (data.dismissedPromotion === undefined || typeof data.dismissedPromotion === 'boolean')
    && (data.openingHandled === undefined || typeof data.openingHandled === 'boolean')
    && (data.openingSkipped === undefined || isOpeningSkipReason(data.openingSkipped))
}

export function skipOpening<Game extends LeaderboardRun<BoardSeed>>(game: Game, reason: 'hint' | 'replay'): Game {
  return { ...game, standardRun: undefined, openingSkipped: game.openingSkipped ?? reason }
}

export function usedHint<Game extends LeaderboardRun<BoardSeed>>(game: Game, replay: boolean): Game {
  if (replay) return game
  if (game.ranked) return { ...game, rankedForfeit: game.rankedForfeit ?? 'hint' }
  return skipOpening(game, 'hint')
}

// New tabs may resume a run, but a later play of the same puzzle cannot post a second opening.
export function createScoring<Seed extends BoardSeed>({ namespace, version }: { namespace: string; version: number }) {
  // Preserve the original numeric keys and keep string IDs distinct on the same origin.
  const runKey = (seed: Seed) => namespace + '.standard.firstRun.v' + version + '.' + (typeof seed === 'string' ? 's:' + seed : seed)

  function startStandard(game: LeaderboardRun<Seed>, run: string) {
    try {
      const key = runKey(game.seed)
      if (localStorage.getItem(key) === null) localStorage.setItem(key, run)
      if (localStorage.getItem(key) === run) game.standardRun = run
      else game.openingSkipped = 'replay'
    } catch { /* Play still works without persistent storage. */ }
  }

  function eligibleOpening(game: LeaderboardRun<Seed>) {
    if (!game.finished || !game.standardRun || game.ranked || game.openingHandled || game.openingSkipped) return false
    try { return localStorage.getItem(runKey(game.seed)) === game.standardRun } catch { return false }
  }

  function openingSolve<Proof extends object>(game: LeaderboardRun<Seed>, proof: () => Proof): OpeningSolve<Proof> | undefined {
    if (!eligibleOpening(game)) return
    return { elapsedMs: Math.max(1, Math.round(game.elapsedMs)), firstRun: true, hintsUsed: false, proof: proof() }
  }

  function scoreStatus(game: LeaderboardRun<Seed>, replay: boolean, savedName: () => string) {
    const timedAttempt = game.rankedForfeit ? undefined : game.ranked
    const canPostOpening = !replay && eligibleOpening(game)
    const openingName = canPostOpening && !game.dismissedPromotion ? savedName() : ''
    const canShowOpening = canPostOpening && Boolean(game.promoted || openingName)
    const autoPromote = game.finished && !replay && !game.ranked && !game.promoted
    return { timedAttempt, canPostOpening, openingName, canShowOpening, autoPromote }
  }

  function openingSkipReason(game: LeaderboardRun<Seed>) {
    if (game.openingSkipped) return game.openingSkipped
    if (game.standardRun) {
      try {
        const reason = localStorage.getItem(runKey(game.seed))
        if (isOpeningSkipReason(reason)) return reason
      } catch { /* Use the untracked-run explanation. */ }
    }
    return 'untracked' as const
  }

  function saveSkippedOpening(game: LeaderboardRun<Seed>) {
    if (!game.openingSkipped) return
    try { localStorage.setItem(runKey(game.seed), game.openingSkipped) } catch { /* Keep it in the session. */ }
  }

  return { startStandard, eligibleOpening, openingSolve, scoreStatus, openingSkipReason, saveSkippedOpening }
}
