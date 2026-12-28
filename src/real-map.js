import * as THREE from 'three';

// Real-world OpenStreetMap extract for central Kathmandu. Coordinates are local metres.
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
const BBOX = '27.680,85.285,27.735,85.345';
const query = `[out:json][timeout:35];(way["highway"~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian)$"](${BBOX});way["building"](${BBOX}););out body;>;out skel qt;`;

function roadWidth(highway) {
  return ({ motorway: 13, trunk: 11, primary: 10, secondary: 8, tertiary: 7, unclassified: 6, residential: 5.5, living_street: 4.5, service: 3.5, pedestrian: 3.2 })[highway] || 5;
}
function makeRoadSegment(group, a, b, width, material) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const length = Math.hypot(dx, dz);
  if (length < 0.5) return;
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.13, length + 0.35), material);
  mesh.position.set((a.x + b.x) / 2, 0.025, (a.z + b.z) / 2);
  mesh.rotation.y = Math.atan2(dx, dz);
  mesh.receiveShadow = true;
  group.add(mesh);
}
export async function loadKathmanduOSM(scene) {
  let data, lastError;
  for (const endpoint of OVERPASS) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
        signal: AbortSignal.timeout(45000)
      });
      if (!response.ok) throw new Error('OpenStreetMap server returned ' + response.status);
      data = await response.json();
      break;
    } catch (error) { lastError = error; }
  }
  if (!data) throw lastError || new Error('Could not reach OpenStreetMap data servers');

  const nodes = new Map();
  const ways = [];
  for (const element of data.elements || []) {
    if (element.type === 'node') nodes.set(element.id, geoToWorld(element.lat, element.lon));
    if (element.type === 'way') ways.push(element);
  }
  const roads = new THREE.Group();
  roads.name = 'REAL_OPENSTREETMAP_ROADS';
  const buildings = new THREE.Group();
  buildings.name = 'REAL_OPENSTREETMAP_BUILDING_FOOTPRINTS';
  const asphalt = new THREE.MeshStandardMaterial({ color: 0x343a3b, roughness: 0.98 });
  const footpath = new THREE.MeshStandardMaterial({ color: 0x77766e, roughness: 1 });
  const buildingMaterials = [
    new THREE.MeshStandardMaterial({ color: 0xb8a28d, roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: 0xc6b8a2, roughness: 0.95 }),
    new THREE.MeshStandardMaterial({ color: 0x9d8878, roughness: 0.95 })
  ];
  const collisionBounds = [];
  let roadCount = 0, buildingCount = 0, spawn = null, nearest = Infinity;
  for (const way of ways) {
    const points = (way.nodes || []).map(id => nodes.get(id)).filter(Boolean);
    if (way.tags?.highway && points.length > 1) {
      const width = roadWidth(way.tags.highway);
      const material = way.tags.highway === 'pedestrian' ? footpath : asphalt;
      for (let i = 1; i < points.length; i++) {
        makeRoadSegment(roads, points[i - 1], points[i], width, material);
        roadCount++;
      }
      for (const p of points) {
        const distance = Math.hypot(p.x, p.z);
        if (distance < nearest) { nearest = distance; spawn = { x: p.x, z: p.z }; }
      }
    }
    if (way.tags?.building && points.length >= 4 && buildingCount < 1800) {
      const ring = points.map(p => [p.x, -p.z]);
      if (Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) > 0.1) ring.push(ring[0]);
      const shape = new THREE.Shape();
      shape.moveTo(ring[0][0], ring[0][1]);
      for (let i = 1; i < ring.length; i++) shape.lineTo(ring[i][0], ring[i][1]);
      const levels = Math.max(1, Math.min(12, Number.parseInt(way.tags['building:levels'] || '2', 10) || 2));
      const height = Math.max(3.2, Math.min(42, Number.parseFloat(way.tags.height) || levels * 3.1));
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false });
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, buildingMaterials[buildingCount % buildingMaterials.length]);
      mesh.position.y = 0.08;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      buildings.add(mesh);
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
  scene.add(roads, buildings);
  return { roads, buildings, collisionBounds, roadCount, buildingCount, spawn: spawn || { x: 0, z: 0 } };
}
