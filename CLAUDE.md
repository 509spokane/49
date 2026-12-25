# 49° North conditions site

Personal site for the 49 Degrees North ski area (Chewelah, WA). Hosted on GitHub Pages from `main` of `509spokane/49`.
Live: https://509spokane.github.io/49/ — no build step; every push to `main` redeploys in ~1–2 minutes.

## Pages
- `index.html` — the main page (single file: HTML + CSS + JS). Sections: Special Notes, Latest Snowfall, Weather Forecast, Snow Forecast, Open Lifts, Open Runs (trail map), webcams (Lodge, Summit, Chair 5), Facebook feed, Settings.
- `opening-days.html` — opening-day history 2000–2025 (chart + table). Data is the `SEASONS` array in the file; SkiCentral (skicentral.com/49degreesnorth.html) is the main source. Linked from the home page ("When will opening day arrive?").
- `snowtrack.html` — unlinked forecast-accuracy page (reads `snowtrack/data.json`).
- `admin.html` — frame browser/deleter and "Possibly Corrupted" (quarantine) review; uses a GitHub PAT stored in the browser's localStorage.
- `timelapse-all.html`, `mockup.html`, `overlay.html` — older pages. `forecast-mockup.html` is an untracked local design mockup (not deployed).

## Data sources
- Cloudflare Worker `49` (`worker.js`, deployed by pasting into the Cloudflare dashboard): scrapes ski49n.com expanded-conditions and trail-status → JSON with `totals` (incl. `updated` "Last updated" time), `summit`, `specialNotes`, `lifts`. URL: https://49.todd-0ce.workers.dev
- NOAA forecast: forecast.weather.gov MapClick JSON at lat 48.2858, lon -117.565 (~4,700 ft, NWS Spokane office, gridpoint OTX/141,120). Alerts: api.weather.gov.
- Webcams: ski49n.com/webcams/{lodge,summit,sunrise}.jpg (`sunrise` = Chair 5; was returning 404 in Oct 2026).

## Automation (GitHub Actions)
- `webcam-capture.yml` — saves the Lodge, Summit, and Chair 5 webcam images (Chair 5 section is currently hidden on the homepage but capture still runs). Main trigger: Cloudflare Worker `49-capture-scheduler` (`scheduler/`, deployed with `npx wrangler@4 deploy`) dispatches it every 10 min (the cams publish fresh frames every 10 min). GitHub's own cron is only a backup (every 3 h) because GitHub skips/delays scheduled runs. Runs are serialized with `concurrency`.
  - The Worker's `GITHUB_TOKEN` secret is a fine-grained PAT (Actions: read/write on this repo) that **expires 2027-10-11**; renew with `cd scheduler && npx wrangler@4 secret put GITHUB_TOKEN`.
  - Each capture: corruption check on the full-size image (`.github/scripts/check_stripe.py`, detects repeated-row "stripe" corruption from partial downloads) → resize to 1600 px (`frames_maint.py resize`) → corrupted frames are kept but listed in `frames/quarantine/index.json` instead of the day's manifest → `frames_maint.py prune`.
  - Retention: last 10 days keep every frame; older days keep only 9 AM–5 PM Pacific frames, and a day is never emptied (keeps its noon-closest frame).
- `snow-forecast-tracker.yml` — every 3 h runs `.github/scripts/snowtrack.py`: morning snapshots of NOAA, ECMWF and GFS snow forecasts, the mountain's 24 h snow report, rebuilds `snowtrack/data.json`; sends ntfy push alerts when snow (≥0.1") appears or rises ≥1" (topic in repo secret `NTFY_TOPIC`; alerts only 6 AM–10 PM).
- `supabase-keep-alive.yml` — unrelated keep-alive ping.

## Frames layout
`frames/YYYY-MM-DD/lodge/HH-MM.jpg` (folder date and time are UTC), `frames/YYYY-MM-DD/manifest.json` (`{"lodge": [times]}`), `frames/index.json` (all dates), `frames/quarantine/index.json`.
The "Multiple days" timelapse picks the frame closest to 20:00 UTC (≈ noon Pacific) per day.

## Front-end details worth knowing
- Forecast table ("layout C"): columns per day with gray bands spelling DAYTIME HIGH / OVERNIGHT LOW across the days (positioned by `placeForecastBands()` using offset* values). The snow forecast is its own table: each day's Day and Night amounts sit in small text above its daily total (`.fc-part`, `.fc-daily-val`), then a multi-day total row; the Daily Snow Totals setting hides only the total. `fitForecastCells()` picks the biggest size at which every total fits (all totals stay the same size); below 16 px it drops the snowflakes beside the totals and hangs the GIF under the table's corner (`no-flakes`). Weekday names come from each period's start time, not NOAA's holiday names. Big-snow GIF/image (`snow_gifs/`, random pick) shows at ≥5" on a day or night cell, or Latest Snowfall 12 h ≥5".
- A phone turned sideways enlarges the whole page: `applyPageZoom()` lays it out `SIDEWAYS_WIDTH` (520) wide and zooms that to fill the screen, times the Text size setting (`pageZoom`, also the CSS variable `--page-zoom`; anything sized in vh/vw divides by it). The trail map is told by message (`textZoom`, `sideways`). iPhone Safari reports a turn before its width settles, so the fit is repeated for 900 ms.
- Zeros are drawn slashed with the `.z0` CSS overlay (`slashZeros()`), since DM Sans has no slashed zero.
- "As of" labels: Latest Snowfall, Special Notes and Open Lifts use the resort report's Last updated time (red when not today). The forecasts and Open Runs still show page-load time.
- Timelapse: one "▶ Timelapse" button → popup with "Last 48 hours" (every frame) or "Multiple days" (noon frame, date range); each has its own seconds-per-image (default 0.25). During playback, "⚙ Timelapse settings" pauses and reopens the popup.
- Settings: "Show These Sections" toggles + optional custom order; Text size (Normal / Large 1.12 / Larger 1.25) implemented as CSS `zoom` on `<html>` plus a `text-big` class (stacks "As of" lines under titles). Normal must look exactly like the default design.
- Failed webcam images show a one-line "Name – Current image not available" notice.

## Working conventions
- The workflows commit to `main` constantly: always `git pull --rebase` before pushing. Very large pushes may need `git -c http.postBuffer=1048576000 push`.
- Preview locally with the `mockup` config in `.claude/launch.json` (python http.server on port 7800); add `?v=…` to bust the browser cache.
- The user checks things on a phone: test changes at phone width (375 px, and 320 px for tight layouts), then push when it looks right.
- For visual changes the user likes side-by-side mockups at phone width before building.
- Tools on this Mac: `gh` (logged in, repo + workflow scopes), `wrangler` (logged in to Cloudflare). The Mac's drive is fairly full (~50 GB free); avoid large local downloads/installs.

## Open ideas / pending
- Date Special Notes by when the message first appeared (track a fingerprint of the full message + first-seen time server-side) — proposed, not built.
- Show NOAA's real issue time (`creationDate` in the MapClick JSON) and Open Runs' real Last updated time — offered, not built.
- Decide how to label the hidden snow-totals row.
- Repo size: history was purged of old images (Oct 2026), but GitHub still counts 25 old pull-request refs; GitHub Support can remove them.
