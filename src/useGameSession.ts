import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react'
import { gameReducer, type GameAction, type GameState } from './gameState'
import { modeFor, type RankedAttempt } from '@chrisawad/leaderboard'
import { freshSession, nextSeed, randomKey, replaySeed, restoreSession, savedElsewhere, saveSession, startStandard } from './session'

function initialState(): GameState {
  return { ...restoreSession(), hint: null, queueCaughtUp: false, replay: replaySeed !== null }
}

export function useGameSession(onRestore: () => void) {
  const [state, dispatch] = useReducer(gameReducer, undefined, initialState)
  const { game, replay } = state
  const currentGame = useRef(game)
  const currentTime = useRef(() => game.elapsedMs)

  const sync = useCallback((compare: 'game' | 'snapshot' = 'game') => {
    if (!savedElsewhere(compare)) return false
    const restored = initialState()
    currentGame.current = restored.game
    dispatch({ type: 'restore', state: restored })
    onRestore()
    return true
  }, [onRestore])

  // Both dispatched actions and network completions must still own this save.
  useLayoutEffect(() => {
    if (sync()) return
    currentGame.current = game
    saveSession(game)
  }, [game, sync])

  useEffect(() => {
    // A storage event can be another tab's in-flight chooser. Only resume on activation
    // or before an action, so background tabs never start a second queue request.
    const resume = () => { if (!document.hidden) sync('snapshot') }
    const listeners = new AbortController()
    const opts = { signal: listeners.signal }
    window.addEventListener('focus', resume, opts)
    window.addEventListener('pageshow', resume, opts)
    document.addEventListener('visibilitychange', resume, opts)
    return () => listeners.abort()
  }, [sync])

  const send = useCallback((action: GameAction) => {
    if (!sync()) dispatch(action)
  }, [sync])

  const choosing = game.choosing
  const chooseMode = useCallback((start?: { seed: number; attempt: RankedAttempt } | null) => {
    const current = currentGame.current
    if (!choosing || current.choosing !== choosing || sync()) return
    const next = freshSession(start?.seed ?? current.seed, current.number)
    if (start) next.ranked = start.attempt
    else startStandard(next, choosing)
    dispatch({ type: 'start', game: next, caughtUp: start === null })
  }, [choosing, sync])

  function startBoard() {
    if (sync()) return
    if (replay) {
      dispatch({ type: 'start', game: freshSession(game.seed, game.number) })
      return
    }
    let seed: number
    do { seed = nextSeed() } while (seed === game.seed)
    const next = freshSession(seed, game.number + 1)
    if (navigator.onLine) next.choosing = randomKey()
    else startStandard(next, randomKey())
    dispatch({ type: 'start', game: next })
  }
  return { ...state, mode: modeFor(game, replay), currentGame, currentTime, send, startBoard, chooseMode }
}
