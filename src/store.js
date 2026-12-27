// SQL is injected so this adapter can also be tested with Node's SQLite.
export class SqlStore {
  constructor(exec, transaction) {
    this.exec = exec
    this.transaction = transaction
    exec('CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, created TEXT, body TEXT, mime TEXT, bytes INTEGER)')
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
  list(query, limit, offset) {
    return this.exec(`SELECT id, created, substr(body,1,180) AS preview, mime, bytes FROM items
      WHERE instr(lower(body),lower(?))>0 ORDER BY rowid DESC LIMIT ? OFFSET ?`, query, limit, offset)
  }
  get(id) {
    return this.exec('SELECT * FROM items WHERE id=?', id)[0] ?? null
  }
  part(id, seq) {
    return this.exec('SELECT data FROM parts WHERE id=? AND seq=?', id, seq)[0]?.data ?? null
  }
}
