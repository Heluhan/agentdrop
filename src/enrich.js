export async function enrich(store, id, item, provider) {
  if (!provider) return 'disabled'
  const payload=provider.locator(item)
  if (!payload) return 'skipped'
  if (!await store.claim(id)) return 'cached_or_pending'
  let result
  try { result=await provider.run(payload) } catch { result={status:'failed'} }
  await store.finish(id,result.status,result.content || '')
  return result.status
}
