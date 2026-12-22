# Earth Machine

One planet. A million things happening right now.

A standalone Three.js / WebGL 2 Earth explorer. Use a recent browser with hardware acceleration and Node 22.12+.

```sh
npm ci
npm run dev -- --port 3000
```

GitHub Pages serves the repository root on main. Edit the source in `app/`, run `npm run build`, then commit both the generated root `index.html` and `dist/`. Production URLs use `/earth/dist/`. With the development server running, `npm test` exercises the UI in headless Chromium with external feeds blocked. Override `CHROMIUM` (default /usr/bin/chromium), `URL`, and optionally `SNAP` (existing screenshot directory) as needed.

## Explore

Drag to orbit, scroll or pinch to zoom. Use the compass to reset. Press Space to pause, the arrow keys to switch modes, / to search, H to hide controls or F to enter fullscreen. City search works offline and also accepts decimal latitude, longitude. Use the left toolbar for layers, statistics, tracking, interior views and experiments. Select a marker to track it and drag to release.

The clock starts at current UTC with art-directed lighting. Enable **Solar time lighting** in Settings or scrub the timeline for astronomical sunlight. The clock's Live indicator refers to time only. The calendar provides preset replays that can exceed the normal 10,000× speed range. Autopilot loops through eight captioned viewpoints.

## Accuracy and limitations

- The Sun and Moon use geocentric vectors of date and Greenwich sidereal time from [Astronomy Engine](https://github.com/cosinekitty/astronomy). Moon distance is to scale, so it is small and often outside the view. Lighting, atmosphere, eclipse shading, relief, cloud motion and seasonal effects are shader approximations. The cloud layer is texture-based. Zoom is limited to global maps.
- [USGS earthquakes](https://earthquake.usgs.gov/earthquakes/feed/v1.0/geojson.php) cover M2.5+ over a day. [NASA EONET](https://eonet.gsfc.nasa.gov/docs/v3) provides up to 200 open fire events with point locations, including prescribed burns. Fire dates in the panel refer to the latest event geometry. These windows are independent of the timeline. Scrubbing hides markers newer than the chosen date. There is no historical archive.
- [CelesTrak](https://celestrak.org/NORAD/elements/) stations elements and satellite.js SGP4 drive the ISS model. Positions away from the element epoch can be very inaccurate. The model and markers are enlarged for visibility.
- The app bundles snapshots and requests updates directly from these providers when their layers or statistics are used. Network policy, service availability and CORS can prevent updates. The panel shows source and UTC dates. The reference estimates in Earth’s pulse are illustrative constants.
- Other overlays are demonstrations, including synthetic wind, weather, currents, orbital particles, traffic, connectivity, population and migration. Route lines and event paths are schematic. Hurricane Ian is a simplified reconstruction. Experiments are visual approximations, unsuitable for forecasting. There are no paid feeds or API keys.

## Assets and attribution

- [Solar System Scope textures](https://www.solarsystemscope.com/textures/), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Earth day, night, clouds, specular, Moon and Milky Way. Includes resampled versions, grayscale conversion and custom shader treatments.
- [Natural Earth](https://www.naturalearthdata.com/), gray shaded relief with ocean bottom, resampled. [Earth elevation texture](https://github.com/turban/webgl-earth/tree/master/images) from the WebGL Earth example.
- [GeoNames](https://www.geonames.org/) cities via [cities.json](https://github.com/lutangar/cities.json) filtered by names from [world-cities](https://github.com/datasets/world-cities), rounded coordinates, CC BY 4.0.
- Geist and IBM Plex Mono through Fontsource (SIL Open Font License). Lucide icons (ISC).
