// The browser and the Worker must agree on the generator version and page boundaries.
export const version = 1
export const standingsPageSize = 25
export const historyPageSize = 10

export type RankedAttempt = { id: string; board: number; version: number; localStart: number }
export type StartResponse = Omit<RankedAttempt, 'localStart'> & { seed: number; elapsedMs: number; name: string }
export type AvailableResponse = { available: boolean }
export type OpeningSolve = {
  elapsedMs: number
  regions: readonly number[]
  queens: readonly number[]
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
export type HistoryEntry = HistoryCursor & {
  seed: number
  promoted: number
  publisherName: string | null
  hasPublisher: number
  rank: number | null
  total: number
}
export type HistoryPage = { boards: HistoryEntry[]; next: HistoryCursor | null }
