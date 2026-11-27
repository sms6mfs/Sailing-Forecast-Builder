# Geography improvements for the browser forecast

The report now shows the original forecast first, then the Skew-T plots and interpreted forecast. Meteorology contains the original weather analysis only; sounding explanations stay with the Skew-T material. This applies to the static browser report and the browser presentation of Python reports.

## What is available today

The browser implementation now includes:

- A course centre independent of the venue. Enter its coordinates, choose **Map clicks move: Course centre**, or drag its marker. Leave both coordinates blank to follow the venue. The course centre is saved in browser storage. Weather, comparisons, GFS boundary-layer data, sounding profiles, maps and geography use this location; venue coordinates remain metadata. The local Python API also accepts these course coordinates.
- Full OpenStreetMap coastline ways, island, water, woodland and built-up geometry, including assembled multipolygon rings and holes. Open fragments are not invented into polygons. A successful empty query does not prove open water. Feature centres are no longer used for the automatic browser exposure scan.
- Five upwind rays at -30, -15, 0, +15 and +30 degrees from each forecast wind direction, extending six nautical miles. Rays intersect full footprints and shoreline segments. Islands override water polygons. Woodland and built-up outlines flag possible drag and wakes; no aerodynamic roughness length is invented.
- Local versioned geography packs with source/date/extent metadata and optional terrain grids. Imported packs take priority inside their extent. Imported data persists in browser storage where space permits, is drawn on the map, and can be cleared. Outside its extent the app falls back to the live scan with a report warning.
- Terrain-grid interpolation, preserving missing values. Local grids add terrain samples every 50 m along 16 bearings; the global fallback remains the 81-point Open-Meteo GLO-90 scan. The report identifies the source. This is an exposure scan, not a CFD wake simulation.
- Report explanations and hourly evidence for mapped shore distances, verified-mask water fetch, obstacles, possible terrain wakes and changing wind direction. A course mapped on land blocks the numerical wind-recovery scenario.

**Coverage matters:** only a venue pack explicitly declaring a complete land/water mask can provide verified-mask fetch, and only while every ray stays inside its coverage. The six-mile scan limit is retained. A live OSM extract is always treated as incomplete: coastline fragments, holes and islands might be missing. With a mapped-water origin, or a user-confirmed water origin, it can report a *provisional distance to a mapped shore*. This is not a guarantee of uninterrupted water. User confirmation never overrides a mapped-land origin. Missing services retain the weather forecast and disclose the missing geography.

## Using the browser controls

1. Set the venue, then the course centre if it differs. The radius remains the map area; exposure calculations currently use the centre, not the whole course polygon.
2. Generate a report for an automatic elevation/full-geometry scan, or click **Download geography snapshot** to fetch the selected course directly. In **Course location and geography**, download the snapshot to reuse it later. A visible **Save geography snapshot** link remains available if the automatic browser download does not start. The snapshot includes returned vector geometry and available DEM sample positions/heights. If mapping fails but elevation succeeds, a DEM-only snapshot can still be saved. These sparse samples are not a new high-resolution terrain grid.
3. Import a local pack to avoid live Overpass calls. The browser validates coordinate ranges, closed rings, supported feature kinds, size limits, terrain-grid dimensions and source metadata. It accepts up to 20 MB; browser storage may be smaller, in which case the pack remains available for that session.
4. Check the source and coverage warnings in the report. Venue Effects now displays the actual upwind DEM and mapped obstacle assessment, with missing sources stated there. No high-resolution Poole LiDAR dataset is bundled yet. Both public Overpass endpoints tried during implementation timed out; local files are the dependable route when those services are unavailable.

## Local pack format

Use a WGS84 GeoJSON FeatureCollection with these extra top-level fields:

```json
{
  "type": "FeatureCollection",
  "version": 1,
  "name": "Venue name",
  "bbox": [-2.2, 50.6, -1.8, 50.8],
  "source": "Dataset attribution and licence",
  "source_date": "2026-11-27",
  "coverage_complete": false,
  "features": []
}
```

The coordinates above illustrate the schema, not a supplied Poole dataset. Each feature needs `properties.kind`: `water`, `land`, `island`, `woodland`, `built-up roughness`, or `shoreline`. Optional `properties.name` identifies it in the report. Area features must be Polygon/MultiPolygon; shoreline supports LineString/MultiLineString as well. Standard GeoJSON ring holes are supported. Clip data to the venue and transform coordinates to WGS84 first; the browser does not reproject arbitrary GIS files.

Set `coverage_complete: true` **only** for a complete water mask within `bbox`, including all island holes or explicit land/island polygons. In that mode, the space outside water polygons is classified as land. Do not set it on an incomplete coastline extract: it would turn missing water into land. Keep all water polygons intact within the stated extent. Attribution/date metadata remains visible in forecast evidence and exported snapshots.

An optional `elevation_grid` object has `bbox: [west,south,east,north]`, `width`, `height`, `values`, and `source`. Values are ground heights in metres, row-major from **north to south**, each row **west to east**; use JSON `null` for no-data. Supply a regular WGS84 grid after reprojection and record the vertical datum/resampling method in `source`. Maximum one million cells. Missing interpolation corners stay unknown. The runtime accepts this compact JSON grid, not a raw LiDAR GeoTIFF.

`tools/build_geography_pack.py` wraps clipped GeoJSON and an optional grid in this format, using the same JavaScript validator as the browser. It requires Python and Node only at preparation time; neither is needed on GitHub Pages. Example (the input files must contain actual prepared venue data):

```powershell
python tools/build_geography_pack.py shoreline.geojson venue.json --name "My venue" --bbox -2.2 50.6 -1.8 50.8 --source "Data provider, licence and attribution" --source-date 2026-11-27 --kind shoreline
```

For mixed layers, assign `properties.kind` in the source GeoJSON and omit `--kind`. Add `--elevation-grid terrain-grid.json` for terrain. Use `--complete-water-mask` only for a verified complete water-mask dataset, never just shoreline lines. Packs can be published as static files alongside the app and downloaded/imported; there is no automatic venue-pack catalogue yet.

## Data options

| Need | Source | Browser-only approach | Limits |
| --- | --- | --- | --- |
| Global elevation fallback | [Open-Meteo elevation API](https://open-meteo.com/en/docs/elevation-api), Copernicus GLO-90 | Existing direct API call; up to 100 coordinates per request | Approximately 90 m source spacing; the app samples much more sparsely. Too coarse for small banks and narrow ridges. A surface elevation product can include vegetation/buildings. |
| Detailed English terrain | [Environment Agency 1 m composite DTM](https://www.data.gov.uk/dataset/01b3ee39-da3f-47b6-83da-dc98e73a461f/lidar-composite-digital-terrain-model-dtm-1m) | Prepare a small local raster or sampled grid once, then serve it as a static venue file | England coverage; source tiles are too large to fetch in full for every forecast. Preserve projection, vertical datum, survey date, missing values and attribution. DTM is ground elevation, not tree/building height. |
| Shoreline, islands and harbour outlines | [Overture Base](https://docs.overturemaps.org/guides/base/) land/water geometry, or full OSM ways and multipolygon relations | Serve a clipped GeoJSON venue pack; alternatively decode [Overture PMTiles](https://docs.overturemaps.org/examples/overture-tiles/) in the browser | Full-resolution polygons are preferable for calculations; display tiles may simplify small features. Correctly assemble rings, holes and relations. Coastline segments alone do not identify which side is water. Tidal shoreline varies. |
| Vegetation and built-up cover | [ESA WorldCover](https://esa-worldcover.org/en/data-access), 10 m land-cover classes for 2020/2021; OSM or Overture land-cover polygons | Clip and resample a local classification grid before publication, or use browser raster decoding with HTTP range requests | Land-cover class is a roughness proxy, not measured aerodynamic roughness or canopy height. These WorldCover editions are historical. Treat seasonal canopy and development as uncertainties. |
| Buildings and trees | Overture/OSM footprints; local survey DSM together with a compatible DTM | Publish clipped footprints and optional obstacle heights in the venue pack | Height tags are incomplete. DSM minus DTM needs compatible dates, grid and datum; it does not uniquely identify trees. |
| Course location | User-drawn course polygon, centre and marks | Leaflet drawing or GeoJSON import, saved locally in the browser; sample multiple course points | A course can cross several exposure regimes even inside one weather-model cell. Do not equate club coordinates with the sailing area. |

Direct third-party raster/tile access needs working CORS, appropriate range responses and licence terms; it should be verified before integrating a particular endpoint. A static file hosted with this app avoids dependence on an external service during report generation. No private API key belongs in a GitHub Pages bundle.

## Further work

1. Extend the implemented course centre to multiple marks or a course polygon and compare exposure at several course points.
2. Add a versioned venue pack loader with a documented geographic extent, CRS, resolution, source dates, attribution and coverage masks. Start with Poole Harbour and the Purbeck coastline; keep the existing global scan as an explicit fallback outside the pack. Preprocessing can happen on a developer machine or in a build job; the deployed forecast remains HTML/JavaScript only.
3. Store water/land polygons, island/woodland/building footprints and a modest terrain grid. Trace upwind rays from several course points, across a direction sector rather than one exact bearing. Calculate first shore crossing, uninterrupted water fetch, intervening land distance, ridge elevation/distance and obstacle proximity. Mark rays leaving the dataset as incomplete, not open water.
4. Combine those exposure measurements with sounding stability and model winds. Explain where a wake is plausible, where gusts may mix down and where the course has differing exposure. A tree polygon does not establish a numerical wind deficit; a short water fetch does not supply a calibrated recovery percentage.
5. Validate any changes to predicted wind speed against observed harbour/offshore winds across direction and stability categories. Until then, retain the model baseline and describe geography-based scenarios with uncertainty rather than a precise correction.

A compact static venue pack is the recommended first route. Live Overpass remains useful for discovery but is an unreliable dependency for every forecast, and centre-only results should not be promoted into fetch calculations. Full global browser raster analysis is possible, but adds bandwidth, decoding and service availability concerns without first solving the course-location issue.

The course centre, pack import/storage/export, terrain-grid sampling, full-geometry rays and report integration are implemented. Course polygons, raw GeoTIFF decoding, an automatic venue catalogue and a verified high-resolution Poole dataset remain future work.

Snapshots can also contain `elevation_samples`, an array of `{latitude, longitude, elevation_m}` objects, plus `elevation_samples_source`. Imported sample heights are reused only at their recorded positions (within about 2 m); the app does not interpolate sparse rays into a continuous terrain surface. Moving the course still requires new samples or a suitable terrain grid. Partial data and service warnings remain visible in Venue Effects.
