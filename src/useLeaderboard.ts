import { useCallback, useEffect, useRef, useState } from 'react'
import { eligibleOpening, inspect, savedElsewhere, scoring, type GameSession } from './session'
import { leaderboard } from './queensLeaderboard'
import { messageFor, openingSkipExplanation } from './RankedPlay'
import type { Standings } from '@chrisawad/leaderboard'
import type { useGameSession } from './useGameSession'

export function useLeaderboard(session: ReturnType<typeof useGameSession>, showScores: (notice?: string) => void) {
  const { currentGame, currentTime, game, puzzle, send, replay: isReplay } = session
  const [promotion, setPromotion] = useState('')
  const [promoting, setPromoting] = useState(false)
  const promotionPending = useRef(false)
  const { ranked, rankedForfeit } = game
  const { timedAttempt, canPostOpening, openingName, canShowOpening, autoPromote } =
    scoring.scoreStatus(game, isReplay, leaderboard.savedName)
  const promotionFailed = autoPromote && Boolean(promotion) && !canShowOpening
  const standardScoreNotice = !ranked && game.finished && game.promoted && !game.openingHandled && !canPostOpening
    ? `This board is on the leaderboard. Your time wasn’t posted because ${openingSkipExplanation(game)}.`
    : ''
  const rankedScoreNotice = rankedForfeit
    ? `Your time wasn’t posted because ${rankedForfeit === 'hint' ? 'you used a hint' : 'the timer was restarted'}.`
    : ''

  // Dialogs can close and reopen while the Worker is still verifying this attempt.
  const pending = useRef<{ id: string; request: Promise<Standings> } | null>(null)
  function verifyScore() {
    if (!timedAttempt || !game.finished) throw new Error('There is no pending score.')
    const { id } = timedAttempt
    if (pending.current?.id === id) return pending.current.request
    const request = leaderboard.submit(timedAttempt, game.seed, { regions: puzzle.regions, queens: session.position.queens }, game.elapsedMs)
      .then(scores => {
        if (currentGame.current.ranked?.id === id) send({ type: 'verified', attempt: id })
        return scores
      })
      .finally(() => {
        if (pending.current?.id === id) pending.current = null
      })
    pending.current = { id, request }
    return request
  }

  const promoteBoard = useCallback(async (session: GameSession, name?: string) => {
    if (isReplay || promotionPending.current || savedElsewhere()) return
    const sameBoard = (current: GameSession) =>
      current.seed === session.seed && current.number === session.number && !current.ranked && !current.choosing
    promotionPending.current = true
    setPromoting(true)
    setPromotion('')
    try {
      const opening = name ? scoring.openingSolve(session, () => ({
        regions: puzzle.regions, queens: inspect(puzzle, session.marks).queens,
      })) : undefined
      const result = await leaderboard.promote(session.seed, opening, opening ? name : undefined)
      const current = currentGame.current
      if (!sameBoard(current) || savedElsewhere()) return
      send({ type: 'promoted', board: result.id, opening: !!opening, elapsedMs: currentTime.current() })
      if (current.finished && (opening || !eligibleOpening(current))) {
        if (!opening) {
          showScores(`Board added to the leaderboard. Your time wasn’t posted because ${openingSkipExplanation(current)}.`)
        } else {
          showScores(result.openingPosted
            ? (session.promoted ? 'Opening time posted.' : 'Board added to the leaderboard.')
            : 'This board is already on the leaderboard. Your time wasn’t posted because another player promoted it first.')
        }
      }
    } catch (error) {
      if (sameBoard(currentGame.current) && !savedElsewhere()) setPromotion(messageFor(error))
    } finally {
      promotionPending.current = false
      setPromoting(false)
    }
  }, [currentGame, currentTime, isReplay, puzzle, send, showScores])
  useEffect(() => {
    if (!promoting && !promotion && (autoPromote || openingName)) void promoteBoard(game, openingName || undefined)
  }, [autoPromote, game, openingName, promoteBoard, promoting, promotion])

  function setOpeningDismissed(dismissed: boolean) {
    send({ type: 'dismissOpening', dismissed })
    setPromotion('')
  }

  const previous = useRef(game)
  useEffect(() => {
    const prior = previous.current
    previous.current = game
    if (!prior.finished && game.finished && game.promoted && !game.openingHandled && !canPostOpening) showScores()
    if (prior.number !== game.number || prior.seed !== game.seed || prior.finished !== game.finished) setPromotion('')
  }, [game, canPostOpening, showScores])

  return { timedAttempt, canShowOpening, autoPromote, promotionFailed, promoting, promotion,
    promoteBoard, setOpeningDismissed, verifyScore: timedAttempt && !game.rankedVerified ? verifyScore : undefined,
    notice: rankedScoreNotice || standardScoreNotice }
}
