// Cloudflare Worker — paste this into a new worker at dash.cloudflare.com.
// Scrapes OpenSnow's Inland Northwest regional snow-report page and returns JSON
// with each resort's 24-hour snow total, current base, lift status, etc.
//
// Suggested URL: regional-snow.todd-0ce.workers.dev

addEventListener('fetch', event => {
  event.respondWith(handleRequest(event.request))
})

async function handleRequest(request) {
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=300'  // 5 min client-side
  }

  if (request.method === 'OPTIONS') {
    return new Response(null, { headers })
  }

  try {
    const res = await fetch('https://opensnow.com/explore/regions/inlandnorthwest/snow-report', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9'
      },
      cf: { cacheTtl: 300, cacheEverything: true }
    })
    if (!res.ok) throw new Error('opensnow fetch failed: ' + res.status)
    const html = await res.text()

    // Extract the __NUXT_DATA__ JSON payload
    const m = html.match(/id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
    if (!m) throw new Error('could not find __NUXT_DATA__ block')
    const P = JSON.parse(m[1])

    // Single-level dereference
    const D = v => (typeof v === 'number' && v >= 0 && v < P.length) ? P[v] : v

    const results = []
    const seen = new Set()
    for (const v of P) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue
      if (!('history_snow_daily' in v) || !('name' in v) || !('slug' in v)) continue
      const name = D(v.name)
      const slug = D(v.slug)
      if (typeof slug !== 'string' || seen.has(slug)) continue
      seen.add(slug)

      // history_snow_daily → list of refs → first observation dict
      const hsdList = D(v.history_snow_daily)
      let snow24 = null, base = null, obsTime = null
      if (Array.isArray(hsdList) && hsdList.length) {
        const first = D(hsdList[0])
        if (first && typeof first === 'object') {
          snow24 = D(first.precip_snow)
          base   = D(first.snow_depth)
          obsTime = D(first.display_at_local_label)
        }
      }

      const rr = D(v.resort_report)
      let updated = null, status = null, liftsOpen = null, liftsTotal = null
      if (rr && typeof rr === 'object') {
        updated    = D(rr.display_at_local_label)
        status     = D(rr.status_display_detail)
        liftsOpen  = D(rr.lifts_open)
        liftsTotal = D(rr.lifts_total)
      }

      results.push({
        name:   String(name),
        slug:   slug,
        state:  typeof D(v.state_code) === 'string' ? D(v.state_code) : null,
        snow24: typeof snow24 === 'number' ? snow24 : null,
        base:   typeof base === 'number' ? base : null,
        obsTime: typeof obsTime === 'string' ? obsTime : null,
        updated: typeof updated === 'string' ? updated : null,
        status: typeof status === 'string' ? status : null,
        liftsOpen: typeof liftsOpen === 'number' ? liftsOpen : null,
        liftsTotal: typeof liftsTotal === 'number' ? liftsTotal : null,
        url: 'https://opensnow.com/location/' + slug + '/snow-summary'
      })
    }

    // Sort: highest 24h first, then by name
    results.sort((a, b) => {
      const sa = a.snow24 == null ? -1 : a.snow24
      const sb = b.snow24 == null ? -1 : b.snow24
      if (sa !== sb) return sb - sa
      return a.name.localeCompare(b.name)
    })

    return new Response(JSON.stringify({
      source: 'opensnow.com/explore/regions/inlandnorthwest',
      scraped: new Date().toISOString(),
      count: results.length,
      resorts: results
    }, null, 2), { headers })

  } catch (err) {
    return new Response(JSON.stringify({ error: String(err && err.message || err) }),
      { headers, status: 500 })
  }
}
