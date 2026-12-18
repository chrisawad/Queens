import { createLeaderboardClient } from '@chrisawad/leaderboard'
import { queensRules, type QueensProof } from './queensRules'

export const leaderboard = createLeaderboardClient<number, QueensProof>({
  ...queensRules,
  baseUrl: import.meta.env.VITE_LEADERBOARD_API || import.meta.env.BASE_URL + 'api/leaderboard',
})
