export function render(row) {
  const lines=[]
  for (const field of ['title','author','channel','postedAt','thumbnailUrl','author_name','author_username','posted_at','text','description','desc','caption','content','article','media','images','image_urls','video_url','thumbnail_url','links']) {
    const v=row[field]
    if (v == null || v === '' || (Array.isArray(v) && !v.length)) continue
    const value=typeof v==='string' ? v : JSON.stringify(v)
    if (!lines.some(s=>s.endsWith(': '+value))) lines.push(field+': '+value)
  }
  return lines.join('\n')
}
