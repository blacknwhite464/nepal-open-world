# NEPAL OPEN WORLD

An original, browser-first 3D motorcycle exploration game built with Three.js. The goal is to create a playable, geographically grounded Kathmandu Valley first, then expand the same world pipeline to other Nepali cities. The project uses independently sourced map data and original game code/assets; it does not copy Yatra Kathmandu's code or proprietary assets.

## Current playable foundation

- Three.js scene, third-person motorcycle, rider model, steering, acceleration, braking, walking mode and keyboard/touch controls.
- Real-world Kathmandu Valley road and building footprints requested from OpenStreetMap Overpass.
- Building massing generated from mapped footprints, with Google Open Buildings height estimates matched to OSM way IDs where available.
- Esri World Imagery satellite basemap tiles.
- AWS Terrain Tiles (Terrarium DEM) elevation surface, with a flat playable fallback if terrain data is unavailable.
- Mapped waterways, green spaces, road graph/navigation, landmarks, ambient traffic and discovery HUD.

This is an evolving alpha, not yet a photorealistic Google Earth/Yatra-equivalent reconstruction. Satellite imagery is a textured basemap, not photogrammetric 3D. Building footprints and height estimates do not provide full facade detail, and traffic/pedestrians are game simulations rather than live traffic.

## Run locally

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
node scripts/fetch-terrain.mjs
npm run dev
```

Open the local URL printed by Vite.

## Controls

- **W / ↑** accelerate or walk forward
- **S / ↓** reverse or walk backward
- **A / ←**, **D / →** steer or turn
- **Space** brake
- **E** switch between motorcycle and walking
- **F** discover a landmark when nearby
- **M** open the valley guide
- Mobile: on-screen directional and action controls

## Build

```bash
npm run build
npm run preview
```

The production site is generated in `dist/`. The GitHub Pages workflow downloads the Kathmandu elevation tiles and building-height data before publishing the site.

## Development roadmap

1. **Lock down the Kathmandu map** — reliable central-city coverage, correct coordinate alignment, road/building collision, terrain alignment and repeatable offline build assets.
2. **Improve real buildings** — validate height coverage, roof forms, facade detail and missing-building coverage without duplicating OSM footprints.
3. **Improve motorcycle feel** — suspension/lean, road-following, braking, camera tuning, collisions and a higher-detail properly licensed bike asset.
4. **Living streets** — lane-aware traffic, signals, pedestrian crossings and pedestrian navigation.
5. **Expand the world** — finish Kathmandu, then add Lalitpur and Bhaktapur, followed by Pokhara and other cities using the same tiled streaming pipeline.
6. **Performance and release** — LOD, spatial streaming, mobile GPU budgets, save data, sound and quality settings.

## Data, licensing and realism

- Roads, mapped buildings, waterways and land-use features: [OpenStreetMap](https://www.openstreetmap.org/copyright). Preserve OSM attribution and comply with ODbL when distributing derived data.
- Satellite basemap: Esri World Imagery service; follow its current attribution and use terms.
- Elevation: [AWS Terrain Tiles / Terrarium](https://registry.opendata.aws/terrain-tiles/).
- Building height estimates: Google Open Buildings-derived data already prepared for this repository; retain its dataset attribution and terms when redistributing.
- Original game code and procedural details are authored for this project.

A true photogrammetric city like a high-end Earth visualization requires licensed 3D mesh/3D Tiles coverage and a compatible streaming service. The current free-data pipeline provides real roads, footprints, estimated building heights, terrain and satellite imagery, but cannot honestly claim complete photorealistic 3D buildings.
