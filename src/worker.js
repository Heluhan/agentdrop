import { socialProvider } from './social.js'
import { DurableObject } from 'cloudflare:workers'
import { SqlStore } from './store.js'
import { createHandler } from './http.js'

export class Inbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    const storage = ctx.storage
    this.store = new SqlStore((sql,...args) => storage.sql.exec(sql,...args).toArray(),
      fn => storage.transactionSync(fn))
  }
  claim(id) { return this.store.claim(id) }
  finish(...args) { return this.store.finish(...args) }
  save(item) { return this.store.save(item) }
  list(...args) { return this.store.list(...args) }
  get(id) { return this.store.get(id) }
  part(id, seq) { return this.store.part(id,seq) }
}

export default {
  fetch(request, env, ctx) {
    return createHandler({
      provider:socialProvider(env),
      store:env.INBOX.getByName('personal'),
      defer: job => ctx.waitUntil(job)
    })(request, env)
  }
}
