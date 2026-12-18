# @chrisawad/leaderboard

This package provides timed leaderboards for puzzle games. It shares browser identity, the unplayed board queue, scoring rules, challenge links, standings, history, and the Worker that verifies and stores scores. Each game owns its puzzles, solution validator, UI, and deployment.

## Install

Queens uses `link:src/leaderboard` in the app and `link:../src/leaderboard` in its Worker. For a second game, use the same reviewed Queens commit for both projects. Replace `<sha>` with the full Git commit after it is available on GitHub and commit the pnpm lockfiles.

```json
{
  "dependencies": {
    "@chrisawad/leaderboard": "github:chrisawad/Queens#<sha>&path:/src/leaderboard"
  }
}
```

The package exports TypeScript source. Vite can bundle it directly. Use TypeScript with `moduleResolution: "Bundler"`, `allowImportingTsExtensions: true` and `noEmit: true`. For tests of a pinned dependency, bundle the test entry or use a TypeScript loader that handles dependencies. Node's built-in type stripping skips TypeScript under `node_modules`.

## Connect a game

Share one set of puzzle rules between the client and Worker. Use a stable namespace per game, including when two games share a web origin. The namespace separates browser identities, saved names and first-run records. The version identifies the puzzle generator. The database assigns a numeric board ID independently of the game's seed.

```ts
// rules.ts
import { fixedIds, isGeneratedId } from './puzzleBook.ts'

export const rules = {
  namespace: 'glow-trail',
  gameName: 'Glow Trail',
  version: 1,
  isSeed: (id: unknown): id is string =>
    typeof id === 'string' && (fixedIds.includes(id) || isGeneratedId(id)),
}
```

```ts
// Browser
import { createLeaderboardClient, createScoring } from '@chrisawad/leaderboard'
import { rules } from './rules.ts'

export const scoring = createScoring<string>(rules)
export const leaderboard = createLeaderboardClient<string, { path: readonly number[] }>({
  ...rules,
  baseUrl: import.meta.env.VITE_LEADERBOARD_API,
})
```

```ts
// Worker
import { createLeaderboardWorker, InvalidSolution } from '@chrisawad/leaderboard/worker'
import { rules } from './rules.ts'
import { isCompleteTrail } from './validateTrail.ts'

export default createLeaderboardWorker({
  ...rules,
  validateSolution(seed, { path }) {
    if (!isCompleteTrail(seed, path)) throw new InvalidSolution('Invalid trail')
    return path
  },
})
```

Implement the game-specific check with the real game engine. See [the Glow Trail integration test](../../tests/glowTrail.integration.mjs) for a complete path validator and [the Queens Worker](../../leaderboard/worker.ts) for a numeric seed example. Treat proof fields as untrusted. Validate both the puzzle and solution, then return the JSON value to store. The same function checks opening scores and ranked submissions. Requests are limited to 4096 bytes. Proof fields are sent alongside protocol fields, so reserve `id`, `board`, `seed`, `version`, `elapsedMs`, `firstRun` and `hintsUsed`.

Give each game its own Worker endpoint and D1 database. Bind the database as `DB` and configure `GAME_ORIGINS` with comma-separated origins. Copy the exported [schema.sql](schema.sql) into the new game's first migration. It accepts unsigned 32-bit numbers and nonempty strings. The queue starts empty. Promote a board using that game's client or seed it in a game-specific migration. Queens keeps its existing migrations and sets `proofColumn` to `queens`.

## Play and score

1. Persist a `randomKey()` for each new game before calling `checkQueue(requestId, leaderboardFirst)`. The result selects the chooser, name prompt, ranked start or caught-up state. Use `startRanked(requestId, name)` for an explicit choice. A network error rejects the request. Retry with the same ID to recover a lost response and its original clock.
2. Persist the game's fields alongside `LeaderboardRun<Seed>` and validate restored data with `validLeaderboardRun` and the game's own checks. Keep the ranked attempt across resets. Call `usedHint` on a confirmed hint and `saveSkippedOpening` when persisting an ineligible Standard run. Mark a replay of a completed board with `skipOpening(game, 'replay')`.
3. For Standard, call `scoring.startStandard(game, requestId)` on a fresh run. Use `scoring.scoreStatus` to decide when to promote. Call `promote(seed)` for a board alone or pass `scoring.openingSolve(game, makeProof)` and the player's name to include an eligible opening time. Opening times use the browser clock.
4. For ranked play, call `submit(attempt, seed, proof, elapsedMs)` on an eligible finish. The server measures elapsed time and records one score per attempt. Use `applyLeaderboardAction` for promotion, dismissal, and verification updates. Discard stale responses after switching games.
5. Use `boardStandings(board, offset, personal)` for a score page, `leaderboardHistory(query, signal, cursor)` for personal history, and `leaderboardLink` / `linkedLeaderboard` for public challenge URLs.
