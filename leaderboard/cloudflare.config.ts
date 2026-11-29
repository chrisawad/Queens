import { bindings, defineConfig } from 'cf/config'
import * as entrypoint from './worker.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'queens-leaderboard',
    compatibilityDate: '2026-11-23',
    entrypoint,
    env: {
      DB: bindings.d1({ name: 'queens-leaderboard', id: process.env.QUEENS_D1_ID }),
      GAME_ORIGINS: bindings.text(process.env.QUEENS_GAME_ORIGINS || 'https://chrisawad.github.io,https://queens.chrisawad.com'),
    },
    observability: { enabled: true, traces: { enabled: true } },
  },
})
