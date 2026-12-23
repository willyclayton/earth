# Earth Machine

An interactive 3D globe with nine scenes. Open **Explore** for the full gallery, use the strip for quick changes, or select **Autopilot** for a camera tour. Drag to turn, pinch or scroll to zoom, and tap a city to fly closer. The logo or compass returns home. H hides the controls and F toggles fullscreen.

The opening Earth scene uses cinematic lighting, a cloud texture, and decorative satellites and Moon. The satellites open **Orbit**, which uses live orbital elements. Select the Moon to inspect the lunar surface. **Night** uses a static map of lights. These views are illustrative. **Layers** controls real data and reference maps independently. **Track** lists nearby reported objects. Select one for its details and a follow camera, then drag to release. The app leaves live layers empty if the provider is unavailable.

```sh
npm ci
npm run relay                  # aircraft, on port 8787
npm run dev -- --port 3000    # in a second terminal
npm test        # with the dev server running; feeds are replaced with fixtures
npm run build   # writes dist/ and index.html, commit both
```

GitHub Pages serves the repository root on `main`. Use a browser with WebGL 2.

## Layers and sources

| Layer                     | Source                                                                                                                         | Updates                                    | Limits                                                                                                                                                                                                                                      |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Airplanes                 | [adsb.fi](https://adsb.fi) ADS-B, through the relay                                                                            | Every 5 s                                  | Worldwide where volunteers have receivers, so gaps over oceans and remote land. The relay may ask once per second, so the world fills in over a few minutes, and positions are seconds old near your view and up to 5 minutes old elsewhere |
| Cargo ships               | [Open Waters AIS](https://openwaters.io/ais/), plus [Fintraffic](https://www.digitraffic.fi/en/marine-traffic/) for the Baltic | World every 2 min, area in view every 15 s | Mostly shore receivers, so gaps in open ocean. Open Waters loses two of its sources, AISHub and aisstream.io, on 1 January 2027, so expect fewer ships after that                                                                           |
| Trains                    | [Amtraker](https://amtraker.com) and [Fintraffic](https://www.digitraffic.fi/en/railway-traffic/)                              | 1 min                                      | Amtrak, VIA Rail, Brightline and Finland                                                                                                                                                                                                    |
| Satellites and ISS        | [CelesTrak](https://celestrak.org) orbits, SGP4                                                                                | Position every second, orbits every 2 h    | Stations, bright objects and weather satellites                                                                                                                                                                                             |
| Temperature, wind         | [NOAA GFS](https://registry.opendata.aws/noaa-gfs-bdp-pds/) 0.25°                                                              | Hourly                                     | Model values for the nearest hour, not measurements                                                                                                                                                                                         |
| Precipitation             | [NOAA MRMS](https://registry.opendata.aws/noaa-mrms-pds/) radar over the lower 48 states, GFS elsewhere                        | 4 min, hourly                              | Snow or rain type always comes from GFS                                                                                                                                                                                                     |
| Clouds                    | [NOAA GMGSI](https://registry.opendata.aws/noaa-gmgsi/) infrared satellite mosaic                                              | Hourly                                     | Observed, usually 35 to 95 minutes old. Low fog-like cloud barely shows in infrared. GFS fills in near the poles and where the image has gaps                                                                                               |
| Storms                    | [NASA EONET](https://eonet.gsfc.nasa.gov)                                                                                      | Hourly                                     | Position of the latest advisory                                                                                                                                                                                                             |
| Airports                  | [OurAirports](https://ourairports.com/data/)                                                                                   | Snapshot                                   | Airports with scheduled service                                                                                                                                                                                                             |
| Flight routes             | [VRS standing data](https://github.com/vradarserver/standing-data)                                                             | On selection                               | The usual route for a callsign, hidden when the aircraft is not near it                                                                                                                                                                     |
| Ports, rail lines, labels | [Natural Earth](https://www.naturalearthdata.com)                                                                              | Snapshot                                   | Generalized reference map                                                                                                                                                                                                                   |
| Shipping lanes            | [Benden 2022](https://doi.org/10.5281/zenodo.6361763), from a 2012 CIA map                                                     | Snapshot                                   | Typical lanes, not current traffic                                                                                                                                                                                                          |
| Day and night             | [Astronomy Engine](https://github.com/cosinekitty/astronomy)                                                                   | 5 s                                        | City lights are a fixed image                                                                                                                                                                                                               |

Positions older than 5 minutes (aircraft) or 20 minutes (ships, trains) are dropped, and fade as they age. Between updates, aircraft and ships keep moving along their last reported course, for at most 4 and 2 minutes. The light trails show heading and speed, not the path flown. Models are far larger than life. Wind streaks and rain appear only where the data has them, but move faster than real time.

Undersea cables are left out: the usual dataset has no license that allows republishing it.

Run `node scripts/reference.mjs` to refresh the snapshots.

## The relay

The aircraft feed cannot be read straight from a browser. `relay/api/planes.js` is one small function that fetches it. It is written for [Vercel](https://vercel.com), but uses only standard Node, so it can move elsewhere. Everything else works without it.

1. On Vercel, import this repository with `relay` as the root directory.
2. Put the address it gives you in `app/config.js`, run `npm run build`, then commit.

adsb.fi data is for personal, non-commercial use. Open Waters AIS is free for non-commercial use, must be credited, and is not for navigation.

## Imagery and credits

Regional views request [NASA GIBS](https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs) Blue Marble shaded relief tiles as you zoom. The July 2004 mosaic provides regional detail up to approximately 500 m per pixel. If the tiles cannot load the bundled globe remains available. The app does not provide street-level imagery.

Scene photography includes NASA [ISS056-E-201225](https://images.nasa.gov/details/iss056e201225). Other previews are [Unsplash](https://unsplash.com/license) photos. Their filenames under `app/public/scenes` correspond to `https://images.unsplash.com/photo-{id}`.

## Attribution

Earth, cloud, Moon, night and star textures: [Solar System Scope](https://www.solarsystemscope.com/textures/), CC BY 4.0, adapted. Elevation: [WebGL Earth example](https://github.com/turban/webgl-earth). Shipping lanes: P. Benden, CC BY 4.0, simplified. City search: [GeoNames](https://www.geonames.org/) via [cities.json](https://github.com/lutangar/cities.json), CC BY 4.0. Fonts: Geist and IBM Plex Mono, SIL OFL. Icons: Lucide, ISC.
