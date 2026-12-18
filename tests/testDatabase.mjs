import { DatabaseSync } from 'node:sqlite'

// Minimal D1 bindings backed by a private SQLite database for each test.
export function createTestDatabase(t, schema) {
  const sqlite = new DatabaseSync(':memory:')
  t.after(() => sqlite.close())
  sqlite.exec(schema)
  const env = { GAME_ORIGINS: '', DB: {
    batch(statements) {
      sqlite.exec('BEGIN')
      try {
        const results = statements.map(statement => statement.all())
        sqlite.exec('COMMIT')
        return results
      } catch (error) { sqlite.exec('ROLLBACK'); throw error }
    },
    prepare(sql) {
      const stmt = sqlite.prepare(sql)
      return { bind(...args) { return {
        first: () => stmt.get(...args), run: () => stmt.run(...args), all: () => ({ results: stmt.all(...args) }),
      } } }
    },
  } }
  return { sqlite, env }
}
