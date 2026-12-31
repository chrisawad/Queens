import { generatePuzzle, type Puzzle } from './puzzle.ts'
import { hintFor, inspect, type GameSession, type Mark } from './session.ts'
import { applyLeaderboardAction, skipOpening, usedHint, type LeaderboardAction } from '@chrisawad/leaderboard'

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
  | { type: 'undo' | 'hint' | 'reset'; elapsedMs: number }
  | LeaderboardAction

const cycleMark: Record<Mark, Mark> = { empty: 'x', x: 'queen', queen: 'empty' }

function changeMarks(state: GameState, marks: Mark[], history: GameSession['history'], elapsedMs: number): GameState {
  const position = inspect(state.puzzle, marks)
  let game = { ...state.game, marks, history, finished: position.won, elapsedMs }
  if (state.game.finished && !state.replay && !game.ranked && !position.won) {
    game = { ...skipOpening(game, 'replay'), dismissedPromotion: false }
  }
  // A single deduction may cover several taps or strokes. Leave its remaining
  // targets visible until the player finishes it or makes a different move.
  const prior = state.hint
  if (prior?.action === 'exclude' && history.length > state.game.history.length &&
      marks.every((mark, i) => mark === state.game.marks[i] || (mark === 'x' && prior.targets.includes(i)))) {
    const targets = prior.targets.filter(cell => marks[cell] === 'empty')
    if (targets.length) return { ...state, game, position, hint: { ...prior, cell: targets[0]!, targets } }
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
      return { ...state, hint, game: usedHint(next, replay) }
    }
    case 'reset': {
      if (game.choosing || (game.ranked && game.finished)) return state
      const cleared = changeMarks(state, game.marks.map(() => 'empty'), [], action.elapsedMs)
      return { ...cleared, queueCaughtUp: false }
    }
    case 'promoted':
    case 'dismissOpening':
    case 'verified': {
      const next = applyLeaderboardAction(game, action, replay)
      return next === game ? state : { ...state, game: next }
    }
  }
}
