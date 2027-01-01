# Google Open Buildings – Kathmandu import

The game optionally loads `/data/google-open-buildings-kathmandu.geojson` at startup.
This file is deliberately not fabricated or committed as sample data: it must be
generated from the official Google datasets for the Kathmandu Valley bounds.

## Required GeoJSON properties

Each feature must be a Polygon or MultiPolygon in WGS84 longitude/latitude coordinates.
The first polygon ring is used for rendering. Recommended properties:

- `height_m` (number): estimated building height in metres from the Google Open Buildings 2.5D Temporal height band.
- `confidence` (number, 0–1): building-presence confidence; features below 0.45 are ignored.
- `building` (optional): building type.
- `colour` (optional): optional wall colour.

Example feature:

```json
{
  "type": "Feature",
  "properties": {"height_m": 9.4, "confidence": 0.91, "building": "yes"},
  "geometry": {
    "type": "Polygon",
    "coordinates": [[[85.31,27.70],[85.3101,27.70],[85.3101,27.7001],[85.31,27.7001],[85.31,27.70]]]
  }
}
```

## Source and preparation

1. Use Google's official [Open Buildings 2.5D Temporal download notebook](https://colab.research.google.com/github/google-research/google-research/blob/master/building_detection/open_buildings_temporal_download_region_geotiffs.ipynb).
2. Select Nepal / Kathmandu Valley and 2023. The dataset provides building-presence and height raster bands. Its effective spatial resolution is approximately 4 m; do not treat it as survey-grade individual-building measurements.
3. Obtain building polygons from Google's [Open Buildings V3](https://sites.research.google/open-buildings/) or the OSM footprints already in the game. Intersect/sample the 2.5D height raster for each polygon, retaining the confidence/presence mask.
4. Export the resulting features as `public/data/google-open-buildings-kathmandu.geojson`.

The game merges these imported footprints with OSM, skips low-confidence features,
and avoids adding a Google feature when its centroid is within 3.5 m of an OSM
building centroid. OSM roads and routing remain authoritative.

## Important limitations

Google's 2.5D height is an estimate from Sentinel-2, not a photogrammetric 3D
building model. It can miss small/touching buildings and can be spatially offset.
The dataset is annual (2016–2023) and Google recommends masking height with
building-presence confidence. See the [official dataset documentation](https://developers.google.com/earth-engine/datasets/catalog/GOOGLE_Research_open-buildings-temporal_v1).
