// The numeric leaderboard board ID is separate from each game's puzzle identifier.
export type BoardSeed = string | number
export type BoardRules<Seed extends BoardSeed> = {
  version: number
  isSeed: (value: unknown) => value is Seed
}

export const standingsPageSize = 25
export const historyPageSize = 10

export type RankedAttempt = { id: string; board: number; version: number; localStart: number }
export type StartResponse<Seed extends BoardSeed = number> =
  Omit<RankedAttempt, 'localStart'> & { seed: Seed; elapsedMs: number; name: string }
export type AvailableResponse = { available: boolean }
export type OpeningSolve<Proof extends object> = {
  elapsedMs: number
  proof: Proof
  firstRun: true
  hintsUsed: false
}
export type PublishResponse = { id: number; openingPosted?: boolean; name?: string }

export type StandingEntry = {
  rank: number
  name: string
  elapsedMs: number
  mine: number
  opening: number
  total: number
}
export type Standings = { board: number; total: number; entries: StandingEntry[] }

export type HistoryQuery = {
  filter: 'all' | 'promoted' | 'ranked' | 'unscored'
  sort: 'newest' | 'oldest' | 'shortest' | 'longest'
}
export type HistoryCursor = { activity: number; board: number; elapsedMs: number | null }
export type HistoryEntry<Seed extends BoardSeed = number> = HistoryCursor & {
  seed: Seed
  promoted: number
  publisherName: string | null
  hasPublisher: number
  rank: number | null
  total: number
}
export type HistoryPage<Seed extends BoardSeed = number> = { boards: HistoryEntry<Seed>[]; next: HistoryCursor | null }
