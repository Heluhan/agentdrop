// SQL is injected so this adapter can also be tested with Node's SQLite.
export class SqlStore {
  constructor(exec, transaction) {
    this.exec = exec
    this.transaction = transaction
    exec('CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, created TEXT, body TEXT, mime TEXT, bytes INTEGER)')
    exec('CREATE TABLE IF NOT EXISTS extracts (id TEXT PRIMARY KEY, status TEXT, content TEXT, updated INTEGER)')
    exec('CREATE TABLE IF NOT EXISTS parts (id TEXT, seq INTEGER, data BLOB, PRIMARY KEY(id,seq))')
  }
  save({body, mime, data}) {
    const id = crypto.randomUUID()
    const created = new Date().toISOString()
    const bytes = data?.byteLength ?? 0
    this.transaction(() => {
      this.exec('INSERT INTO items VALUES(?,?,?,?,?)', id, created, body, mime, bytes)
      for (let i=0; i<bytes; i+=262144)
        this.exec('INSERT INTO parts VALUES(?,?,?)', id, i/262144, data.slice(i,i+262144))
    })
    return {id, created, bytes}
  }
  // Claim synchronously inside the single inbox. Abandoned jobs expire.
  claim(id) {
    const now = Date.now()
    const [row] = this.exec('SELECT status, updated FROM extracts WHERE id=?', id)
    if (row && (row.status === 'ready' || now-row.updated < 60000)) return false
    this.exec("INSERT OR REPLACE INTO extracts VALUES(?, 'pending', '', ?)", id, now)
    return true
  }
  finish(id, status, content) {
    this.exec('UPDATE extracts SET status=?, content=?, updated=? WHERE id=?', status, content, Date.now(), id)
  }
  list(query, limit, offset) {
    return this.exec(`SELECT i.id, created, substr(body,1,180) AS preview, mime, bytes, status,
      substr(content,1,180) AS excerpt FROM items i LEFT JOIN extracts e ON e.id=i.id
      WHERE instr(lower(body),lower(?))>0 OR instr(lower(content),lower(?))>0
      ORDER BY i.rowid DESC LIMIT ? OFFSET ?`, query, query, limit, offset)
  }
  get(id) {
    return this.exec(`SELECT i.*, status, content FROM items i LEFT JOIN extracts e ON e.id=i.id
      WHERE i.id=?`, id)[0] ?? null
  }
  part(id, seq) {
    return this.exec('SELECT data FROM parts WHERE id=? AND seq=?', id, seq)[0]?.data ?? null
  }
}
