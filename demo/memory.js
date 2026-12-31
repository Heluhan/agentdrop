import { DatabaseSync } from 'node:sqlite'
import { SqlStore } from '../src/store.js'

// Older Node 22 builds accept typed arrays, but not raw ArrayBuffers as BLOBs.
export function memoryInbox() {
  const db = new DatabaseSync(':memory:')
  const bind = value => value instanceof ArrayBuffer ? new Uint8Array(value) : value
  const store = new SqlStore(
    (sql, ...args) => db.prepare(sql).all(...args.map(bind)),
    fn => {
      db.exec('BEGIN')
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    }
  )
  return { db, store }
}
