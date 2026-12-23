import { useEffect, useState } from 'react'
import { readBoardSide, saveBoardSide, type BoardSide } from './GameChrome'

const lettersKey = 'queens.regionLetters'
function readLetters() {
  try { return localStorage.getItem(lettersKey) !== 'false' } catch { return true }
}
const leaderboardFirstKey = 'queens.leaderboardFirst'
function readLeaderboardFirst() {
  try { return localStorage.getItem(leaderboardFirstKey) === 'true' } catch { return false }
}

export function useGamePreferences() {
  const [boardSide, setBoardSide] = useState(readBoardSide)
  const [leaderboardFirst, setLeaderboardFirst] = useState(readLeaderboardFirst)
  const [regionLetters, setRegionLetters] = useState(readLetters)
  function changeRegionLetters(enabled: boolean) {
    setRegionLetters(enabled)
    try { localStorage.setItem(lettersKey, String(enabled)) } catch { /* Keep this choice for this visit. */ }
  }
  function changeBoardSide(side: BoardSide) {
    setBoardSide(side)
    saveBoardSide(side)
  }
  function changeLeaderboardFirst(enabled: boolean) {
    setLeaderboardFirst(enabled)
    try { localStorage.setItem(leaderboardFirstKey, String(enabled)) } catch { /* Keep the preference for this visit. */ }
  }
  useEffect(() => {
    function syncPreference({ key }: StorageEvent) {
      if (key === lettersKey || key === null) setRegionLetters(readLetters())
      if (key === leaderboardFirstKey || key === null) setLeaderboardFirst(readLeaderboardFirst())
    }
    window.addEventListener('storage', syncPreference)
    return () => window.removeEventListener('storage', syncPreference)
  }, [])
  return { regionLetters, changeRegionLetters, boardSide, leaderboardFirst, changeBoardSide, changeLeaderboardFirst }
}
