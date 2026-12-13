import { generatePuzzle, type Puzzle } from './puzzle.ts'
import { freshSession, hintFor, inspect, skipOpening, type GameSession, type Mark } from './session.ts'
import type { RankedAttempt } from './leaderboardContract.ts'

// Keep the saved v1 format stable. Only one mode is active in the UI at a time.
export type GameMode =
  | { kind: 'choosing'; requestId: string }
  | { kind: 'standard' }
  | { kind: 'ranked'; attempt: RankedAttempt; forfeit?: 'hint' | 'reset' }
  | { kind: 'replay' }

export function modeFor(game: GameSession, replay: boolean): GameMode {
  if (replay) return { kind: 'replay' }
  if (game.choosing) return { kind: 'choosing', requestId: game.choosing }
  if (game.ranked) return { kind: 'ranked', attempt: game.ranked, forfeit: game.rankedForfeit }
  return { kind: 'standard' }
}

export type GameState = {
  game: GameSession
  puzzle: Puzzle
  position: ReturnType<typeof inspect>
  hint: ReturnType<typeof hintFor>
  queueCaughtUp: boolean
  replay: boolean
}

export type GameAction =
  | { type: 'restore'; state: GameState }
  | { type: 'start'; game: GameSession; caughtUp?: boolean }
  | { type: 'cycle'; cell: number; elapsedMs: number }
  | { type: 'crossOut'; cells: ReadonlySet<number>; elapsedMs: number }
  | { type: 'undo' | 'hint'; elapsedMs: number }
  | { type: 'reset' }
  | { type: 'promoted'; board: number; opening: boolean; elapsedMs: number }
  | { type: 'dismissOpening'; dismissed: boolean }
  | { type: 'verified'; attempt: string }

const cycleMark: Record<Mark, Mark> = { empty: 'x', x: 'queen', queen: 'empty' }

function changeMarks(state: GameState, marks: Mark[], history: GameSession['history'], elapsedMs: number): GameState {
  const position = inspect(state.puzzle, marks)
  let game = { ...state.game, marks, history, finished: position.won, elapsedMs }
  if (state.game.finished && !state.replay && !game.ranked && !position.won) {
    game = { ...skipOpening(game, 'replay'), dismissedPromotion: false }
  }
  return { ...state, game, position, hint: null }
}

export function gameReducer(state: GameState, action: GameAction): GameState {
  const { game, puzzle, replay } = state
  switch (action.type) {
    case 'restore': return action.state
    case 'start': {
      const next = action.game
      const layout = game.seed === next.seed ? puzzle : generatePuzzle(next.seed)
      return { game: next, puzzle: layout, position: inspect(layout, next.marks), replay, hint: null, queueCaughtUp: !!action.caughtUp }
    }
    case 'cycle': {
      const previous = game.marks[action.cell]
      if (!previous || game.finished || game.choosing) return state
      const marks = [...game.marks]
      marks[action.cell] = cycleMark[previous]
      return changeMarks(state, marks, [...game.history, { cell: action.cell, previous }], action.elapsedMs)
    }
    case 'crossOut': {
      if (game.finished || game.choosing) return state
      const marks = [...game.marks]
      const history = [...game.history]
      for (const cell of action.cells) {
        if (marks[cell] !== 'empty') continue
        marks[cell] = 'x'
        history.push({ cell, previous: 'empty', continuesStroke: history.length > game.history.length })
      }
      return history.length === game.history.length ? state : changeMarks(state, marks, history, action.elapsedMs)
    }
    case 'undo': {
      if (!game.history.length || (game.ranked && game.finished)) return state
      const marks = [...game.marks]
      let start = game.history.length
      do {
        const change = game.history[--start]!
        marks[change.cell] = change.previous
        if (!change.continuesStroke) break
      } while (start > 0)
      return changeMarks(state, marks, game.history.slice(0, start), action.elapsedMs)
    }
    case 'hint': {
      if (game.finished || game.choosing) return state
      const hint = hintFor(puzzle, game.marks)
      if (!hint) return state
      const next = { ...game, elapsedMs: action.elapsedMs }
      if (game.ranked) next.rankedForfeit ??= 'hint'
      return { ...state, hint, game: replay || game.ranked ? next : skipOpening(next, 'hint') }
    }
    case 'reset': {
      if (game.choosing || (game.ranked && game.finished)) return state
      let next = freshSession(game.seed, game.number)
      if (game.ranked) {
        next.ranked = game.ranked
        next.rankedForfeit = game.rankedForfeit ?? 'reset'
      } else if (!replay) next = skipOpening(next, 'reset')
      if (game.promoted) {
        next.promoted = game.promoted
        next.openingHandled = game.openingHandled
      }
      return { ...state, game: next, hint: null, position: inspect(puzzle, next.marks), queueCaughtUp: false }
    }
    case 'promoted': {
      if (replay || game.ranked || game.choosing) return state
      const next = { ...game, promoted: action.board, elapsedMs: game.finished ? game.elapsedMs : action.elapsedMs }
      if (action.opening) {
        next.openingHandled = true
        next.dismissedPromotion = true
      }
      return { ...state, game: next }
    }
    case 'dismissOpening':
      return { ...state, game: { ...game, dismissedPromotion: action.dismissed } }
    case 'verified':
      if (game.ranked?.id !== action.attempt || !game.finished || game.rankedForfeit) return state
      return { ...state, game: { ...game, rankedVerified: true } }
  }
}
