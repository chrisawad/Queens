import {
  historyPageSize, standingsPageSize, type BoardRules, type BoardSeed, type AvailableResponse, type HistoryCursor, type HistoryEntry,
  type HistoryPage, type PublishResponse, type Standings, type StartResponse,
} from './contract.ts'

// Validate data at the network boundary before using it in a save, a timer, or a date formatter.
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function natural(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
const positive = (value: unknown): value is number => natural(value) && value > 0
const flag = (value: unknown) => value === 0 || value === 1
const name = (value: unknown) => typeof value === 'string' && value.length > 0 && value.length <= 24

export function isAvailable(data: unknown): data is AvailableResponse {
  return record(data) && typeof data.available === 'boolean'
}

export function isPublished(data: unknown): data is PublishResponse {
  return record(data) && positive(data.id)
    && (data.openingPosted === undefined || typeof data.openingPosted === 'boolean')
    && (data.name === undefined || name(data.name))
}

export const isRankedStart = <Seed extends BoardSeed>({ version, isSeed }: BoardRules<Seed>, requestId: string) =>
  (data: unknown): data is StartResponse<Seed> =>
  record(data) && data.id === requestId && data.version === version && positive(data.board)
  && isSeed(data.seed) && natural(data.elapsedMs) && name(data.name)

export const isStandings = (board: number) => (data: unknown): data is Standings => {
  if (!record(data) || data.board !== board || !natural(data.total) || !Array.isArray(data.entries)) return false
  const total = data.total
  return data.entries.length <= Math.min(total, standingsPageSize + 1) && data.entries.every((entry: unknown) =>
    record(entry) && positive(entry.rank) && entry.rank <= total && name(entry.name) && positive(entry.elapsedMs)
    && flag(entry.mine) && flag(entry.opening) && entry.total === total)
}

function cursor(data: unknown): data is HistoryCursor & Record<string, unknown> {
  return record(data) && positive(data.board) && natural(data.activity) && data.activity <= 8.64e15
    && (data.elapsedMs === null || positive(data.elapsedMs))
}
function historyEntry<Seed extends BoardSeed>(rules: BoardRules<Seed>, data: unknown): data is HistoryEntry<Seed> {
  return record(data) && cursor(data) && rules.isSeed(data.seed) && flag(data.promoted) && flag(data.hasPublisher)
    && (data.publisherName === null || name(data.publisherName)) && natural(data.total)
    && (data.elapsedMs === null ? data.rank === null : positive(data.rank) && data.rank <= data.total)
}
export const isHistory = <Seed extends BoardSeed>(rules: BoardRules<Seed>) => (data: unknown): data is HistoryPage<Seed> => {
  return record(data) && Array.isArray(data.boards) && data.boards.length <= historyPageSize
    && data.boards.every((entry: unknown) => historyEntry(rules, entry)) && (data.next === null || cursor(data.next))
}
