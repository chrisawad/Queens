import { createLeaderboardWorker, InvalidSolution } from '@chrisawad/leaderboard/worker'
import { generatePuzzle } from '../src/puzzle.ts'
import { queensRules } from '../src/queensRules.ts'

export default createLeaderboardWorker({
  ...queensRules,
  proofColumn: 'queens',
  validateSolution(seed, { regions, queens }) {
    const puzzle = generatePuzzle(seed)
    if (!Array.isArray(regions) || regions.length !== puzzle.regions.length || !regions.every((r, i) => r === puzzle.regions[i])) {
      throw new InvalidSolution('The submitted layout is incorrect.')
    }
    if (!Array.isArray(queens) || queens.length !== puzzle.size || !puzzle.solution.every(cell => queens.includes(cell))) {
      throw new InvalidSolution('The queen positions do not solve this board.')
    }
    return queens
  },
}) satisfies ExportedHandler<Env>
