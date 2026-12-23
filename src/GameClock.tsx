import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { Crown, Icon } from './Icons'
import { checkpointSession, type GameSession } from './session'
import { formatTime } from './RankedPlay'

// Keep ticks local to the timer. Moves and saves read the precise time between ticks.
export function GameClock({ game, paused, currentTime }: {
  game: GameSession; paused: boolean; currentTime: RefObject<() => number>
}) {
  const [display, setDisplay] = useState(game.elapsedMs)
  const lastPosition = useRef({ game, elapsedMs: game.elapsedMs })
  const ranked = game.rankedForfeit ? undefined : game.ranked
  // A replay can restart on the same seed. Reset the visible clock before its first paint.
  useLayoutEffect(() => {
    let bank = lastPosition.current.game === game ? lastPosition.current.elapsedMs : game.elapsedMs
    let started: number | null = null
    let timer: number | undefined
    // Ranked time keeps advancing even when the display is paused or hidden.
    const read = () => ranked
      ? (game.finished ? game.elapsedMs : Math.max(0, Date.now() - ranked.localStart))
      : bank + (started === null ? 0 : performance.now() - started)
    currentTime.current = read
    const checkpoint = () => checkpointSession(game, read())
    const tick = (save = true) => {
      const elapsedMs = read()
      setDisplay(elapsedMs)
      if (save) checkpointSession(game, elapsedMs)
      if (started !== null) timer = window.setTimeout(tick, Math.ceil(1000 - elapsedMs % 1000))
    }
    const restart = (save: boolean) => {
      window.clearTimeout(timer)
      bank = read()
      started = document.hidden || game.finished || game.choosing || (paused && !ranked) ? null : performance.now()
      tick(save)
    }
    const visibility = () => restart(true)
    // A gameplay change was saved on commit. Persist the clock only on a pause or a real tick.
    restart(paused && !ranked && !game.finished && !game.choosing)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('pagehide', checkpoint)
    return () => {
      lastPosition.current = { game, elapsedMs: read() }
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('pagehide', checkpoint)
    }
  }, [currentTime, game, paused, ranked])
  return <div className="timer" role="timer" aria-label={ranked ? 'Leaderboard elapsed time' : 'Elapsed time'}>
    {ranked ? <Crown gold /> : <Icon name="time" />}{formatTime(display)}</div>
}
