import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

let elevationSampler = null;
export function getKathmanduElevationAtWorld(x, z) {
  return elevationSampler ? elevationSampler(x, z) : 0;
}

// Central Kathmandu is loaded first as a compact OpenStreetMap area for a faster first render.
export const MAP_CENTER = { lat: 27.7048, lon: 85.3076 };
// Full Kathmandu Valley coverage: Kathmandu, Kirtipur, Patan, Bhaktapur,
// Madhyapur Thimi, Budhanilkantha and the northern/southern valley edges.
const VALLEY_BOUNDS = { south: 27.600, west: 85.200, north: 27.800, east: 85.470 };
// Nine smaller sectors keep Overpass requests bounded while covering the full valley.
const TILE_ROWS = 3, TILE_COLS = 3;
// Raster street tiles provide an immediate, recognizable real map even when Overpass vector data is slow.
export function loadKathmanduRasterMap(scene) {
  const group = new THREE.Group();
  group.name = 'REAL_ESRI_SATELLITE_IMAGERY';
  const loader = new THREE.TextureLoader();
  loader.crossOrigin = 'anonymous';
  const jobs = [];
  const addLayer = (zoom, radius, yOffset, label) => {
    const n = 2 ** zoom;
    const latRad = MAP_CENTER.lat * Math.PI / 180;
    const centerX = (MAP_CENTER.lon + 180) / 360 * n;
    const centerY = (1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2 * n;
    const tileMeters = 40075016.686 * Math.cos(latRad) / n;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const tx = Math.floor(centerX) + dx;
        const ty = Math.floor(centerY) + dy;
        const x = (tx + 0.5 - centerX) * tileMeters;
        const z = (centerY - (ty + 0.5)) * tileMeters;
        const tileGeo = new THREE.PlaneGeometry(tileMeters, tileMeters, 32, 32);
        tileGeo.rotateX(-Math.PI / 2);
        const vertices = tileGeo.getAttribute('position');
        for (let vertex = 0; vertex < vertices.count; vertex++) {
          const worldX = x + vertices.getX(vertex);
          const worldZ = z + vertices.getZ(vertex);
          vertices.setY(vertex, getKathmanduElevationAtWorld(worldX, worldZ) + yOffset);
        }
        vertices.needsUpdate = true;
        tileGeo.computeVertexNormals();
        const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
        const mesh = new THREE.Mesh(tileGeo, material);
        mesh.position.set(x, 0, z);
        mesh.name = label + '_' + zoom + '_' + tx + '_' + ty;
        group.add(mesh);
        const url = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
        jobs.push(new Promise(resolve => {
          loader.load(url, texture => {
            texture.colorSpace = THREE.SRGBColorSpace;
            material.map = texture;
            material.needsUpdate = true;
            resolve(true);
          }, undefined, error => {
            console.warn('Satellite imagery tile failed:', url, error);
            resolve(false);
          });
        }));
      }
    }
  };
  // Zoom 13 covers the expanded full valley; sharper zoom-16 and zoom-18
  // overlays add detail around central Kathmandu for street-level riding.
  addLayer(13, 3, 0.025, 'VALLEY_SATELLITE');
  addLayer(16, 3, 0.04, 'CENTRAL_KATHMANDU_SATELLITE');
  // Higher-detail imagery for the playable central riding area.
  addLayer(18, 1, 0.055, 'STREET_LEVEL_KATHMANDU_SATELLITE');
  scene.add(group);
  return Promise.all(jobs).then(results => ({
    group, loadedTiles: results.filter(Boolean).length, totalTiles: results.length
  }));
}


/**
 * Keep high-resolution satellite imagery resident around the player.
 * Low-resolution valley coverage remains underneath as a seamless fallback.
 */
export function updateKathmanduRasterStreaming(group, worldX, worldZ) {
  if (!group) return;
  const zoom = 16, radius = 2;
  const n = 2 ** zoom;
  const latRad = MAP_CENTER.lat * Math.PI / 180;
  const centerX = (MAP_CENTER.lon + 180) / 360 * n;
  const centerY = (1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2 * n;
  const tileMeters = 40075016.686 * Math.cos(latRad) / n;
  const centerTileX = Math.floor(centerX + worldX / tileMeters);
  const centerTileY = Math.floor(centerY - worldZ / tileMeters);
  const state = group.userData.rasterStream || (group.userData.rasterStream = { tiles: new Map(), center: '' });
  const key = centerTileX + ':' + centerTileY;
  if (state.center === key) return;
  state.center = key;
  const loader = new THREE.TextureLoader();
  loader.crossOrigin = 'anonymous';
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const tx = centerTileX + dx, ty = centerTileY + dy;
      const tileKey = tx + ':' + ty;
      if (state.tiles.has(tileKey)) continue;
      const x = (tx + 0.5 - centerX) * tileMeters;
      const z = (centerY - (ty + 0.5)) * tileMeters;
      const geometry = new THREE.PlaneGeometry(tileMeters, tileMeters, 12, 12);
      geometry.rotateX(-Math.PI / 2);
      const vertices = geometry.getAttribute('position');
      for (let i = 0; i < vertices.count; i++) {
        const wx = x + vertices.getX(i), wz = z + vertices.getZ(i);
        vertices.setY(i, getKathmanduElevationAtWorld(wx, wz) + 0.075);
      }
      vertices.needsUpdate = true;
      geometry.computeVertexNormals();
      const material = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, 0, z);
      mesh.name = 'STREAMED_VALLEY_IMAGERY_' + zoom + '_' + tx + '_' + ty;
      mesh.frustumCulled = true;
      group.add(mesh);
      state.tiles.set(tileKey, { mesh, material, lastUsed: performance.now() });
      const url = `https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${zoom}/${ty}/${tx}`;
      loader.load(url, texture => {
        texture.colorSpace = THREE.SRGBColorSpace;
        material.map = texture;
        material.needsUpdate = true;
      }, undefined, () => {
        // Keep the valley basemap visible if a streamed high-resolution tile fails.
        mesh.visible = false;
      });
    }
  }
  for (const [tileKey, tile] of state.tiles) {
    const [tx, ty] = tileKey.split(':').map(Number);
    if (Math.abs(tx - centerTileX) > radius + 1 || Math.abs(ty - centerTileY) > radius + 1) {
      group.remove(tile.mesh);
      tile.mesh.geometry.dispose();
      tile.material.map?.dispose();
      tile.material.dispose();
      state.tiles.delete(tileKey);
    }
  }
}

/**
 * Build a real 3D Kathmandu Valley terrain surface from AWS Terrain Tiles
 * (Terrarium DEM). Heights are decoded from RGB pixels; no hand-made hills.
 */
export async function loadKathmanduTerrain(scene) {
  const zoom = 12;
  const n = 2 ** zoom;
  const lat = MAP_CENTER.lat, lon = MAP_CENTER.lon;
  const latRad = lat * Math.PI / 180;
  const centerX = (lon + 180) / 360 * n;
  const centerY = (1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2 * n;
  const baseX = Math.floor(centerX), baseY = Math.floor(centerY);
  const tileMeters = 40075016.686 * Math.cos(latRad) / n;

  // Try both standard AWS S3 URL styles; tolerate an individual missing tile.
  const loadTile = async (x, y) => {
    const localTile = `${import.meta.env.BASE_URL}terrain/${x}_${y}.png`;
    const urls = [
      localTile,
      `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${zoom}/${x}/${y}.png`,
      `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${y}.png`
    ];
    let lastError;
    for (const url of urls) {
      try {
        const pixels = await new Promise((resolve, reject) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          const timer = setTimeout(() => reject(new Error('Terrain tile timed out')), 12000);
          img.onload = () => {
            try {
              const canvas = document.createElement('canvas');
              canvas.width = canvas.height = 256;
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              ctx.drawImage(img, 0, 0);
              const data = ctx.getImageData(0, 0, 256, 256).data;
              clearTimeout(timer);
              resolve(data);
            } catch (error) { clearTimeout(timer); reject(error); }
          };
          img.onerror = () => { clearTimeout(timer); reject(new Error('Image request failed')); };
          img.src = url;
        });
        return { x, y, pixels };
      } catch (error) { lastError = error; }
    }
    console.warn('DEM tile unavailable', x, y, lastError);
    return null;
  };

  const jobs = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    jobs.push(loadTile(baseX + dx, baseY + dy));
  }
  const results = await Promise.all(jobs);
  const tiles = results.filter(Boolean);
  const centerTile = tiles.find(t => t.x === baseX && t.y === baseY);
  if (!centerTile || tiles.length < 5) {
    throw new Error('Elevation service unavailable: only ' + tiles.length + '/9 tiles loaded');
  }
  const px = Math.max(0, Math.min(255, Math.floor((centerX - baseX) * 256)));
  const py = Math.max(0, Math.min(255, Math.floor((centerY - baseY) * 256)));
  const ci = (py * 256 + px) * 4;
  const referenceElevation = centerTile.pixels[ci] * 256 + centerTile.pixels[ci + 1] + centerTile.pixels[ci + 2] / 256 - 32768;
  const tileLookup = new Map(tiles.map(tile => [`${tile.x},${tile.y}`, tile]));
  elevationSampler = (worldX, worldZ) => {
    const tx = centerX + worldX / tileMeters;
    const ty = centerY - worldZ / tileMeters;
    const tileX = Math.floor(tx), tileY = Math.floor(ty);
    const tile = tileLookup.get(`${tileX},${tileY}`);
    if (!tile) return 0;
    const ix = Math.max(0, Math.min(255, Math.round((tx - tileX) * 255)));
    const iy = Math.max(0, Math.min(255, Math.round((ty - tileY) * 255)));
    const p = (iy * 256 + ix) * 4;
    const elevation = tile.pixels[p] * 256 + tile.pixels[p + 1] + tile.pixels[p + 2] / 256 - 32768;
    return (elevation - referenceElevation) * verticalScale;
  };
  const group = new THREE.Group();
  group.name = 'REAL_NEPAL_DIGITAL_ELEVATION_TERRAIN';
  const segments = 64;
  const verticalScale = 0.22;
  for (const tile of tiles) {
    const positions = [], uvs = [], indices = [];
    for (let iy = 0; iy <= segments; iy++) {
      for (let ix = 0; ix <= segments; ix++) {
        const sx = Math.min(255, Math.floor(ix / segments * 255));
        const sy = Math.min(255, Math.floor(iy / segments * 255));
        const p = (sy * 256 + sx) * 4;
        const elevation = tile.pixels[p] * 256 + tile.pixels[p + 1] + tile.pixels[p + 2] / 256 - 32768;
        const localX = (tile.x + ix / segments - centerX) * tileMeters;
        const localZ = (centerY - tile.y - iy / segments) * tileMeters;
        positions.push(localX, (elevation - referenceElevation) * verticalScale, localZ);
        uvs.push(ix / segments, 1 - iy / segments);
        if (ix < segments && iy < segments) {
          const a = iy * (segments + 1) + ix;
          const b = a + segments + 1;
          indices.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({ color: 0x87957a, roughness: 1, metalness: 0, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = 'REAL_DEM_TILE_' + tile.x + '_' + tile.y;
    group.add(mesh);
  }
  scene.add(group);
  return { group, tileCount: tiles.length, referenceElevation: Math.round(referenceElevation) };
}

export function geoToWorld(lat, lon) {
  const x = (lon - MAP_CENTER.lon) * 111320 * Math.cos(MAP_CENTER.lat * Math.PI / 180);
  const z = (MAP_CENTER.lat - lat) * 110540;
  return { x, z };
}
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];
function tileQuery(bbox) {
  return `[out:json][timeout:75];(
    way["highway"~"^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|service|pedestrian|footway|path|steps|cycleway|track|busway)$"](${bbox});
    way["building"](${bbox});
    way["waterway"~"^(river|stream|canal|drain)$"](${bbox});
    way["natural"~"^(water|wood)$"](${bbox});
    way["leisure"~"^(park|garden|nature_reserve)$"](${bbox});
    way["landuse"~"^(grass|forest|recreation_ground|meadow)$"](${bbox});
  );out body;>;out skel qt;`;
}
async function fetchTile(south, west, north, east) {
  const bbox = [south, west, north, east].join(',');
  let lastError;
  for (const endpoint of OVERPASS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(tileQuery(bbox)),
        signal: AbortSignal.timeout(45000)
      });
      if (!response.ok) throw new Error('OpenStreetMap server returned ' + response.status);
      return await response.json();
    } catch (error) { lastError = error; }
  }
  throw lastError || new Error('OpenStreetMap tile unavailable');
}

function roadWidth(highway, tags = {}) {
  const taggedWidth = Number.parseFloat(String(tags.width || '').replace(/m$/i, ''));
  if (Number.isFinite(taggedWidth) && taggedWidth >= 2 && taggedWidth <= 40) return taggedWidth;
  const lanes = Number.parseFloat(tags.lanes);
  if (Number.isFinite(lanes) && lanes >= 1 && lanes <= 8) return Math.max(3.2, Math.min(24, lanes * 3.1 + 1.2));
  return ({ motorway: 13, motorway_link: 9, trunk: 11, trunk_link: 8, primary: 10, primary_link: 7.5, secondary: 8, secondary_link: 6.5, tertiary: 7, tertiary_link: 5.8, unclassified: 6, residential: 5.5, living_street: 4.5, service: 3.5, pedestrian: 3.2, footway: 1.8, path: 1.7, steps: 1.8, cycleway: 2.2, track: 2.8, busway: 6 })[highway] || 5;
}
// Build a thin, terrain-draped road ribbon instead of raised box segments.
function segment(group, a, b, width, material, y = null) {
  const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
  if (length < 0.5) return;
  const nx = dz / length, nz = -dx / length, half = width / 2;
  const leftA = { x: a.x + nx * half, z: a.z + nz * half };
  const rightA = { x: a.x - nx * half, z: a.z - nz * half };
  const leftB = { x: b.x + nx * half, z: b.z + nz * half };
  const rightB = { x: b.x - nx * half, z: b.z - nz * half };
  const surfaceY = point => y === null ? getKathmanduElevationAtWorld(point.x, point.z) + 0.105 : y;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    leftA.x, surfaceY(leftA), leftA.z,
    rightA.x, surfaceY(rightA), rightA.z,
    leftB.x, surfaceY(leftB), leftB.z,
    rightB.x, surfaceY(rightB), rightB.z
  ], 3));
  geometry.setIndex([0, 1, 2, 1, 3, 2]);
  geometry.computeVertexNormals();
  const batches = group.userData.segmentBatches || (group.userData.segmentBatches = new Map());
  if (!batches.has(material)) batches.set(material, []);
  batches.get(material).push(geometry);
}
function finishSegmentBatches(group) {
  const batches = group.userData.segmentBatches;
  if (!batches) return;
  for (const [material, geometries] of batches) {
    if (!geometries.length) continue;
    const merged = mergeGeometries(geometries, false);
    geometries.forEach(geometry => geometry.dispose());
    if (!merged) continue;
    merged.computeBoundingSphere();
    group.add(new THREE.Mesh(merged, material));
  }
  batches.clear();
  delete group.userData.segmentBatches;
}
function polygonMesh(points, material, y) {
  if (points.length < 4) return null;
  const ring = points.map(p => [p.x, -p.z]);
  if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) > 0.1) ring.push(ring[0]);
  const shape = new THREE.Shape();
  shape.moveTo(ring[0][0], ring[0][1]);
  for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], ring[i][1]);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.y = y;
  return mesh;
}
export async function loadKathmanduOSM(scene) {
  const tileJobs = [];
  for (let row = 0; row < TILE_ROWS; row++) {
    for (let col = 0; col < TILE_COLS; col++) {
      const south = VALLEY_BOUNDS.south + (VALLEY_BOUNDS.north - VALLEY_BOUNDS.south) * row / TILE_ROWS;
      const north = VALLEY_BOUNDS.south + (VALLEY_BOUNDS.north - VALLEY_BOUNDS.south) * (row + 1) / TILE_ROWS;
      const west = VALLEY_BOUNDS.west + (VALLEY_BOUNDS.east - VALLEY_BOUNDS.west) * col / TILE_COLS;
      const east = VALLEY_BOUNDS.west + (VALLEY_BOUNDS.east - VALLEY_BOUNDS.west) * (col + 1) / TILE_COLS;
      tileJobs.push({ south, west, north, east });
    }
  }
  // Request the central Kathmandu sector first so the playable city core is
  // prioritized before the outer valley sectors.
  const centerRow = Math.min(TILE_ROWS - 1, Math.floor((MAP_CENTER.lat - VALLEY_BOUNDS.south) / (VALLEY_BOUNDS.north - VALLEY_BOUNDS.south) * TILE_ROWS));
  const centerCol = Math.min(TILE_COLS - 1, Math.floor((MAP_CENTER.lon - VALLEY_BOUNDS.west) / (VALLEY_BOUNDS.east - VALLEY_BOUNDS.west) * TILE_COLS));
  const centerIndex = centerRow * TILE_COLS + centerCol;
  const orderedJobs = [tileJobs[centerIndex], ...tileJobs.filter((_, index) => index !== centerIndex)];
  const tileResults = [];
  const tileErrors = [];
  // Load the central Kathmandu sector first, then request the surrounding
  // sectors together. Each endpoint has a short timeout so the game cannot
  // remain behind the loading screen indefinitely.
  const central = await Promise.allSettled([
    fetchTile(orderedJobs[0].south, orderedJobs[0].west, orderedJobs[0].north, orderedJobs[0].east)
  ]);
  if (central[0].status === 'fulfilled') tileResults.push(central[0].value);
  else tileErrors.push(central[0].reason?.message || 'Central Kathmandu sector failed');
  const outer = await Promise.allSettled(orderedJobs.slice(1).map(tile =>
    fetchTile(tile.south, tile.west, tile.north, tile.east)
  ));
  for (const result of outer) {
    if (result.status === 'fulfilled') tileResults.push(result.value);
    else tileErrors.push(result.reason?.message || 'A map sector failed');
  }
  if (!tileResults.length) throw new Error('All OpenStreetMap sectors failed: ' + tileErrors.join('; '));

  const nodes = new Map(), waysById = new Map();
  for (const data of tileResults) {
    for (const element of data.elements || []) {
      if (element.type === 'node') nodes.set(element.id, geoToWorld(element.lat, element.lon));
      if (element.type === 'way') waysById.set(element.id, element);
    }
  }
  // Optional Google Open Buildings import. The GeoJSON is generated from
  // Google's public Open Buildings footprint + 2.5D height datasets and is
  // kept as a separate static asset so gameplay never depends on Earth Engine.
  let googleBuildingCount = 0;
  const osmBuildingCenters = [];
  for (const way of waysById.values()) {
    if (!way.tags?.building) continue;
    const mapped = (way.nodes || []).map(id => nodes.get(id)).filter(Boolean);
    if (mapped.length < 3) continue;
    osmBuildingCenters.push({
      x: mapped.reduce((sum, point) => sum + point.x, 0) / mapped.length,
      z: mapped.reduce((sum, point) => sum + point.z, 0) / mapped.length
    });
  }
  const osmCenterGrid = new Map();
  for (const center of osmBuildingCenters) {
    const key = `${Math.floor(center.x / 8)},${Math.floor(center.z / 8)}`;
    if (!osmCenterGrid.has(key)) osmCenterGrid.set(key, []);
    osmCenterGrid.get(key).push(center);
  }
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/google-open-buildings-kathmandu.geojson`, {
      signal: AbortSignal.timeout(9000)
    });
    if (response.ok) {
      const collection = await response.json();
      let syntheticId = -1;
      for (const feature of collection.features || []) {
        const props = feature.properties || {};
        const confidence = Number(props.confidence ?? props.building_presence ?? 1);
        const rawHeight = Number(props.height_m ?? props.height ?? props.building_height);
        if (!Number.isFinite(confidence) || confidence < 0.45) continue;
        const polygon = feature.geometry?.type === 'Polygon'
          ? feature.geometry.coordinates?.[0]
          : feature.geometry?.type === 'MultiPolygon' ? feature.geometry.coordinates?.[0]?.[0] : null;
        if (!polygon || polygon.length < 4) continue;
        const points = polygon.map(([lon, lat]) => geoToWorld(lat, lon));
        if (points.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.z))) continue;
        // OSM remains authoritative where it already maps a building. Avoid
        // adding a second mass almost on top of an existing OSM footprint.
        const cx = points.reduce((sum, point) => sum + point.x, 0) / points.length;
        const cz = points.reduce((sum, point) => sum + point.z, 0) / points.length;
        const gx = Math.floor(cx / 8), gz = Math.floor(cz / 8);
        let overlapsOsm = false;
        for (let dx = -1; dx <= 1 && !overlapsOsm; dx++) {
          for (let dz = -1; dz <= 1 && !overlapsOsm; dz++) {
            const nearby = osmCenterGrid.get(`${gx + dx},${gz + dz}`) || [];
            overlapsOsm = nearby.some(center => Math.hypot(cx - center.x, cz - center.z) < 3.5);
          }
        }
        if (overlapsOsm) continue;
        const nodeIds = [];
        for (const point of points) {
          const id = syntheticId--;
          nodes.set(id, point);
          nodeIds.push(id);
        }
        const tags = { building: props.building || 'yes', source: 'Google Open Buildings' };
        if (Number.isFinite(rawHeight) && rawHeight >= 2 && rawHeight <= 100) tags.height = String(rawHeight);
        if (props.colour || props['building:colour']) tags['building:colour'] = String(props.colour || props['building:colour']);
        waysById.set(syntheticId--, { type: 'way', id: syntheticId + 1, nodes: nodeIds, tags });
        googleBuildingCount++;
      }
    }
  } catch (error) {
    console.info('Google Open Buildings asset not installed yet; using OSM buildings:', error?.message || error);
  }

  // Match Google's 2023 height estimates to the exact OSM way IDs.
  // Footprints and road geometry remain sourced from the live OSM tiles.
  let googleHeightCount = 0;
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}data/kathmandu_google_height_by_osm_id.json`, {
      signal: AbortSignal.timeout(9000)
    });
    if (response.ok) {
      const heightByOsmId = await response.json();
      for (const [id, rawHeight] of Object.entries(heightByOsmId)) {
        const way = waysById.get(Number(id));
        if (!way?.tags?.building) continue;
        const height = Number(rawHeight);
        if (!Number.isFinite(height) || height < 2 || height > 100) continue;
        way.tags.height = String(height);
        way.tags['height:source'] = 'Google Open Buildings 2023';
        googleHeightCount++;
      }
    } else {
      console.info('Google building-height database not installed; using OSM height fallback.');
    }
  } catch (error) {
    console.info('Google building-height database unavailable; using OSM height fallback:', error?.message || error);
  }
  console.info('Google Open Buildings height matches:', googleHeightCount);

// The Kathmandu OSM extract contains far more footprints than the old 30k cap.
// Keep the first playable release bounded, but expose more mapped buildings.
// Facade details remain instanced and separately capped below for GPU stability.
  const ways = [...waysById.values()];
  const roads = new THREE.Group(); roads.name = 'REAL_OPENSTREETMAP_ROADS';
  const buildings = new THREE.Group(); buildings.name = 'REAL_OPENSTREETMAP_BUILDING_FOOTPRINTS';
  const greenSpaces = new THREE.Group(); greenSpaces.name = 'REAL_OPENSTREETMAP_GREEN_SPACES';
  const waterways = new THREE.Group(); waterways.name = 'REAL_OPENSTREETMAP_WATERWAYS';
  // High-contrast, lightly transparent road overlays keep real street geometry
  // readable over satellite imagery without replacing the underlying map.
  const asphalt = new THREE.MeshBasicMaterial({
    color: 0x62696b, transparent: true, opacity: 0.88,
    side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2
  });
  const footpath = new THREE.MeshBasicMaterial({
    color: 0xd0c6b4, transparent: true, opacity: 0.82,
    side: THREE.DoubleSide, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3
  });
  const buildingPalette = [0xd8cbbb, 0xc6ad98, 0xe0d8c9, 0xb5c0c0, 0xcab29f, 0xa38d7d];
  const buildingMaterials = new Map();
  const buildingMaterialFor = (tags, index) => {
    const raw = String(tags['building:colour'] || tags.colour || '').trim().toLowerCase();
    const named = { white: 0xe8e4da, beige: 0xc8b99e, cream: 0xd8c8a8, red: 0x9f493b, brown: 0x795744, brick: 0x995443, grey: 0x92918c, gray: 0x92918c, blue: 0x718d9d, green: 0x788a70, yellow: 0xc6ad70, pink: 0xb98f91, black: 0x343638 };
    const hex = raw.match(/^#?([0-9a-f]{6})$/i);
    const color = hex ? Number.parseInt(hex[1], 16) : (named[raw] ?? buildingPalette[index % buildingPalette.length]);
    const key = String(color);
    if (!buildingMaterials.has(key)) {
      if (buildingMaterials.size >= 32) return [...buildingMaterials.values()][index % buildingMaterials.size];
      buildingMaterials.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.94 }));
    }
    return buildingMaterials.get(key);
  };
  const windowMaterial = new THREE.MeshStandardMaterial({ color: 0x263e4c, roughness: 0.28, metalness: 0.32, emissive: 0x101d27, emissiveIntensity: 0.16 });
  const tankMaterial = new THREE.MeshStandardMaterial({ color: 0x66747a, roughness: 0.72, metalness: 0.12 });
  const windowMatrices = [];
  const balconyMatrices = [];
  const balconyRailMatrices = [];
  const tankMatrices = [];
  const roofParapetMatrices = [];
  const solarPanelMatrices = [];
  const rooftopShedMatrices = [];
  const roofGeometries = [];
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x969a96, roughness: 0.96, metalness: 0, side: THREE.DoubleSide });
  const facadeWindow = new THREE.BoxGeometry(0.92, 1.08, 0.10);
  const balconyGeometry = new THREE.BoxGeometry(1.55, 0.13, 0.58);
  const balconyRailGeometry = new THREE.BoxGeometry(1.55, 0.68, 0.065);
  const balconyMaterial = new THREE.MeshStandardMaterial({ color: 0xaaa69b, roughness: 0.9, metalness: 0.05 });
  const balconyRailMaterial = new THREE.MeshStandardMaterial({ color: 0x50595a, roughness: 0.62, metalness: 0.42 });
  const tankGeometry = new THREE.CylinderGeometry(0.58, 0.58, 1.05, 10);
  const parkMaterial = new THREE.MeshStandardMaterial({ color: 0x557d55, roughness: 1, side: THREE.DoubleSide });
  const woodlandMaterial = new THREE.MeshStandardMaterial({ color: 0x365f43, roughness: 1, side: THREE.DoubleSide });
  const waterMaterial = new THREE.MeshStandardMaterial({ color: 0x397f9b, roughness: 0.35, metalness: 0.08, side: THREE.DoubleSide });
  const collisionBounds = [];
  // Batch real building geometry by material to keep dense Kathmandu blocks performant.
  const buildingBatches = new Map();
  const roadPaths = [];
  const roadGraph = new Map();
  let roadCount = 0, buildingCount = 0, greenCount = 0, waterwayCount = 0, spawn = null, nearest = Infinity;

  for (const way of ways) {
    const points = (way.nodes || []).map(id => nodes.get(id)).filter(Boolean);
    const tags = way.tags || {};
    if (tags.highway && points.length > 1) {
      if (['primary','secondary','tertiary','residential','unclassified','living_street'].includes(tags.highway) && points.length > 3) {
        roadPaths.push(points.map(point => ({ x: point.x, z: point.z })));
      }
      const roadNodeIds = (way.nodes || []).filter(id => nodes.has(id));
      for (const id of roadNodeIds) {
        if (!roadGraph.has(id)) {
          const point = nodes.get(id);
          roadGraph.set(id, { id, x: point.x, z: point.z, edges: [] });
        }
      }
      const reverseOnly = tags.oneway === '-1';
      const oneWay = reverseOnly || tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === 'true' || ['motorway','motorway_link','trunk_link'].includes(tags.highway);
      for (let i = 1; i < roadNodeIds.length; i++) {
        const from = roadGraph.get(roadNodeIds[i - 1]), to = roadGraph.get(roadNodeIds[i]);
        const distance = Math.hypot(to.x - from.x, to.z - from.z);
        if (distance < 0.2) continue;
        if (reverseOnly) to.edges.push({ to: from.id, distance });
        else from.edges.push({ to: to.id, distance });
        if (!oneWay) to.edges.push({ to: from.id, distance });
      }
      const material = ['pedestrian','footway','path','steps','cycleway'].includes(tags.highway) ? footpath : asphalt;
      for (let i = 1; i < points.length; i++) { segment(roads, points[i - 1], points[i], roadWidth(tags.highway, tags), material); roadCount++; }
      for (const p of points) {
        const distance = Math.hypot(p.x, p.z);
        if (distance < nearest) { nearest = distance; spawn = { x: p.x, z: p.z }; }
      }
    }
    if (tags.waterway && points.length > 1) {
      const width = tags.waterway === 'river' ? 7 : tags.waterway === 'stream' ? 2.8 : 3.5;
      for (let i = 1; i < points.length; i++) { segment(waterways, points[i - 1], points[i], width, waterMaterial, 0.015); waterwayCount++; }
    }
    if ((tags.leisure || tags.landuse || tags.natural === 'wood' || tags.natural === 'water') && points.length >= 4) {
      const isWater = tags.natural === 'water';
      const isWood = tags.natural === 'wood' || tags.landuse === 'forest';
      const mesh = polygonMesh(points, isWater ? waterMaterial : isWood ? woodlandMaterial : parkMaterial, isWater ? 0.012 : 0.004);
      if (mesh) { (isWater ? waterways : greenSpaces).add(mesh); if (!isWater) greenCount++; }
    }
    if (tags.building && points.length >= 4 && buildingCount < 45000) {
      const ring = points.map(p => [p.x, -p.z]);
      if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) > 0.1) ring.push(ring[0]);
      const shape = new THREE.Shape();
      shape.moveTo(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], ring[i][1]);
      const buildingType = String(tags.building).toLowerCase();
      const areaTag = Number.parseFloat(tags['building:levels']);
      const levels = Math.max(1, Math.min(16, areaTag || (
        /apartments|commercial|office|hotel|hospital|university|school/.test(buildingType) ? 4 :
        /industrial|warehouse|retail/.test(buildingType) ? 2 : 2
      )));
      const explicitHeight = Number.parseFloat(String(tags.height || '').replace(/m$/i, ''));
      const roofHeight = Math.max(0, Math.min(8, Number.parseFloat(String(tags['roof:height'] || '').replace(/m$/i, '')) || 0));
      // Google Open Buildings heights are estimates; prefer valid mapped height,
      // otherwise retain the OSM height/levels fallback.
      const height = Math.max(3.2, Math.min(80, (Number.isFinite(explicitHeight) && explicitHeight > 0 ? explicitHeight : levels * 3.05) + roofHeight));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      geometry.rotateX(-Math.PI / 2);
      const baseY = points.reduce((sum, point) => sum + getKathmanduElevationAtWorld(point.x, point.z), 0) / points.length;
      geometry.translate(0, baseY + 0.10, 0);
      // Give every real OSM footprint a separate, flat concrete rooftop surface.
      // This breaks the single-colour extrusion look without inventing new footprints.
      const roofGeometry = new THREE.ShapeGeometry(shape);
      roofGeometry.rotateX(-Math.PI / 2);
      roofGeometry.translate(0, baseY + height + 0.13, 0);
      roofGeometries.push(roofGeometry);
      const materialIndex = /apartments|commercial|office|hotel|hospital|university|school/.test(buildingType) ? 2 :
        /industrial|warehouse/.test(buildingType) ? 3 :
        /religious|temple|church|monastery/.test(buildingType) ? 4 :
        /retail|kiosk/.test(buildingType) ? 1 : (buildingCount % 6);
      const wallMaterial = buildingMaterialFor(tags, materialIndex);
      if (!buildingBatches.has(wallMaterial)) buildingBatches.set(wallMaterial, { positions: [], normals: [], indices: [], vertexCount: 0 });
      const batch = buildingBatches.get(wallMaterial);
      // Add facade windows along every mapped wall, using real footprint edges and tagged floor count.
      const windowRows = Math.max(1, Math.min(14, Math.floor(height / 3.05)));
      for (let edge = 0; edge < points.length; edge++) {
        const a = points[edge], b = points[(edge + 1) % points.length];
        const dx = b.x - a.x, dz = b.z - a.z, edgeLength = Math.hypot(dx, dz);
        if (edgeLength < 3.4) continue;
        const yaw = Math.atan2(-dz, dx);
        const normalX = -dz / edgeLength, normalZ = dx / edgeLength;
        // Low concrete parapets are characteristic of Kathmandu flat-roof
        // buildings. Model them as individual roof-edge elements, not a taller
        // extrusion, so the skyline gains a believable roof silhouette.
        if (edgeLength > 2.4 && roofParapetMatrices.length < 65000) {
          const parapetPosition = new THREE.Vector3(
            (a.x + b.x) / 2,
            baseY + height + 0.36,
            (a.z + b.z) / 2
          );
          const parapetRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          roofParapetMatrices.push(new THREE.Matrix4().compose(
            parapetPosition, parapetRotation,
            new THREE.Vector3(edgeLength + 0.12, 0.72, 0.18)
          ));
        }
        const count = Math.min(10, Math.max(1, Math.floor((edgeLength - 1.2) / 3.4)));
        for (let row = 0; row < windowRows; row++) {
          for (let col = 0; col < count; col++) {
            if (windowMatrices.length >= 95000) break;
            const t = (col + 0.5) / count;
            const wx = a.x + dx * t, wz = a.z + dz * t;
            const wy = baseY + 0.10 + Math.min(height - 0.75, 1.75 + row * 3.05);
            for (const side of [-1, 1]) {
              if (windowMatrices.length >= 95000) break;
              const matrix = new THREE.Matrix4().compose(
                new THREE.Vector3(wx + normalX * side * 0.075, wy, wz + normalZ * side * 0.075),
                new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
                new THREE.Vector3(1, 1, 1)
              );
              windowMatrices.push(matrix);
              // Alternate projecting concrete balconies along mapped street facades.
              if (col % 2 === 0 && edgeLength > 5.5 && balconyMatrices.length < 24000) {
                const balconyPosition = new THREE.Vector3(wx + normalX * side * 0.34, wy - 0.78, wz + normalZ * side * 0.34);
                const balconyRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
                balconyMatrices.push(new THREE.Matrix4().compose(balconyPosition, balconyRotation, new THREE.Vector3(1, 1, 1)));
                const railPosition = balconyPosition.clone(); railPosition.y += 0.39;
                balconyRailMatrices.push(new THREE.Matrix4().compose(railPosition, balconyRotation, new THREE.Vector3(1, 1, 1)));
              }
            }
          }
        }
      }
      // Rooftop solar hot-water collectors and small service sheds add locally
      // recognizable Kathmandu roof detail without changing mapped footprints.
      const xs = points.map(point => point.x), zs = points.map(point => point.z);
      const roofCenterX = (Math.min(...xs) + Math.max(...xs)) / 2;
      const roofCenterZ = (Math.min(...zs) + Math.max(...zs)) / 2;
      if (height >= 6 && buildingCount % 5 === 0 && solarPanelMatrices.length < 9000) {
        const panelPosition = new THREE.Vector3(roofCenterX, baseY + height + 0.34, roofCenterZ);
        const panelRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.18);
        solarPanelMatrices.push(new THREE.Matrix4().compose(panelPosition, panelRotation, new THREE.Vector3(1.65, 0.12, 1.05)));
      }
      if (height >= 7 && buildingCount % 11 === 0 && rooftopShedMatrices.length < 3200) {
        rooftopShedMatrices.push(new THREE.Matrix4().compose(
          new THREE.Vector3(roofCenterX - 1.2, baseY + height + 0.72, roofCenterZ + 1.1),
          new THREE.Quaternion(), new THREE.Vector3(1.8, 1.25, 1.7)
        ));
      }
      // Common Kathmandu rooftop water tanks; keep them instanced for low draw-call cost.
      if (height >= 5.8 && buildingCount % 3 === 0 && tankMatrices.length < 5000) {
        const cx = roofCenterX;
        const cz = roofCenterZ;
        const matrix = new THREE.Matrix4().compose(
          new THREE.Vector3(cx, baseY + height + 0.68, cz),
          new THREE.Quaternion(),
          new THREE.Vector3(1, 1, 1)
        );
        tankMatrices.push(matrix);
      }
      const positionArray = geometry.getAttribute('position').array;
      const normalArray = geometry.getAttribute('normal').array;
      const indexArray = geometry.index ? geometry.index.array : null;
      batch.positions.push(...positionArray);
      batch.normals.push(...normalArray);
      if (indexArray) {
        for (const index of indexArray) batch.indices.push(index + batch.vertexCount);
      } else {
        for (let index = 0; index < positionArray.length / 3; index++) batch.indices.push(index + batch.vertexCount);
      }
      batch.vertexCount += positionArray.length / 3;
      geometry.dispose();
      collisionBounds.push({
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        z: (Math.min(...zs) + Math.max(...zs)) / 2,
        w: Math.max(2, Math.max(...xs) - Math.min(...xs)),
        d: Math.max(2, Math.max(...zs) - Math.min(...zs))
      });
      buildingCount++;
    }
  }
  if (windowMatrices.length) {
    const windows = new THREE.InstancedMesh(facadeWindow, windowMaterial, windowMatrices.length);
    windowMatrices.forEach((matrix, index) => windows.setMatrixAt(index, matrix));
    windows.instanceMatrix.needsUpdate = true;
    windows.name = 'REAL_KATHMANDU_FACADE_WINDOWS';
    buildings.add(windows);
  }
  if (balconyMatrices.length) {
    const balconies = new THREE.InstancedMesh(balconyGeometry, balconyMaterial, balconyMatrices.length);
    balconyMatrices.forEach((matrix, index) => balconies.setMatrixAt(index, matrix));
    balconies.instanceMatrix.needsUpdate = true;
    balconies.name = 'REAL_KATHMANDU_PROJECTING_BALCONIES';
    buildings.add(balconies);
    const rails = new THREE.InstancedMesh(balconyRailGeometry, balconyRailMaterial, balconyRailMatrices.length);
    balconyRailMatrices.forEach((matrix, index) => rails.setMatrixAt(index, matrix));
    rails.instanceMatrix.needsUpdate = true;
    rails.name = 'REAL_KATHMANDU_BALCONY_RAILINGS';
    buildings.add(rails);
  }
  if (roofGeometries.length) {
    const mergedRoofs = mergeGeometries(roofGeometries, false);
    roofGeometries.forEach(geometry => geometry.dispose());
    if (mergedRoofs) {
      mergedRoofs.computeBoundingSphere();
      const roofs = new THREE.Mesh(mergedRoofs, roofMaterial);
      roofs.name = 'REAL_KATHMANDU_CONCRETE_ROOFTOPS';
      roofs.receiveShadow = true;
      buildings.add(roofs);
    }
  }
  if (solarPanelMatrices.length) {
    const panelGeometry = new THREE.BoxGeometry(1, 1, 1);
    const panelMaterial = new THREE.MeshStandardMaterial({ color: 0x243f50, roughness: 0.32, metalness: 0.55, emissive: 0x07131b, emissiveIntensity: 0.12 });
    const panels = new THREE.InstancedMesh(panelGeometry, panelMaterial, solarPanelMatrices.length);
    solarPanelMatrices.forEach((matrix, index) => panels.setMatrixAt(index, matrix));
    panels.instanceMatrix.needsUpdate = true;
    panels.name = 'KATHMANDU_ROOFTOP_SOLAR_COLLECTORS';
    buildings.add(panels);
  }
  if (rooftopShedMatrices.length) {
    const shedGeometry = new THREE.BoxGeometry(1, 1, 1);
    const shedMaterial = new THREE.MeshStandardMaterial({ color: 0xb8b2a6, roughness: 0.96 });
    const sheds = new THREE.InstancedMesh(shedGeometry, shedMaterial, rooftopShedMatrices.length);
    rooftopShedMatrices.forEach((matrix, index) => sheds.setMatrixAt(index, matrix));
    sheds.instanceMatrix.needsUpdate = true;
    sheds.name = 'KATHMANDU_ROOFTOP_SERVICE_SHEDS';
    buildings.add(sheds);
  }
  if (roofParapetMatrices.length) {
    const parapetGeometry = new THREE.BoxGeometry(1, 1, 1);
    const parapetMaterial = new THREE.MeshStandardMaterial({ color: 0xaaa69d, roughness: 0.96, metalness: 0 });
    const parapets = new THREE.InstancedMesh(parapetGeometry, parapetMaterial, roofParapetMatrices.length);
    roofParapetMatrices.forEach((matrix, index) => parapets.setMatrixAt(index, matrix));
    parapets.instanceMatrix.needsUpdate = true;
    parapets.name = 'KATHMANDU_CONCRETE_ROOF_PARAPETS';
    buildings.add(parapets);
  }
  if (tankMatrices.length) {
    const tanks = new THREE.InstancedMesh(tankGeometry, tankMaterial, tankMatrices.length);
    tankMatrices.forEach((matrix, index) => tanks.setMatrixAt(index, matrix));
    tanks.instanceMatrix.needsUpdate = true;
    tanks.name = 'KATHMANDU_ROOFTOP_WATER_TANKS';
    buildings.add(tanks);
  }
  let buildingBatchIndex = 0;
  for (const [material, batch] of buildingBatches) {
    if (!batch.vertexCount) continue;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(batch.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(batch.normals, 3));
    geometry.setIndex(batch.indices);
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = 'BATCHED_REAL_KATHMANDU_BUILDINGS_' + buildingBatchIndex++;
    buildings.add(mesh);
  }
  // Mark mapped multi-way intersections with terrain-following paved junction
  // aprons. The OSM graph node is the actual junction location, not a grid guess.
  const junctionMaterial = new THREE.MeshBasicMaterial({ color: 0x62696b, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 });
  const junctions = new THREE.Group();
  junctions.name = 'REAL_OSM_ROAD_JUNCTIONS';
  const junctionGeometry = new THREE.CircleGeometry(4.2, 12);
  junctionGeometry.rotateX(-Math.PI / 2);
  for (const node of roadGraph.values()) {
    if ((node.edges?.length || 0) < 3) continue;
    const patch = new THREE.Mesh(junctionGeometry, junctionMaterial);
    patch.position.set(node.x, getKathmanduElevationAtWorld(node.x, node.z) + 0.13, node.z);
    junctions.add(patch);
  }
  if (junctions.children.length) roads.add(junctions);
  finishSegmentBatches(roads);
  finishSegmentBatches(waterways);
  if (!roadCount) throw new Error('OpenStreetMap returned no road geometry');
  scene.add(greenSpaces, waterways, roads, buildings);
  return { roads, buildings, greenSpaces, waterways, collisionBounds, roadPaths, roadGraph: [...roadGraph.values()], roadCount, buildingCount, greenCount, waterwayCount, loadedTiles: tileResults.length, failedTiles: tileErrors.length, spawn: spawn || { x: 0, z: 0 } };
}
