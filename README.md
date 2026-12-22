# Earth Machine

Aircraft, ships, trains, satellites and current weather on one 3D globe. Nothing is simulated: if a feed is down, its layer says so and shows nothing.

```sh
npm ci
npm run dev -- --port 3000
npm test        # with the dev server running; feeds are replaced with fixtures
npm run build   # writes dist/ and index.html, commit both
```

Behind an HTTP proxy, start the dev server with `NODE_USE_ENV_PROXY=1`. GitHub Pages serves the repository root on `main`. Use a browser with WebGL 2.

## Layers and sources

| Layer                     | Source                                                                                                  | Updates                                 | Limits                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Airplanes                 | [adsb.fi](https://github.com/adsbfi/opendata) ADS-B                                                     | about every 18 s                        | Within about 1,200 km of the map center. Gaps over oceans and remote land. Needs the relay below |
| Cargo ships               | [Fintraffic](https://www.digitraffic.fi/en/marine-traffic/) AIS                                         | 1 min                                   | Baltic Sea only. Cargo ships and tankers                                                         |
| Trains                    | [Amtraker](https://amtraker.com) and [Fintraffic](https://www.digitraffic.fi/en/railway-traffic/)       | 1 min                                   | Amtrak, VIA Rail, Brightline and Finland                                                         |
| Satellites and ISS        | [CelesTrak](https://celestrak.org) orbits, SGP4                                                         | Position every second, orbits every 2 h | Stations, bright objects and weather satellites                                                  |
| Temperature, wind, clouds | [NOAA GFS](https://registry.opendata.aws/noaa-gfs-bdp-pds/) 0.25°                                       | Hourly                                  | Model values for the nearest hour, not measurements                                              |
| Precipitation             | [NOAA MRMS](https://registry.opendata.aws/noaa-mrms-pds/) radar over the lower 48 states, GFS elsewhere | 4 min, hourly                           | Snow or rain type always comes from GFS                                                          |
| Storms                    | [NASA EONET](https://eonet.gsfc.nasa.gov)                                                               | Hourly                                  | Position of the latest advisory                                                                  |
| Airports                  | [OurAirports](https://ourairports.com/data/)                                                            | Snapshot                                | Airports with scheduled service                                                                  |
| Flight routes             | [VRS standing data](https://github.com/vradarserver/standing-data)                                      | On selection                            | The usual route for a callsign, hidden when the aircraft is not near it                          |
| Ports, rail lines, labels | [Natural Earth](https://www.naturalearthdata.com)                                                       | Snapshot                                | Generalized reference map                                                                        |
| Shipping lanes            | [Benden 2022](https://doi.org/10.5281/zenodo.6361763), from a 2012 CIA map                              | Snapshot                                | Typical lanes, not current traffic                                                               |
| Day and night             | [Astronomy Engine](https://github.com/cosinekitty/astronomy)                                            | 5 s                                     | City lights are a fixed image                                                                    |

Positions older than 1 minute (aircraft) or 20 minutes (ships, trains) are dropped. Aircraft and ships move along their last reported course between updates, for at most 60 and 90 seconds. Wind streaks follow the real wind field but run faster than real time.

Run `node scripts/reference.mjs` to refresh the snapshots.

## Airplanes on the public site

No free aircraft feed can be read straight from a browser, so `relay/worker.js` passes the data through a Cloudflare Worker:

1. `cd relay && npx wrangler deploy`
2. Put the address it prints in `app/config.js`.
3. `npm run build`, then commit.

The dev server runs the relay itself. adsb.fi data is for personal, non-commercial use, at one request per second.

## Attribution

Earth, night and star textures: [Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0, adapted. Elevation: [WebGL Earth example](https://github.com/turban/webgl-earth). Shipping lanes: P. Benden, CC BY 4.0, simplified. City search: [GeoNames](https://www.geonames.org/) via [cities.json](https://github.com/lutangar/cities.json), CC BY 4.0. Fonts: Geist and IBM Plex Mono, SIL OFL. Icons: Lucide, ISC.
