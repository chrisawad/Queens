// The client and Worker must use the same puzzle generator version.
export const queensRules = {
  namespace: 'queens',
  gameName: 'Queens',
  version: 1,
  isSeed: (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff,
}

export type QueensProof = {
  regions: readonly number[]
  queens: readonly number[]
}
