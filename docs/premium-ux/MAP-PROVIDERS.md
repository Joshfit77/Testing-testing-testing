# Maps for running: providers, licences and costs

Researched 1 December 2026. **[V]** means the provider's own text was read (from the provider's public repository,
because the research environment could not reach most provider websites). **[S]** means a web-search summary of the
provider's page only, not confirmed on the page. Nothing here has been paid for or signed up to.

## Comparison

| Provider | Cost | Key / card | Commercial use | Limits | Attribution | Notes |
|---|---|---|---|---|---|---|
| OpenStreetMap's own tiles (`tile.openstreetmap.org`) [V] | Free | None | Not banned, but "access may be withdrawn at any point: you may no longer be able to serve your paying customers" | Best effort, "no SLA or guarantee"; may block "without notice"; no prefetch or offline | "© OpenStreetMap contributors" linked to openstreetmap.org/copyright; not hidden behind a toggle | Raster. Apps need a distinct User-Agent; pages must send a Referer |
| **OpenFreeMap public instance** [V] | Free, donation-funded | "no registration… no API keys" | "Is commercial usage allowed? Yes." | "no limits on the number of map views or requests"; offline at most 3,000 tiles and 50 MB per download | Required; added automatically by MapLibre ("OpenFreeMap © OpenMapTiles Data from OpenStreetMap") | Vector tiles only (needs MapLibre GL). No SLA: "as-is", "may discontinue it at any time without notice". No elevation service |
| Protomaps hosted API [S] | Free non-commercial; commercial through a sponsorship tier | Key | Not on the free tier | About 1M tile requests a month | OpenStreetMap | |
| Protomaps self-hosted PMTiles [V] | The file is free; hosting is ours | None | Yes | Whole planet about 120 GB; a region is cut with `pmtiles extract` | "© OpenStreetMap" visible | One static file read by HTTP range requests: the exit route if a free public service ends |
| Stadia Maps [S] | Free plan; paid from USD 20 a month | Key; no card | Free plan non-commercial only | 200,000 credits a month | Not verified | |
| MapTiler [S] | Free plan | Key; no card | Free plan non-commercial only | Not verified | Logo and attribution | |
| Mapbox [S] | Pay as you go | Token | Not verified | 50,000 web map loads a month free | Not verified | |
| Thunderforest [S] | Hobby tier free | Key | Not verified for the free tier | 150,000 tiles a month | Thunderforest and OpenStreetMap | Raster |
| CARTO basemaps [S] | Free to 1M commercial tile requests a month, then USD 500 a month | Key | Yes within the limit | | Required | |
| Esri [S] | Free tier, then USD 0.15 per 1,000 tiles | Key | Not verified | 2M basemap tiles a month | Not verified | |
| Apple MapKit JS [S] | Needs the paid Apple Developer Program | Signed token | Not verified | 250,000 map views a day | | |
| Google Maps JS [S] | Billable | Key and billing account | Yes | Per-product free cap | Google | |

## Libraries [V]

- **MapLibre GL JS**: BSD-3-Clause. Current major is 6 (WebGL2 required, ESM only, separate worker file); the 5 line
  is still published (5.24.1). About 280 to 300 kB gzip plus a worker. With a self-hosted worker its Content
  Security Policy needs are `worker-src 'self'` and `img-src data: blob: 'self'`; the tile host must also be allowed
  in `connect-src`.
- **Leaflet**: BSD-2-Clause, about 42 kB gzip, but it needs raster tiles, which OpenFreeMap does not serve.

## Elevation

- No free, no-key elevation service was verified as suitable for a commercial app: Open-Elevation and Open Topo Data
  are small donation-funded public APIs with low limits; AWS Terrain Tiles need no key but their usage terms were not
  verified.
- A phone's own GPS altitude can be missing (`altitude` may be `null`) and carries its own accuracy figure
  (`altitudeAccuracy`, also possibly `null`) [V, MDN]. Vertical accuracy figures in metres were not verified.

## Founder decision (Phase 2, 2 December 2026)

**OpenFreeMap is approved as the first map provider**, read through MapLibre GL JS. It is recorded once in code
(`APPROVED_MAP_PROVIDER`, `src/lib/domain/map-style.ts`). No paid map service is used, and none may be introduced
without the founders' approval.

What that does and does not change:

- **The private preview** uses it (as before).
- **Production stays off.** `NEXT_PUBLIC_MAP_STYLE_URL` is empty in `.env.example`, and the route is drawn on a
  plain background. Two things must be done first, and neither is done:
  1. **Privacy wording** reviewed by counsel and published. The draft is in
     `docs/phase-2/PRIVACY-DISCLOSURES-DRAFT.md`, section 1.
  2. **Device verification** on real phones, below.
- **The route never depends on the provider.** The app draws the route itself. If the street map cannot load (no
  connection, the service is down, no WebGL), the route is shown on a plain background and the screen says so.
- **The provider can be changed or removed by one setting.** Nothing under `src/` names the provider's host except
  the record above (`tests/unit/map-style.test.ts`). To change provider, set `NEXT_PUBLIC_MAP_STYLE_URL` to another
  MapLibre style on one https host and rebuild. To switch the map off, empty it. The exit route if a free public
  service ends is a self-hosted PMTiles file (table above).
- **Attribution** is shown on the map in full whenever a background is on, never folded behind a button:
  "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", supplied by the provider's own style.
- **Elevation** is recorded only from the device's own altitude readings and only when the device reports them as
  accurate enough; no outside elevation service is used.

### Requests a member's device makes to a third party

All of them go to one host, `tiles.openfreemap.org`, and only while a route map is on screen.

| Request | When | Carries | Does not carry |
|---|---|---|---|
| The style document (`/styles/dark`) | Once each time a map opens | IP address, time, browser description, the site's name | Cookies, sign-in token, page address, anything about the route |
| Map tiles (zoom, column, row) | As the area on screen changes; during a recording, as the member moves | The same, plus which square of the map is wanted | GPS points, the route, distance, pace, account |
| Lettering and icons for the map | When first needed | The same as the style document | The same |

Nothing is sent to the provider by Narrow Gate Fitness's servers. The Content-Security-Policy lets the browser
connect to that one host only when the setting is on, and to no map host when it is off.

### Device verification needed before production

Cannot be done in the development environment (it has no phone, and its network cannot reach the provider).

- [ ] iPhone (the installed app, current iOS): the street map appears under a saved route; pinch and the buttons
      zoom; one finger scrolls the page.
- [ ] iPhone: record a short walk with the map open; the map follows; lock the phone and return; the route is whole.
- [ ] iPhone: aeroplane mode, open a saved run: the route shows on a plain background with the "couldn't load" note.
- [ ] Android phone (the installed app): the same three checks.
- [ ] An older, slower phone: the run screen stays responsive with the map on (the map adds about 300 kB).
- [ ] With a network inspector on one device: only `tiles.openfreemap.org` is contacted for the map, no request
      contains a latitude or longitude, and the highest tile zoom requested is noted (expected 14).
- [ ] The attribution is readable on the smallest supported phone and does not cover the route controls.
- [ ] Battery during a 30-minute recording with the map open, compared with the map off.

## Not verified

- OpenStreetMap's attribution guidelines on collapsing the credit on small screens.
- Every row marked [S].
- WebGL2 in the iOS and Android web views the app targets (the reason MapLibre 5 is used rather than 6).
- That the live provider pages match the repository sources read.
