import * as THREE from 'three';

// Central Kathmandu OSM extract. Geographic coordinates are converted to local metres.
export const MAP_CENTER = { lat: 27.7048, lon: 85.3076 };
export function geoToWorld(lat, lon) {
  const x = (lon - MAP_CENTER.lon) * 111320 * Math.cos(MAP_CENTER.lat * Math.PI / 180);
  const z = (MAP_CENTER.lat - lat) * 110540;
  return { x, z };
}
const OVERPASS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter'
];
const BBOX = '27.675,85.285,27.735,85.370';
const query = `[out:json][timeout:50];(
  way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian)$"](${BBOX});
  way["building"](${BBOX});
  way["waterway"~"^(river|stream|canal|drain)$"](${BBOX});
  way["natural"~"^(water|wood)$"](${BBOX});
  way["leisure"~"^(park|garden|nature_reserve)$"](${BBOX});
  way["landuse"~"^(grass|forest|recreation_ground|meadow)$"](${BBOX});
);out body;>;out skel qt;`;

function roadWidth(highway) {
  return ({ motorway: 13, trunk: 11, primary: 10, secondary: 8, tertiary: 7, unclassified: 6, residential: 5.5, living_street: 4.5, service: 3.5, pedestrian: 3.2 })[highway] || 5;
}
function segment(group, a, b, width, material, y = 0.025) {
  const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
  if (length < 0.5) return;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.13, length + 0.35), material);
  mesh.position.set((a.x + b.x) / 2, y, (a.z + b.z) / 2);
  mesh.rotation.y = Math.atan2(dx, dz);
  group.add(mesh);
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
  let data, lastError;
  for (const endpoint of OVERPASS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(55000)
      });
      if (!response.ok) throw new Error('OpenStreetMap server returned ' + response.status);
      data = await response.json();
      break;
    } catch (error) { lastError = error; }
  }
  if (!data) throw lastError || new Error('Could not reach OpenStreetMap data servers');

  const nodes = new Map(), ways = [];
  for (const element of data.elements || []) {
    if (element.type === 'node') nodes.set(element.id, geoToWorld(element.lat, element.lon));
    if (element.type === 'way') ways.push(element);
  }
  const roads = new THREE.Group(); roads.name = 'REAL_OPENSTREETMAP_ROADS';
  const buildings = new THREE.Group(); buildings.name = 'REAL_OPENSTREETMAP_BUILDING_FOOTPRINTS';
  const greenSpaces = new THREE.Group(); greenSpaces.name = 'REAL_OPENSTREETMAP_GREEN_SPACES';
  const waterways = new THREE.Group(); waterways.name = 'REAL_OPENSTREETMAP_WATERWAYS';
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x343a3b, roughness: 0.98 });
  const footpath = new THREE.MeshStandardMaterial({ color: 0x77766e, roughness: 1 });
  const buildingMaterials = [
    new THREE.MeshStandardMaterial({ color: 0xb8a28d, roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: 0xc6b8a2, roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: 0x9d8878, roughness: 0.95 })
  ];
  const parkMaterial = new THREE.MeshStandardMaterial({ color: 0x557d55, roughness: 1, side: THREE.DoubleSide });
  const woodlandMaterial = new THREE.MeshStandardMaterial({ color: 0x365f43, roughness: 1, side: THREE.DoubleSide });
  const waterMaterial = new THREE.MeshStandardMaterial({ color: 0x397f9b, roughness: 0.35, metalness: 0.08, side: THREE.DoubleSide });
  const collisionBounds = [];
  let roadCount = 0, buildingCount = 0, greenCount = 0, waterwayCount = 0, spawn = null, nearest = Infinity;

  for (const way of ways) {
    const points = (way.nodes || []).map(id => nodes.get(id)).filter(Boolean);
    const tags = way.tags || {};
    if (tags.highway && points.length > 1) {
      const material = tags.highway === 'pedestrian' ? footpath : asphalt;
      for (let i = 1; i < points.length; i++) { segment(roads, points[i - 1], points[i], roadWidth(tags.highway), material); roadCount++; }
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
    if (tags.building && points.length >= 4 && buildingCount < 3000) {
      const ring = points.map(p => [p.x, -p.z]);
      if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) > 0.1) ring.push(ring[0]);
      const shape = new THREE.Shape();
      shape.moveTo(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], ring[i][1]);
      const levels = Math.max(1, Math.min(12, Number.parseInt(tags['building:levels'] || '2', 10) || 2));
      const height = Math.max(3.2, Math.min(42, Number.parseFloat(tags.height) || levels * 3.1));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, buildingMaterials[buildingCount % buildingMaterials.length]);
      mesh.position.y = 0.08; mesh.receiveShadow = true; buildings.add(mesh);
      const xs = points.map(p => p.x), zs = points.map(p => p.z);
      collisionBounds.push({
        x: (Math.min(...xs) + Math.max(...xs)) / 2,
        z: (Math.min(...zs) + Math.max(...zs)) / 2,
        w: Math.max(2, Math.max(...xs) - Math.min(...xs)),
        d: Math.max(2, Math.max(...zs) - Math.min(...zs))
      });
      buildingCount++;
    }
  }
  if (!roadCount) throw new Error('OpenStreetMap returned no road geometry');
  scene.add(greenSpaces, waterways, roads, buildings);
  return { roads, buildings, greenSpaces, waterways, collisionBounds, roadCount, buildingCount, greenCount, waterwayCount, spawn: spawn || { x: 0, z: 0 } };
}
