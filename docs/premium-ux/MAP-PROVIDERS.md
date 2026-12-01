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

## Decision taken in this pass

- The app draws the route itself on its own canvas and needs no provider for that. A basemap under the route is
  optional and comes from **OpenFreeMap through MapLibre GL JS**, the only option verified as free, key-less and
  allowed for commercial use.
- It is switched on by configuration (`NEXT_PUBLIC_MAP_STYLE_URL`), on in the private preview, and **needs the
  owner's approval before production**, because: the service has no uptime guarantee and can end without notice; a
  member's device asks a third party for map tiles of the area on screen, which the privacy policy must disclose;
  and the map adds about 300 kB to the run screens.
- If the basemap can't load (no connection, the service is down, the device has no WebGL), the route is still drawn
  on a plain grid, as before.
- Elevation is recorded only from the device's own altitude readings and only when the device reports them as
  accurate enough; no outside elevation service is used.

## Not verified

- OpenStreetMap's attribution guidelines on collapsing the credit on small screens.
- Every row marked [S].
- WebGL2 in the iOS and Android web views the app targets (the reason MapLibre 5 is used rather than 6).
- That the live provider pages match the repository sources read.
