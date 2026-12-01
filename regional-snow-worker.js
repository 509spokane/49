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

  // OpenSnow only server-renders the first ~10 resorts of a region page, so
  // we fetch the Inland Northwest regional page AND a short list of
  // west-side-Washington ski areas (and Mission Ridge) individually, then
  // merge by slug.
  const BROWSER_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'en-US,en;q=0.9'
  }
  const WEST_SIDE_SLUGS = [
    'mtbaker',
    'stevenspass',
    'crystalmountain',
    'whitepass',
    'missionridge'
  ]

  function extractPayload(html) {
    const m = html.match(/id="__NUXT_DATA__"[^>]*>([\s\S]*?)<\/script>/)
    if (!m) return null
    try { return JSON.parse(m[1]) } catch (e) { return null }
  }

  async function fetchHtml(url) {
    const r = await fetch(url, { headers: BROWSER_HEADERS, cf: { cacheTtl: 300, cacheEverything: true } })
    if (!r.ok) return null
    return r.text()
  }

  try {
    const [regionalHtml, ...soloHtmls] = await Promise.all([
      fetchHtml('https://opensnow.com/explore/regions/inlandnorthwest/snow-report'),
      ...WEST_SIDE_SLUGS.map(slug => fetchHtml('https://opensnow.com/location/' + slug + '/snow-summary'))
    ])
    if (!regionalHtml) throw new Error('inland-NW page fetch failed')
    const P = extractPayload(regionalHtml)
    if (!P) throw new Error('could not find __NUXT_DATA__ in inland-NW page')

    // Single-level dereference
    const D = v => (typeof v === 'number' && v >= 0 && v < P.length) ? P[v] : v

    // 49° North coordinates (reference point for sorting by distance)
    const REF_LAT = 48.2891, REF_LNG = -117.5709
    function distMi(lat, lng) {
      if (lat == null || lng == null) return null
      const toRad = d => d * Math.PI / 180
      const R = 3958.8  // Earth radius in miles
      const dLat = toRad(lat - REF_LAT)
      const dLng = toRad(lng - REF_LNG)
      const a = Math.sin(dLat/2) ** 2 +
                Math.cos(toRad(REF_LAT)) * Math.cos(toRad(lat)) *
                Math.sin(dLng/2) ** 2
      return Math.round(2 * R * Math.asin(Math.sqrt(a)))
    }

    // Build a single resort record from a resort dict (v) within a Nuxt
    // payload. Returns null if not a usable resort entry. The payload is
    // captured by the derefencer closure passed in.
    function buildResort(v, Dloc) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) return null
      if (!('history_snow_daily' in v) || !('name' in v) || !('slug' in v)) return null
      const name = Dloc(v.name)
      const slug = Dloc(v.slug)
      if (typeof slug !== 'string') return null

      const hsdList = Dloc(v.history_snow_daily)
      let snow24 = null, base = null, obsTime = null
      if (Array.isArray(hsdList) && hsdList.length) {
        const first = Dloc(hsdList[0])
        if (first && typeof first === 'object') {
          snow24  = Dloc(first.precip_snow)
          base    = Dloc(first.snow_depth)
          obsTime = Dloc(first.display_at_local_label)
        }
      }

      const rr = Dloc(v.resort_report)
      let updated = null, status = null, liftsOpen = null, liftsTotal = null
      if (rr && typeof rr === 'object') {
        updated    = Dloc(rr.display_at_local_label)
        status     = Dloc(rr.status_display_detail)
        liftsOpen  = Dloc(rr.lifts_open)
        liftsTotal = Dloc(rr.lifts_total)
      }

      let lat = null, lng = null
      const coords = Dloc(v.coordinates)
      if (coords && typeof coords === 'object') {
        const pt = Dloc(coords.point)
        if (Array.isArray(pt) && pt.length >= 2) {
          const a = Dloc(pt[0]), b = Dloc(pt[1])
          if (typeof a === 'number' && typeof b === 'number') { lng = a; lat = b }
        }
      }

      return {
        name:   String(name),
        slug:   slug,
        state:  typeof Dloc(v.state_code) === 'string' ? Dloc(v.state_code) : null,
        lat, lng,
        distanceMi: distMi(lat, lng),
        snow24: typeof snow24 === 'number' ? snow24 : null,
        base:   typeof base === 'number' ? base : null,
        obsTime: typeof obsTime === 'string' ? obsTime : null,
        updated: typeof updated === 'string' ? updated : null,
        status: typeof status === 'string' ? status : null,
        liftsOpen: typeof liftsOpen === 'number' ? liftsOpen : null,
        liftsTotal: typeof liftsTotal === 'number' ? liftsTotal : null,
        url: 'https://opensnow.com/location/' + slug + '/snow-summary'
      }
    }

    // Collect from the Inland-NW regional page
    const results = []
    const seen = new Set()
    for (const v of P) {
      const r = buildResort(v, D)
      if (!r || seen.has(r.slug)) continue
      seen.add(r.slug)
      results.push(r)
    }

    // Also pull each west-side solo page
    for (const html of soloHtmls) {
      if (!html) continue
      const Psolo = extractPayload(html)
      if (!Psolo) continue
      const Dsolo = v => (typeof v === 'number' && v >= 0 && v < Psolo.length) ? Psolo[v] : v
      for (const v of Psolo) {
        const r = buildResort(v, Dsolo)
        if (!r || seen.has(r.slug)) continue
        seen.add(r.slug)
        results.push(r)
      }
    }

    // Sort by distance from 49° North (closest first; unknowns at end)
    results.sort((a, b) => {
      const da = a.distanceMi == null ? Infinity : a.distanceMi
      const db = b.distanceMi == null ? Infinity : b.distanceMi
      if (da !== db) return da - db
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
