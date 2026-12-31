import { useCallback, useEffect, useRef, useState } from 'react'
import { linkedLeaderboard } from '@chrisawad/leaderboard'
import type { Panel } from './GameChrome'
import type { HistoryBoard } from './RankedPlay'

export type Modal = 'help' | 'hint' | 'new' | 'reason'
type Results = { view: 'closed' } | { view: 'scores'; notice?: string } | { view: 'history'; board?: HistoryBoard }

export function useGameDialogs() {
  const [modal, setModal] = useState<Modal | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
  const chromeOpen = panel !== null
  const [sharedBoard, setSharedBoard] = useState(linkedLeaderboard)
  const [results, setResults] = useState<Results>({ view: 'closed' })
  const [dismissedScore, setDismissedScore] = useState('')

  const resetDialogs = useCallback(() => {
    if (dialog.current?.open) dialog.current.close('cancel')
    setModal(null)
    setResults({ view: 'closed' })
    setDismissedScore('')
  }, [])
  const showScores = useCallback((notice?: string) => setResults({ view: 'scores', notice }), [])
  const openHistory = (board?: HistoryBoard) => setResults({ view: 'history', board })
  const historyOpen = results.view === 'history'
  const historyBoard = historyOpen ? results.board : undefined

  useEffect(() => {
    if (modal && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [modal])
  useEffect(() => {
    const sync = () => setSharedBoard(linkedLeaderboard())
    window.addEventListener('hashchange', sync)
    return () => window.removeEventListener('hashchange', sync)
  }, [])

  function closeScores(attempt?: string) {
    if (sharedBoard) {
      if (linkedLeaderboard() === sharedBoard) window.history.replaceState(window.history.state, '', location.pathname + location.search)
      setSharedBoard(null)
    } else if (historyBoard) openHistory()
    else {
      setResults({ view: 'closed' })
      setDismissedScore(attempt ?? '')
    }
  }
  return { modal, setModal, dialog, chromeOpen, panel, setPanel, sharedBoard, results, historyOpen, historyBoard,
    dismissedScore, resetDialogs, showScores, openHistory, closeScores, closeHistory: () => setResults({ view: 'closed' }),
    paused: Boolean(modal || sharedBoard) || chromeOpen || results.view !== 'closed' }
}
