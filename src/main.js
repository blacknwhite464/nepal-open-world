import * as THREE from 'three';
import './style.css';
import { loadKathmanduOSM, loadKathmanduRasterMap, loadKathmanduTerrain, geoToWorld, getKathmanduElevationAtWorld, updateKathmanduRasterStreaming } from './real-map.js';

// NEPAL OPEN WORLD — original, procedural Kathmandu Valley prototype.
const canvas = document.querySelector('#game-canvas');
const scene = new THREE.Scene();
const proceduralDecorations = new THREE.Group();
proceduralDecorations.name = 'PROTOTYPE_DECORATIONS';
scene.add(proceduralDecorations);
scene.background = new THREE.Color(0x9db8c2);
scene.fog = new THREE.Fog(0x9db8c2, 1800, 14500);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 30000);
camera.position.set(0, 7, 48);
camera.lookAt(0, 1.2, 36);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
const renderPixelRatio = () => Math.min(devicePixelRatio || 1, 1.1);
renderer.setPixelRatio(renderPixelRatio());
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = false; // Keep the first playable build stable on a wide range of GPUs.
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;

scene.add(new THREE.HemisphereLight(0xe4f2ff, 0x74634b, 2.0));
const sun = new THREE.DirectionalLight(0xffedcf, 3.1);
sun.position.set(-75, 115, 55); sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -130; sun.shadow.camera.right = 130;
sun.shadow.camera.top = 130; sun.shadow.camera.bottom = -130;
scene.add(sun);

const mat = (color, roughness = 0.88) => new THREE.MeshStandardMaterial({ color, roughness });
const materials = {
  ground: mat(0x879078), road: mat(0x343b3d), line: mat(0xe8d9ad),
  brick: mat(0x9a6048), plaster: mat(0xc8b79b), white: mat(0xd8d0bd),
  dark: mat(0x303638), roof: mat(0x60463b), green: mat(0x42664a),
  tree: mat(0x47704c), gold: mat(0xc59a52), blue: mat(0x496c7d)
};
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 22000), materials.ground);

// One map-status controller prevents terrain, satellite and OSM requests from
// overwriting each other's status as their asynchronous requests finish.
let satelliteMapLoaded = false;
let satelliteMapGroup = null;
let rasterStreamTick = 0;
let realMapLoaded = false;
function updateMapStatus() {
  const status = document.querySelector('.top-status');
  if (!status) return;
  let label = 'KATHMANDU MAP FALLBACK';
  if (satelliteMapLoaded && realMapLoaded) label = 'FULL VALLEY · SATELLITE + REAL OSM';
  else if (realMapLoaded) label = 'REAL OSM MAP';
  else if (satelliteMapLoaded) label = 'SATELLITE MAP';
  else if (document.documentElement.dataset.mapConnecting === 'true') label = 'MAP CONNECTING / KATHMANDU';
  status.innerHTML = '<span class="live-dot"></span> ' + label;
}
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.08; ground.receiveShadow = true; scene.add(ground);

// Replace the flat world floor with real elevation from the open Terrarium DEM.
const terrainReady = loadKathmanduTerrain(scene).then(result => {
  // The DEM is now the ground surface. Keep the flat safety plane hidden so it
  // cannot cover low terrain or flatten the real valley relief.
  ground.visible = false;
  updateMapStatus();
  notify('Real Nepal elevation terrain loaded · ' + result.tileCount + ' terrain tiles');
}).catch(error => {
  console.warn('Real elevation terrain could not load:', error);
  // Flat ground is only an emergency fallback when elevation data is unavailable.
  ground.visible = true;
  updateMapStatus();
  notify('Elevation data unavailable. Kathmandu map fallback is active.');
});

function box(parent, w, h, d, material, x, y, z, cast = true) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.position.set(x, y, z); mesh.castShadow = cast; mesh.receiveShadow = true; parent.add(mesh); return mesh;
}
const generatedRoadMeshes = [];
function road(x, z, w, d, horizontal = true) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), materials.road);
  mesh.rotation.x = -Math.PI / 2; mesh.position.set(x, 0.005, z); mesh.receiveShadow = true; scene.add(mesh); generatedRoadMeshes.push(mesh);
  const len = horizontal ? w : d;
  for (let p = -len / 2 + 4; p < len / 2; p += 11) {
    const dash = new THREE.Mesh(new THREE.PlaneGeometry(horizontal ? 3.8 : 0.13, horizontal ? 0.13 : 3.8), materials.line);
    dash.rotation.x = -Math.PI / 2; dash.position.set(x + (horizontal ? p : 0), 0.018, z + (horizontal ? 0 : p)); scene.add(dash); generatedRoadMeshes.push(dash);
  }
}
road(0, 0, 500, 13, true); road(0, 0, 13, 500, false);
road(0, -72, 300, 9, true); road(72, 0, 9, 300, false);
road(-78, 0, 9, 260, false); road(0, 82, 280, 9, true);

const buildings = [];
const generatedBuildingGroups = [];
function house(x, z, w, d, floors = 2, style = 0) {
  const group = new THREE.Group(); group.position.set(x, 0, z); scene.add(group); generatedBuildingGroups.push(group);
  const wall = [materials.brick, materials.plaster, materials.white, mat(0xb88b68), mat(0xb6a28b)][style % 5];
  const h = floors * 3.25;
  box(group, w, h, d, wall, 0, h / 2, 0);
  // Dark timber bands and window recesses give the street a distinct Newari-inspired rhythm.
  for (let f = 0; f < floors; f++) {
    const y = 1.25 + f * 3.25;
    for (let side = -1; side <= 1; side++) {
      const wx = side * w * 0.29;
      box(group, w * 0.16, 1.05, 0.12, materials.dark, wx, y, d / 2 + 0.065);
      box(group, w * 0.16, 0.11, 0.14, materials.gold, wx, y + 0.58, d / 2 + 0.13, false);
    }
    box(group, w + 0.28, 0.16, d + 0.28, materials.dark, 0, y + 1.1, 0);
  }
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.72, 1.4, 4), materials.roof);
  roof.position.y = h + 0.72; roof.rotation.y = Math.PI / 4; roof.castShadow = true; group.add(roof);
  buildings.push({ x, z, w, d }); return group;
}
for (let x = -115; x <= 115; x += 19) {
  for (let z = -112; z <= 112; z += 19) {
    if (Math.abs(x) < 13 || Math.abs(z) < 13 || (Math.abs(z + 72) < 9) || (Math.abs(x - 72) < 9) || (Math.abs(x + 78) < 9) || (Math.abs(z - 82) < 9)) continue;
    house(x + (Math.random() - .5) * 3, z + (Math.random() - .5) * 3, 10 + Math.random() * 4, 10 + Math.random() * 4, 1 + Math.floor(Math.random() * 3), Math.floor(Math.random() * 5));
  }
}

// Spatially index footprints so collision checks inspect nearby buildings only.
const collisionCellSize = 120;
const collisionGrid = new Map();
function rebuildCollisionGrid() {
  collisionGrid.clear();
  for (const building of buildings) {
    const minX = Math.floor((building.x - building.w / 2) / collisionCellSize);
    const maxX = Math.floor((building.x + building.w / 2) / collisionCellSize);
    const minZ = Math.floor((building.z - building.d / 2) / collisionCellSize);
    const maxZ = Math.floor((building.z + building.d / 2) / collisionCellSize);
    for (let gx = minX; gx <= maxX; gx++) for (let gz = minZ; gz <= maxZ; gz++) {
      const key = gx + ',' + gz;
      if (!collisionGrid.has(key)) collisionGrid.set(key, []);
      collisionGrid.get(key).push(building);
    }
  }
}
function resolveBuildingCollision(actor, radius) {
  const gx = Math.floor(actor.position.x / collisionCellSize);
  const gz = Math.floor(actor.position.z / collisionCellSize);
  const nearby = new Set();
  for (let x = gx - 1; x <= gx + 1; x++) for (let z = gz - 1; z <= gz + 1; z++) {
    for (const building of collisionGrid.get(x + ',' + z) || []) nearby.add(building);
  }
  for (const building of nearby) {
    const halfW = building.w / 2 + radius, halfD = building.d / 2 + radius;
    const dx = actor.position.x - building.x, dz = actor.position.z - building.z;
    const overlapX = halfW - Math.abs(dx), overlapZ = halfD - Math.abs(dz);
    if (overlapX <= 0 || overlapZ <= 0) continue;
    if (overlapX < overlapZ) actor.position.x = building.x + Math.sign(dx || 1) * halfW;
    else actor.position.z = building.z + Math.sign(dz || 1) * halfD;
  }
}
rebuildCollisionGrid();
function tree(x, z, scale = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(scale); proceduralDecorations.add(g);
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.22, .32, 2.2, 7), mat(0x66503b)); trunk.position.y = 1.1; trunk.castShadow = true; g.add(trunk);
  for (let i = 0; i < 3; i++) {
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.45 - i * .22, 1), materials.tree);
    crown.position.set((Math.random() - .5) * .5, 2.1 + i * .75, 0); crown.castShadow = true; g.add(crown);
  }
}
for (let i = 0; i < 85; i++) {
  const x = (Math.random() - .5) * 270, z = (Math.random() - .5) * 270;
  if (Math.abs(x) < 14 || Math.abs(z) < 14) continue; tree(x, z, .65 + Math.random() * .65);
}

// A central brick-paved chowk and a pagoda-inspired landmark.
const square = new THREE.Mesh(new THREE.PlaneGeometry(48, 38), mat(0xa58d70));
square.rotation.x = -Math.PI / 2; square.position.set(0, .025, -34); proceduralDecorations.add(square);
function pagoda(x, z, scale = 1) {
  const g = new THREE.Group(); g.name = 'PROCEDURAL_PAGODA'; g.position.set(x, 0, z); g.scale.setScalar(scale); scene.add(g);
  box(g, 8, 1.1, 8, materials.brick, 0, .55, 0);
  for (let i = 0; i < 3; i++) {
    const y = 1.2 + i * 3.0, width = 7.1 - i * 1.55;
    box(g, width * .7, 2.6, width * .7, materials.brick, 0, y + 1.3, 0);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(width * .76, 1.7, 4), materials.roof);
    roof.rotation.y = Math.PI / 4; roof.position.y = y + 3; roof.castShadow = true; g.add(roof);
    const finial = new THREE.Mesh(new THREE.ConeGeometry(.22, 1.5, 8), materials.gold); finial.position.y = y + 4.55; g.add(finial);
  }
}
pagoda(0, -34, 1.2);
function sign(text, x, z) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const ctx = c.getContext('2d'); ctx.fillStyle = '#202b2b'; ctx.fillRect(0, 0, 512, 128);
  ctx.fillStyle = '#f1d7a3'; ctx.font = 'bold 42px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(text, 256, 80);
  const texture = new THREE.CanvasTexture(c); const m = new THREE.Mesh(new THREE.PlaneGeometry(13, 3.25), new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }));
  m.position.set(x, 6, z); m.rotation.y = Math.PI; proceduralDecorations.add(m);
}
sign('KATHMANDU  ·  काठमाडौँ', 0, -55);

// Distant green hills and Himalayan silhouettes frame the valley.
for (let i = 0; i < 18; i++) {
  const a = i / 18 * Math.PI * 2, r = 215 + Math.random() * 20;
  const hill = new THREE.Mesh(new THREE.ConeGeometry(28 + Math.random() * 20, 38 + Math.random() * 26, 7), mat(i % 2 ? 0x657c70 : 0x778b7b));
  hill.position.set(Math.cos(a) * r, 12, Math.sin(a) * r); hill.scale.z = 1.6; hill.castShadow = true; proceduralDecorations.add(hill);
}
for (let i = 0; i < 9; i++) {
  const peak = new THREE.Mesh(new THREE.ConeGeometry(22 + Math.random() * 12, 55 + Math.random() * 25, 6), mat(0xc8d2d0));
  peak.position.set(-185 + i * 46, 25, -270 - Math.random() * 25); peak.castShadow = true; proceduralDecorations.add(peak);
}

// Do not show the old procedural grid, random box houses or decorative fake skyline
// while real Kathmandu data is loading. If public map services are unavailable,
// keep the clean terrain/satellite fallback rather than presenting a fake city.
generatedRoadMeshes.forEach(mesh => { mesh.visible = false; });
generatedBuildingGroups.forEach(group => { group.visible = false; });
proceduralDecorations.visible = false;
const proceduralPagoda = scene.getObjectByName('PROCEDURAL_PAGODA');
if (proceduralPagoda) proceduralPagoda.visible = false;

// Detailed original street motorcycle with frame, engine, suspension and cockpit.
const bike = new THREE.Group(); scene.add(bike);
const bikeFrame = new THREE.Group(); bike.add(bikeFrame);
const metal = new THREE.MeshStandardMaterial({ color: 0x202b30, metalness: .78, roughness: .27 });
const chrome = new THREE.MeshStandardMaterial({ color: 0xaeb9bb, metalness: .9, roughness: .2 });
const red = new THREE.MeshStandardMaterial({ color: 0xb82e25, metalness: .34, roughness: .3 });
const blackPaint = new THREE.MeshStandardMaterial({ color: 0x151b1d, metalness: .35, roughness: .32 });
const rubber = new THREE.MeshStandardMaterial({ color: 0x101314, roughness: .96 });
const lamp = new THREE.MeshStandardMaterial({ color: 0xffe6a8, emissive: 0xffc85c, emissiveIntensity: 1.5 });
function cylinder(parent, radius, length, material, x, y, z, axis = 'x') {
 const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, length, 20), material);
 if (axis === 'x') m.rotation.z = Math.PI / 2;
 if (axis === 'z') m.rotation.x = Math.PI / 2;
 m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
}
function bikeBox(parent,w,h,d,material,x,y,z) { const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material); m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true; parent.add(m); return m; }
const wheels=[];
function makeWheel(z) {
 const wheel=new THREE.Group(); wheel.position.set(0,.53,z); bikeFrame.add(wheel); wheels.push(wheel);
 const tire=new THREE.Mesh(new THREE.TorusGeometry(.43,.105,12,32),rubber); tire.rotation.y=Math.PI/2; tire.castShadow=true; wheel.add(tire);
 cylinder(wheel,.31,.23,metal,0,0,0); cylinder(wheel,.255,.245,chrome,0,0,0); cylinder(wheel,.075,.27,metal,0,0,0);
 const disc=new THREE.Mesh(new THREE.TorusGeometry(.205,.018,8,32),chrome); disc.rotation.y=Math.PI/2; disc.position.x=.13; wheel.add(disc);
 for(let i=0;i<12;i++){ const spoke=new THREE.Mesh(new THREE.BoxGeometry(.018,.018,.43),chrome); spoke.rotation.x=i*Math.PI/6; wheel.add(spoke); }
 return wheel;
}
makeWheel(1.12); makeWheel(-1.12);
bikeBox(bikeFrame,.18,.2,1.75,metal,0,.88,.05); bikeBox(bikeFrame,.13,.13,1.2,chrome,0,.68,.42);
const tank=new THREE.Mesh(new THREE.SphereGeometry(1,24,16),red); tank.scale.set(.43,.39,.68); tank.position.set(0,1.27,-.22); tank.castShadow=true; bikeFrame.add(tank);
const tankStripe=bikeBox(bikeFrame,.018,.025,.82,lamp,0,1.47,-.22);
const seat=new THREE.Mesh(new THREE.CapsuleGeometry(.24,.63,4,12),blackPaint); seat.rotation.x=Math.PI/2; seat.scale.set(1,.72,1); seat.position.set(0,1.43,.56); bikeFrame.add(seat);
bikeBox(bikeFrame,.42,.28,.36,red,0,1.13,.98);
const engine=new THREE.Mesh(new THREE.BoxGeometry(.62,.62,.7),metal); engine.position.set(0,.91,.12); engine.castShadow=true; bikeFrame.add(engine);
for(let i=0;i<7;i++) bikeBox(bikeFrame,.68,.035,.58,chrome,0,1.08+i*.065,.12);
cylinder(bikeFrame,.2,.58,chrome,.34,.68,.2,'z'); cylinder(bikeFrame,.105,1.42,chrome,.37,.58,.68,'z');
const steering=new THREE.Group(); steering.position.set(0,1.48,-1.04); bikeFrame.add(steering);
for(const x of [-.23,.23]) cylinder(steering,.065,1.03,chrome,x,-.43,0);
bikeBox(steering,1.02,.065,.07,metal,0,.03,0);
for(const x of [-.51,.51]) {
 cylinder(steering,.055,.28,blackPaint,x,.03,0);
 const stem=cylinder(steering,.018,.43,chrome,x*.72,.29,.08,'z'); stem.rotation.x=.65;
 const mirror=new THREE.Mesh(new THREE.SphereGeometry(.105,12,8),blackPaint); mirror.scale.set(1,.7,.22); mirror.position.set(x*.72,.48,.22); steering.add(mirror);
 const indicator=new THREE.Mesh(new THREE.SphereGeometry(.09,12,8),lamp); indicator.position.set(x*.72,-.05,-.13); steering.add(indicator);
}
const headlightMat = new THREE.MeshStandardMaterial({ color: 0xffedbd, emissive: 0xffc85c, emissiveIntensity: 1.5 });
const headlight=new THREE.Mesh(new THREE.SphereGeometry(.22,18,12),headlightMat); headlight.scale.set(1,.8,.5); headlight.position.set(0,-.02,-.27); steering.add(headlight);
const headlightTarget = new THREE.Object3D(); headlightTarget.position.set(0,-.05,-32); bikeFrame.add(headlightTarget);
const headlightBeam = new THREE.SpotLight(0xffe6ae, 0, 105, Math.PI / 7, .48, 1.25);
headlightBeam.position.set(0,1.35,-1.35); headlightBeam.target = headlightTarget; headlightBeam.castShadow = false; bikeFrame.add(headlightBeam);
const headlightFill = new THREE.PointLight(0xffd99a, 0, 24, 2);
headlightFill.position.set(0,1.28,-1.45); bikeFrame.add(headlightFill);
let headlightOn = false;
function toggleHeadlight() {
  headlightOn = !headlightOn;
  headlightBeam.intensity = headlightOn ? 145 : 0;
  headlightFill.intensity = headlightOn ? 3.2 : 0;
  headlightMat.emissiveIntensity = headlightOn ? 3.2 : .25;
  notify(headlightOn ? 'Headlight ON.' : 'Headlight OFF.');
}
let hornContext = null, hornOscillators = [];
function startHorn() {
  if (hornOscillators.length) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return;
    hornContext ||= new AudioContextClass();
    if (hornContext.state === 'suspended') hornContext.resume();
    hornOscillators = [440, 554].map((frequency, index) => {
      const oscillator = hornContext.createOscillator();
      const gain = hornContext.createGain();
      oscillator.type = 'sawtooth'; oscillator.frequency.value = frequency;
      gain.gain.value = .0001;
      oscillator.connect(gain); gain.connect(hornContext.destination);
      gain.gain.setTargetAtTime(.055, hornContext.currentTime + index * .015, .025);
      oscillator.start();
      return { oscillator, gain };
    });
  } catch (error) { console.warn('Horn audio unavailable:', error); }
}
function stopHorn() {
  if (!hornContext || !hornOscillators.length) return;
  const now = hornContext.currentTime;
  for (const item of hornOscillators) {
    item.gain.gain.setTargetAtTime(.0001, now, .035);
    item.oscillator.stop(now + .16);
  }
  hornOscillators = [];
}
const fender=new THREE.Mesh(new THREE.TorusGeometry(.48,.075,8,24,Math.PI),red); fender.rotation.y=Math.PI/2; fender.position.set(0,.58,-1.1); bikeFrame.add(fender);
const tailLamp=new THREE.Mesh(new THREE.BoxGeometry(.2,.12,.12),lamp); tailLamp.position.set(0,1.48,1.23); bikeFrame.add(tailLamp);
// Four amber motorcycle indicators, animated as left/right pairs.
const indicatorMaterial = new THREE.MeshStandardMaterial({color:0xff9b24,emissive:0xff6a00,emissiveIntensity:.12});
const bikeIndicators = [];
for (const z of [-1.18, 1.28]) for (const side of [-1, 1]) {
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(.105,12,8),indicatorMaterial);
  bulb.position.set(side*.53, z < 0 ? 1.05 : 1.36, z);
  bikeFrame.add(bulb); bikeIndicators.push({bulb,side});
}
let turnSignal = 'off', indicatorBlink = 0;
function setTurnSignal(direction) {
  turnSignal = turnSignal === direction ? 'off' : direction;
  notify(turnSignal === 'off' ? 'Indicators OFF.' : (turnSignal === 'left' ? 'LEFT' : 'RIGHT') + ' indicator ON.');
}
function updateIndicators(dt) {
  indicatorBlink = (indicatorBlink + dt) % 1.05;
  const lit = indicatorBlink < .52;
  for (const item of bikeIndicators) {
    const active = turnSignal !== 'off' && (turnSignal === 'left' ? item.side < 0 : item.side > 0);
    item.bulb.material.emissiveIntensity = active && lit ? 4.2 : .12;
  }
}

// Helmeted rider silhouette so the motorcycle is occupied while driving.
const rider = new THREE.Group();
rider.name = 'PLAYER_RIDER';
bikeFrame.add(rider);
const jacket = new THREE.MeshStandardMaterial({ color: 0x263f4a, roughness: .78 });
const trousers = new THREE.MeshStandardMaterial({ color: 0x20272c, roughness: .9 });
const helmetMat = new THREE.MeshStandardMaterial({ color: 0xc9a45f, metalness: .12, roughness: .42 });
const skin = mat(0xb9825f); // Declare before the rider head is constructed.
const visorMat = new THREE.MeshStandardMaterial({ color: 0x17252b, metalness: .55, roughness: .2 });
const riderBody = new THREE.Mesh(new THREE.CapsuleGeometry(.31,.58,5,10),jacket);
riderBody.position.set(0,2.02,.32); riderBody.rotation.x=-.2; riderBody.castShadow=true; rider.add(riderBody);
const riderHead = new THREE.Mesh(new THREE.SphereGeometry(.255,18,14),skin);
riderHead.position.set(0,2.62,-.02); riderHead.castShadow=true; rider.add(riderHead);
const helmet = new THREE.Mesh(new THREE.SphereGeometry(.29,18,14),helmetMat);
helmet.scale.set(1,1.05,1.05); helmet.position.set(0,2.76,-.04); helmet.castShadow=true; rider.add(helmet);
const visor = new THREE.Mesh(new THREE.SphereGeometry(.235,16,10),visorMat);
visor.scale.set(1,.54,.42); visor.position.set(0,2.68,-.255); rider.add(visor);
for (const side of [-1,1]) {
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(.105,.57,4,8),jacket);
  arm.position.set(side*.34,1.98,-.48); arm.rotation.x=-.72; arm.rotation.z=side*.12; arm.castShadow=true; rider.add(arm);
  const glove = new THREE.Mesh(new THREE.SphereGeometry(.12,12,8),blackPaint);
  glove.position.set(side*.47,1.68,-.91); rider.add(glove);
  const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.14,.55,4,8),trousers);
  leg.position.set(side*.25,1.02,.62); leg.rotation.x=.45; leg.castShadow=true; rider.add(leg);
  const boot = new THREE.Mesh(new THREE.BoxGeometry(.2,.18,.38),blackPaint);
  boot.position.set(side*.26,.72,.85); rider.add(boot);
}
bike.position.set(0, 0, 36);

// Show real satellite imagery immediately; mapped road/building geometry follows when available.
terrainReady.catch(() => null).then(() => loadKathmanduRasterMap(scene)).then(result => {
  if (result.loadedTiles > 0) {
    satelliteMapGroup = result.group;
    generatedRoadMeshes.forEach(mesh => { mesh.visible = false; });
    generatedBuildingGroups.forEach(group => { group.visible = false; });
    proceduralDecorations.visible = false;
    satelliteMapLoaded = true;
    updateMapStatus();
    notify('Satellite imagery displayed. Loading mapped Kathmandu roads and buildings...');
  } else {
    // A failed raster request must never hide the playable Kathmandu fallback.
    updateMapStatus();
    notify('Map tiles unavailable. Local Kathmandu world remains playable.');
  }
}).catch(error => {
  console.error('Raster map loading failed:', error);
  updateMapStatus();
});

// Replace the placeholder street grid with real OpenStreetMap roads and building footprints.
let realTrafficRoutes = [];
let realRoadGraph = [];
let activeNavigation = null;
let navigationLine = null;
let navigationHud = null;
// Never trap the player on a loading screen if public map servers are slow.
// The procedural prototype remains playable while the real map request continues.
const mapLoadingFailsafe = setTimeout(() => {
  const overlay = document.querySelector('#loading');
  if (!realMapLoaded && overlay) {
    document.querySelector('#loading .loading-sub').textContent = 'Map servers are slow. You can start exploring while we retry in the background.';
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 700);
    document.documentElement.dataset.mapConnecting = 'true';
    updateMapStatus();
  }
}, 32000);
terrainReady.catch(() => null).then(() => loadKathmanduOSM(scene)).then(map => {
  generatedRoadMeshes.forEach(mesh => { mesh.visible = false; });
  generatedBuildingGroups.forEach(group => { group.visible = false; });
  proceduralDecorations.visible = false;
  scene.traverse(object => { if (['PROCEDURAL_LANDMARK_MARKER', 'PROCEDURAL_PAGODA', 'PROCEDURAL_TRAFFIC'].includes(object.name)) object.visible = false; });
  // Keep the satellite imagery visible beneath mapped roads and 3D building footprints.
  const rasterBasemap = scene.getObjectByName('REAL_ESRI_SATELLITE_IMAGERY');
  if (rasterBasemap) rasterBasemap.visible = true;
  buildings.length = 0;
  buildings.push(...map.collisionBounds);
  rebuildCollisionGrid();
  realRoadGraph = map.roadGraph || [];
  realTrafficRoutes = (map.roadPaths || []).filter(points => points.length > 4).map(points => {
    const cumulative = [0];
    for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z));
    return { points, cumulative, length: cumulative[cumulative.length - 1] };
  }).filter(route => route.length > 90);
  spawnAmbientLife();
  spawnTrafficSignals();
  bike.position.set(map.spawn.x, getKathmanduElevationAtWorld(map.spawn.x, map.spawn.z), map.spawn.z);
  person.position.copy(bike.position);
  restorePlayerState();
  realMapLoaded = true;
  clearTimeout(mapLoadingFailsafe);
  document.querySelector('#loading')?.classList.add('done');
  setTimeout(() => document.querySelector('#loading')?.remove(), 500);
  updateMapStatus();
  notify('Kathmandu Valley map loaded · ' + map.loadedTiles + '/9 sectors · ' + map.roadCount.toLocaleString() + ' road segments · ' + map.buildingCount.toLocaleString() + ' buildings' + (map.failedTiles ? ' · ' + map.failedTiles + ' sectors unavailable' : '') + '.');
}).catch(error => {
  console.error('OpenStreetMap load failed:', error);
  // Preserve the raster map or local prototype instead of presenting an empty world.
  updateMapStatus();
  const overlay = document.querySelector('#loading');
  if (overlay) {
    overlay.classList.add('done');
    setTimeout(() => overlay.remove(), 700);
  }
  notify('Live road server unavailable. Kathmandu fallback map is active.');
});

// Pedestrian avatar.
const person = new THREE.Group(); scene.add(person);
const shirt = mat(0x315b63), pants = mat(0x30343d);
const torso = new THREE.Mesh(new THREE.CapsuleGeometry(.32, .65, 4, 8), shirt); torso.position.y = 1.2; torso.castShadow = true; person.add(torso);
const head = new THREE.Mesh(new THREE.SphereGeometry(.24, 16, 12), skin); head.position.y = 1.92; person.add(head);
const legL = box(person, .2, .7, .22, pants, -.16, .45, 0), legR = box(person, .2, .7, .22, pants, .16, .45, 0);
person.visible = false;

const keys = new Set(); let riding = true, speed = 0, heading = Math.PI, walkHeading = Math.PI;
let cameraYaw = 0, cameraPitch = .22, cameraMode = 'chase', clockSeconds = 8.5 * 3600, toastTimer = 0;
const toast = document.querySelector('#toast');
function notify(message) { toast.textContent = message; toast.classList.add('show'); toastTimer = 2.7; }
function toggleMode() {
  riding = !riding; bike.visible = riding; person.visible = !riding;
  if (!riding) { person.position.copy(bike.position); person.position.y = 0; person.rotation.y = heading; speed = 0; }
  document.querySelector('#mode').textContent = riding ? 'MOTORCYCLE' : 'ON FOOT';
  document.querySelector('#hint').textContent = riding ? 'WASD / ARROWS TO DRIVE' : 'WASD / ARROWS TO WALK';
  document.querySelector('#vehicle-label').textContent = riding ? 'CITY MOTORCYCLE' : 'KATHMANDU EXPLORER';
  notify(riding ? 'Back on the motorcycle.' : 'You are now exploring on foot.');
}
function toggleCamera() { cameraMode = cameraMode === 'chase' ? 'rider' : 'chase'; notify(cameraMode === 'rider' ? 'Rider-eye camera.' : 'Chase camera.'); }
function setKey(k, down) { if (down) keys.add(k); else keys.delete(k); }
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); setKey(k, true);
  if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(k)) e.preventDefault();
  if (k === 'e' && !e.repeat) toggleMode();
  if (k === 'm' && !e.repeat) document.querySelector('#map-panel').classList.toggle('open');
  if (k === 'f' && !e.repeat) tryDiscover();
  if (k === 'c' && !e.repeat) toggleCamera();
  if (k === 'l' && !e.repeat) toggleHeadlight();
  if (k === 'h' && !e.repeat) startHorn();
  if (k === 'q' && !e.repeat) setTurnSignal('left');
  if (k === 'r' && !e.repeat) setTurnSignal('right');
  if (k === 'escape') document.querySelector('#map-panel').classList.remove('open');
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); setKey(k, false); if (k === 'h') stopHorn(); });
addEventListener('blur', () => { setKey('h', false); stopHorn(); });
document.querySelector('#close-map').addEventListener('click', () => document.querySelector('#map-panel').classList.remove('open'));
for (const btn of document.querySelectorAll('[data-key]')) {
  const k = btn.dataset.key;
  btn.addEventListener('pointerdown', e => { e.preventDefault(); btn.setPointerCapture(e.pointerId); setKey(k, true); });
  for (const ev of ['pointerup','pointercancel','lostpointercapture']) btn.addEventListener(ev, () => setKey(k, false));
}
document.querySelector('#mobile-brake').addEventListener('pointerdown', () => setKey(' ', true));
document.querySelector('#mobile-brake').addEventListener('pointerup', () => setKey(' ', false));
document.querySelector('#mobile-toggle').addEventListener('click', toggleMode);
document.querySelector('#mobile-camera')?.addEventListener('click', toggleCamera);
document.querySelector('#mobile-light')?.addEventListener('click', toggleHeadlight);
document.querySelector('#mobile-left-indicator')?.addEventListener('click', () => setTurnSignal('left'));
document.querySelector('#mobile-right-indicator')?.addEventListener('click', () => setTurnSignal('right'));
const mobileHorn = document.querySelector('#mobile-horn');
mobileHorn?.addEventListener('pointerdown', e => { e.preventDefault(); startHorn(); });
for (const eventName of ['pointerup','pointercancel','lostpointercapture']) mobileHorn?.addEventListener(eventName, stopHorn);


// Landmark discovery and ambient traffic systems.
const landmarks = [
  { name: 'KATHMANDU DURBAR SQUARE', lat: 27.7048, lon: 85.3076, radius: 38, kind: 'pagoda' },
  { name: 'SWAYAMBHUNATH (MONKEY TEMPLE)', lat: 27.7149, lon: 85.2906, radius: 55, kind: 'stupa' },
  { name: 'BOUDHANATH STUPA', lat: 27.7215, lon: 85.3620, radius: 55, kind: 'stupa' },
  { name: 'PASHUPATINATH TEMPLE', lat: 27.7105, lon: 85.3488, radius: 55, kind: 'pagoda' },
  { name: 'PATAN DURBAR SQUARE', lat: 27.6822, lon: 85.3250, radius: 55, kind: 'pagoda' },
  { name: 'BHAKTAPUR DURBAR SQUARE', lat: 27.6729, lon: 85.4280, radius: 55, kind: 'pagoda' },
  { name: 'CHANGU NARAYAN TEMPLE', lat: 27.7167, lon: 85.4270, radius: 55, kind: 'pagoda' },
  { name: 'KIRTIPUR', lat: 27.6780, lon: 85.2770, radius: 45, kind: 'pagoda' },
  { name: 'THAMEL', lat: 27.7150, lon: 85.3120, radius: 40, kind: 'pagoda' },
  { name: 'GARDEN OF DREAMS', lat: 27.7125, lon: 85.3150, radius: 35, kind: 'pagoda' },
  { name: 'RANI POKHARI', lat: 27.7078, lon: 85.3152, radius: 35, kind: 'pagoda' },
  { name: 'DHARAHARA', lat: 27.7041, lon: 85.3127, radius: 35, kind: 'pagoda' },
  { name: 'NARAYANHITI PALACE MUSEUM', lat: 27.7140, lon: 85.3170, radius: 40, kind: 'pagoda' },
  { name: 'BASANTAPUR HANUMAN DHOKA', lat: 27.7049, lon: 85.3074, radius: 35, kind: 'pagoda' },
  { name: 'KUMARI GHAR', lat: 27.7046, lon: 85.3080, radius: 30, kind: 'pagoda' },
  { name: 'AKASH BHAIRAV TEMPLE', lat: 27.7042, lon: 85.3100, radius: 30, kind: 'pagoda' },
  { name: 'SETOPUL / BAGMATI CORRIDOR', lat: 27.7000, lon: 85.3340, radius: 40, kind: 'pagoda' },
  { name: 'BUDHANILKANTHA TEMPLE', lat: 27.7700, lon: 85.3620, radius: 55, kind: 'pagoda' },
  { name: 'KOPAN MONASTERY', lat: 27.7420, lon: 85.3650, radius: 50, kind: 'pagoda' },
  { name: 'GOKARNA MAHADEV TEMPLE', lat: 27.7350, lon: 85.3820, radius: 45, kind: 'pagoda' },
  { name: 'KAPAN GUMBA', lat: 27.7380, lon: 85.3950, radius: 50, kind: 'pagoda' },
  { name: 'SATDOBATO CHOWK', lat: 27.6420, lon: 85.3820, radius: 55, kind: 'pagoda' },
  { name: 'CHAPAGAUN', lat: 27.6360, lon: 85.3970, radius: 60, kind: 'pagoda' },
  { name: 'CHOBHAR GORGE', lat: 27.6620, lon: 85.2820, radius: 45, kind: 'pagoda' },
  { name: 'TAUDAHA LAKE', lat: 27.6450, lon: 85.2850, radius: 45, kind: 'stupa' },
  { name: 'BALKHU CHOWK', lat: 27.6360, lon: 85.2650, radius: 55, kind: 'pagoda' },
  { name: 'WHITE GUMBA (DRUK AMITABHA)', lat: 27.7240, lon: 85.2550, radius: 55, kind: 'stupa' },
  { name: 'NAGARJUN / JAMACHO', lat: 27.7380, lon: 85.2800, radius: 55, kind: 'stupa' },
  { name: 'BHAISEPATI', lat: 27.6600, lon: 85.3100, radius: 40, kind: 'pagoda' },
  { name: 'PULCHOWK', lat: 27.6770, lon: 85.3170, radius: 40, kind: 'pagoda' },
  { name: 'JAWALAKHEL ZOO', lat: 27.6720, lon: 85.3130, radius: 45, kind: 'pagoda' },
  { name: 'KUPONDOLE', lat: 27.6880, lon: 85.3150, radius: 40, kind: 'pagoda' },
  { name: 'BALKUMARI', lat: 27.6660, lon: 85.3400, radius: 40, kind: 'pagoda' },
  { name: 'IMADOL', lat: 27.6600, lon: 85.3500, radius: 40, kind: 'pagoda' },
  { name: 'SATDOBATO', lat: 27.6580, lon: 85.3240, radius: 40, kind: 'pagoda' },
  { name: 'BALAJU BYPASS', lat: 27.6750, lon: 85.3900, radius: 55, kind: 'pagoda' },
  { name: 'KAMALBINAYAK', lat: 27.6750, lon: 85.4350, radius: 45, kind: 'pagoda' },
  { name: 'SIDDHA POKHARI', lat: 27.6730, lon: 85.4260, radius: 35, kind: 'pagoda' },
  { name: 'MAHARAJGUNJ', lat: 27.7480, lon: 85.3950, radius: 65, kind: 'stupa' }
].map(place => ({ ...place, ...geoToWorld(place.lat, place.lon) }));
const placesList = document.querySelector('#map-places');
if (placesList) {
  placesList.innerHTML = landmarks.map((place, index) =>
    '<div class="map-place-row"><button class="map-place" type="button" data-navigate="' + index + '">' +
    '<span>● ' + place.name + '</span><small>' + place.lat.toFixed(4) + '° N · ' + place.lon.toFixed(4) + '° E</small></button>' +
    '<button class="map-teleport" type="button" data-teleport="' + index + '" title="Jump to destination">JUMP</button></div>'
  ).join('');
  placesList.addEventListener('click', event => {
    const jump = event.target.closest('[data-teleport]');
    if (jump) {
      const place = landmarks[Number(jump.dataset.teleport)];
      if (!place) return;
      const actor = riding ? bike : person;
      actor.position.set(place.x, getKathmanduElevationAtWorld(place.x, place.z), place.z);
      if (riding) { speed = 0; heading = 0; } else { walkHeading = 0; }
      bike.position.copy(actor.position); person.position.copy(actor.position);
      cancelNavigation(false);
      document.querySelector('#location').textContent = place.name;
      document.querySelector('#map-panel').classList.remove('open');
      notify('Jumped to ' + place.name + '.');
      return;
    }
    const item = event.target.closest('[data-navigate]');
    if (!item) return;
    const place = landmarks[Number(item.dataset.navigate)];
    if (!place) return;
    startNavigation(place);
  });
}
// Turn-by-turn route preview over the connected OSM street graph.
function nearestRoadNode(x, z) {
  let best = null, bestDistance = Infinity;
  for (const node of realRoadGraph) {
    const distance = Math.hypot(node.x - x, node.z - z);
    if (distance < bestDistance) { best = node; bestDistance = distance; }
  }
  return bestDistance <= 180 ? best : null;
}
function findRoadRoute(start, goal) {
  const nodes = new Map(realRoadGraph.map(node => [node.id, node]));
  const distance = new Map([[start.id, 0]]), previous = new Map();
  const heap = [];
  const push = item => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p].score <= item.score) break;
      heap[i] = heap[p]; i = p;
    }
    heap[i] = item;
  };
  const pop = () => {
    const first = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0;
      while (true) {
        let child = i * 2 + 1;
        if (child >= heap.length) break;
        if (child + 1 < heap.length && heap[child + 1].score < heap[child].score) child++;
        if (heap[child].score >= last.score) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = last;
    }
    return first;
  };
  push({ id: start.id, score: Math.hypot(start.x - goal.x, start.z - goal.z) });
  const closed = new Set();
  let visits = 0;
  while (heap.length && visits++ < 120000) {
    const current = pop();
    if (closed.has(current.id)) continue;
    if (current.id === goal.id) {
      const path = [current.id];
      while (previous.has(path[0])) path.unshift(previous.get(path[0]));
      return path.map(id => nodes.get(id)).filter(Boolean);
    }
    closed.add(current.id);
    const currentNode = nodes.get(current.id);
    for (const edge of currentNode?.edges || []) {
      if (closed.has(edge.to)) continue;
      const next = nodes.get(edge.to);
      if (!next) continue;
      const candidate = distance.get(current.id) + edge.distance;
      if (candidate >= (distance.get(edge.to) ?? Infinity)) continue;
      distance.set(edge.to, candidate); previous.set(edge.to, current.id);
      push({ id: edge.to, score: candidate + Math.hypot(next.x - goal.x, next.z - goal.z) });
    }
  }
  return null;
}
function cancelNavigation(showMessage = true) {
  activeNavigation = null;
  if (navigationLine) { scene.remove(navigationLine); navigationLine.geometry.dispose(); navigationLine.material.dispose(); navigationLine = null; }
  if (navigationHud) navigationHud.remove();
  navigationHud = null;
  if (showMessage) notify('Navigation cancelled.');
}
function startNavigation(place) {
  if (!realRoadGraph.length) { notify('Real road network is still loading. Try again shortly.'); return; }
  const actor = riding ? bike : person;
  const start = nearestRoadNode(actor.position.x, actor.position.z);
  const goal = nearestRoadNode(place.x, place.z);
  if (!start || !goal) { notify('No mapped road near this destination in the loaded map area.'); return; }
  const route = findRoadRoute(start, goal);
  if (!route || route.length < 2) { notify('A connected road route was not found.'); return; }
  const positions = [];
  let total = 0;
  for (let i = 0; i < route.length; i++) {
    const point = route[i];
    positions.push(point.x, getKathmanduElevationAtWorld(point.x, point.z) + 1.1, point.z);
    if (i) total += Math.hypot(point.x - route[i - 1].x, point.z - route[i - 1].z);
  }
  cancelNavigation(false);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  navigationLine = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color: 0x49e4d0, linewidth: 3, depthTest: false }));
  navigationLine.renderOrder = 20; scene.add(navigationLine);
  activeNavigation = { place, route, distance: total };
  navigationHud = document.createElement('div');
  navigationHud.className = 'navigation-hud';
  navigationHud.innerHTML = '<strong>ROUTE ACTIVE</strong><span></span><button type="button">END</button>';
  navigationHud.querySelector('span').textContent = place.name + ' · ' + (total >= 1000 ? (total / 1000).toFixed(1) + ' km' : Math.round(total) + ' m');
  navigationHud.querySelector('button').addEventListener('click', () => cancelNavigation());
  document.querySelector('#app').appendChild(navigationHud);
  document.querySelector('#map-panel').classList.remove('open');
  notify('Road route ready to ' + place.name + '. Follow the turquoise line.');
}
const SAVE_KEY = 'nepal-open-world-save-v1';
const PLAYER_SAVE_KEY = 'nepal-open-world-player-v1';
let playerSaveTick = 0;
function readPlayerState() {
  try {
    const value = JSON.parse(localStorage.getItem(PLAYER_SAVE_KEY) || 'null');
    if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.z)) return null;
    return value;
  } catch { return null; }
}
function savePlayerState() {
  try {
    const actor = riding ? bike : person;
    localStorage.setItem(PLAYER_SAVE_KEY, JSON.stringify({
      x: actor.position.x, z: actor.position.z,
      heading, walkHeading, riding, cameraMode,
      savedAt: Date.now()
    }));
  } catch { /* Private browsing or storage limits: keep the session playable. */ }
}
function restorePlayerState() {
  const saved = readPlayerState();
  if (!saved) return;
  const x = THREE.MathUtils.clamp(saved.x, -10500, 10500);
  const z = THREE.MathUtils.clamp(saved.z, -10500, 10500);
  bike.position.set(x, getKathmanduElevationAtWorld(x, z), z);
  person.position.copy(bike.position);
  if (Number.isFinite(saved.heading)) heading = saved.heading;
  if (Number.isFinite(saved.walkHeading)) walkHeading = saved.walkHeading;
  if (typeof saved.riding === 'boolean') {
    riding = saved.riding;
    bike.visible = riding;
    person.visible = !riding;
    document.querySelector('#mode').textContent = riding ? 'MOTORCYCLE' : 'ON FOOT';
    document.querySelector('#hint').textContent = riding ? 'WASD / ARROWS TO DRIVE' : 'WASD / ARROWS TO WALK';
    document.querySelector('#vehicle-label').textContent = riding ? 'CITY MOTORCYCLE' : 'KATHMANDU EXPLORER';
  }
  if (saved.cameraMode === 'chase' || saved.cameraMode === 'rider') cameraMode = saved.cameraMode;
  speed = 0;
  notify('Saved Kathmandu journey restored.');
}
addEventListener('pagehide', savePlayerState);
function loadDiscoveredLandmarks() {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVE_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    return saved.filter(name => landmarks.some(place => place.name === name));
  } catch {
    return [];
  }
}
const discovered = new Set(loadDiscoveredLandmarks());
const landmarkMarkers = [];
for (const place of landmarks) {
  const marker = new THREE.Group();
  marker.name = 'PROCEDURAL_LANDMARK_MARKER';
  marker.position.set(place.x, 0, place.z);
  scene.add(marker);
  const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.2, .65, 8), materials.gold);
  plinth.position.y = .33; marker.add(plinth);
  if (place.kind === 'stupa') {
    const dome = new THREE.Mesh(new THREE.SphereGeometry(3.1, 16, 12), materials.white);
    dome.scale.y = .78; dome.position.y = 3; dome.castShadow = true; marker.add(dome);
    const harmika = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.3, 1.6), materials.gold);
    harmika.position.y = 5.4; marker.add(harmika);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(.55, 4.8, 8), materials.gold);
    spire.position.y = 8.4; marker.add(spire);
  } else {
    const base = new THREE.Mesh(new THREE.BoxGeometry(5.3, 4.2, 5.3), materials.brick);
    base.position.y = 2.7; base.castShadow = true; marker.add(base);
    for (let level = 0; level < 3; level++) {
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.3 - level * .9, 1.15, 4), materials.roof);
      roof.rotation.y = Math.PI / 4; roof.position.y = 5 + level * 1.25; marker.add(roof);
    }
  }
  const beacon = new THREE.Mesh(new THREE.TorusGeometry(5.2, .12, 6, 28), materials.gold);
  beacon.rotation.x = Math.PI / 2; beacon.position.y = .2; marker.add(beacon);
  landmarkMarkers.push({ place, marker, beacon });
}
const discoveryEl = document.createElement('div');
discoveryEl.className = 'discovery-progress';
discoveryEl.textContent = 'LANDMARKS ' + discovered.size + ' / ' + landmarks.length;
document.querySelector('#app').appendChild(discoveryEl);
for (const [index, place] of landmarks.entries()) {
  if (discovered.has(place.name)) {
    document.querySelectorAll('.map-place')[index]?.classList.add('discovered');
  }
}
function tryDiscover() {
  const actor = riding ? bike : person;
  let nearest = null, nearestDistance = Infinity;
  for (const place of landmarks) {
    if (discovered.has(place.name)) continue;
    const distance = Math.hypot(actor.position.x - place.x, actor.position.z - place.z);
    if (distance < nearestDistance) { nearest = place; nearestDistance = distance; }
  }
  if (!nearest || nearestDistance > nearest.radius) {
    notify('Move closer to a landmark to discover it.');
    return;
  }
  discovered.add(nearest.name);
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify([...discovered]));
  } catch {
    notify('Discovery saved for this session only (browser storage unavailable).');
  }
  discoveryEl.textContent = 'LANDMARKS ' + discovered.size + ' / ' + landmarks.length;
  const mapPlaces = [...document.querySelectorAll('.map-place')];
  const index = landmarks.findIndex(p => p.name === nearest.name);
  if (mapPlaces[index]) mapPlaces[index].classList.add('discovered');
  notify('Discovered: ' + nearest.name + ' · ' + discovered.size + '/' + landmarks.length);
  if (discovered.size === landmarks.length) notify('Valley explorer complete! All ' + landmarks.length + ' landmarks discovered.');
}
const traffic = [];
const trafficTypes = [
  {name:'CAR',w:2.05,h:.82,d:4.05,color:0xc64d35,speed:8},
  {name:'CAR',w:2.05,h:.82,d:4.05,color:0x426b83,speed:8.5},
  {name:'TAXI',w:2.0,h:.82,d:4.0,color:0xe5b62e,speed:7.5},
  {name:'TAXI',w:2.0,h:.82,d:4.0,color:0xf0c33d,speed:7.8},
  {name:'TEMPO',w:1.65,h:1.45,d:2.75,color:0x2f8b67,speed:5.8},
  {name:'TEMPO',w:1.65,h:1.45,d:2.75,color:0x238b83,speed:6},
  {name:'BUS',w:2.45,h:2.45,d:7.8,color:0xd6a13c,speed:5.2},
  {name:'MICROBUS',w:2.05,h:1.65,d:4.8,color:0xd7d8d0,speed:6.5},
  {name:'MOTORCYCLE',w:.72,h:.92,d:1.9,color:0x9e3030,speed:10.5},
  {name:'MOTORCYCLE',w:.72,h:.92,d:1.9,color:0x284e82,speed:11.2}
];
for (let i = 0; i < trafficTypes.length; i++) {
  const type = trafficTypes[i], car = new THREE.Group(); car.name = 'KATHMANDU_' + type.name;
  const paint = new THREE.MeshStandardMaterial({color:type.color,roughness:.48,metalness:.18});
  const body = new THREE.Mesh(new THREE.BoxGeometry(type.w,type.h,type.d),paint);
  body.position.y = type.h/2 + .28; body.castShadow = true; car.add(body);
  const cabinH = type.name === 'BUS' ? 1.05 : type.name === 'TEMPO' ? .9 : type.name === 'MOTORCYCLE' ? .25 : .72;
  const cabin = new THREE.Mesh(type.name === 'MOTORCYCLE' ? new THREE.SphereGeometry(.28,10,8) : new THREE.BoxGeometry(type.w*.82,cabinH,type.d*.48),new THREE.MeshStandardMaterial({color:0x263f4a,metalness:.25,roughness:.25}));
  cabin.position.set(0,type.h+.28+cabinH/2-.08,-type.d*.06); car.add(cabin);
  if (type.name === 'TAXI') {
    const roofSign = new THREE.Mesh(new THREE.BoxGeometry(.65,.16,.32),new THREE.MeshStandardMaterial({color:0xffefbd,emissive:0x8b641d,emissiveIntensity:.4}));
    roofSign.position.set(0,type.h+cabinH+.28,-.1); car.add(roofSign);
  }
  if (type.name === 'TEMPO') {
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(type.w*1.03,.12,type.d*.9),paint);
    canopy.position.y = type.h+cabinH+.18; car.add(canopy);
  }
  const wheelXs = type.name === 'MOTORCYCLE' ? [0] : [-type.w*.43,type.w*.43];
  const wheelZs = type.name === 'MOTORCYCLE' ? [-type.d*.34,type.d*.34] : [-type.d*.34,type.d*.34];
  for (const x of wheelXs) for (const z of wheelZs) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(type.name === 'BUS'?.48:.34,type.name === 'BUS'?.48:.34,.18,10),rubber);
    wheel.rotation.z = Math.PI/2; wheel.position.set(x,.38,z); car.add(wheel);
  }
  for (const x of [-type.w*.34,type.w*.34]) {
    const lampMesh = new THREE.Mesh(new THREE.SphereGeometry(.09,8,6),new THREE.MeshBasicMaterial({color:0xffe5a5}));
    lampMesh.position.set(x,.58,-type.d/2-.015); car.add(lampMesh);
  }
  scene.add(car);
  traffic.push({car,type,lane:i%2?-2.0:2.0,offset:i*61,direction:Math.floor(i/2)%2===0?1:-1,routeIndex:Math.floor(i/2),axis:i%4<2?'x':'z',velocity:0});
}
const trafficSignals = [];
function spawnTrafficSignals() {
  if (trafficSignals.length || !realRoadGraph.length) return;
  const candidates = realRoadGraph.filter(node => (node.edges?.length || 0) >= 3 && Math.hypot(node.x,node.z) < 5200)
    .sort((a,b) => Math.hypot(a.x,a.z)-Math.hypot(b.x,b.z));
  const selected = [];
  for (const node of candidates) {
    if (selected.every(other => Math.hypot(other.x-node.x,other.z-node.z)>150)) selected.push(node);
    if (selected.length >= 16) break;
  }
  selected.forEach((node,index) => {
    const group = new THREE.Group(); group.name = 'KATHMANDU_TRAFFIC_SIGNAL';
    group.position.set(node.x+5,getKathmanduElevationAtWorld(node.x+5,node.z+5),node.z+5);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(.11,.15,5.6,8),metal); pole.position.y=2.8; group.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(.72,2,.52),blackPaint); head.position.set(0,5.35,0); group.add(head);
    const lamps=[];
    for(let j=0;j<3;j++){
      const light=new THREE.Mesh(new THREE.SphereGeometry(.22,12,8),new THREE.MeshStandardMaterial({color:0x222222,emissive:[0xff2525,0xffbd32,0x32d66e][j],emissiveIntensity:.12}));
      light.position.set(0,6.02-j*.66,.28); group.add(light); lamps.push(light);
    }
    scene.add(group); trafficSignals.push({group,lamps,phase:index*2.1,state:'red',node});
  });
}
function updateTrafficSignals(dt) {
  for(const signal of trafficSignals){
    signal.phase=(signal.phase+dt)%22;
    signal.state=signal.phase<9?'green':signal.phase<10.5?'yellow':'red';
    const active=signal.state==='green'?2:signal.state==='yellow'?1:0;
    signal.lamps.forEach((lamp,index)=>{
      lamp.material.emissiveIntensity=index===active?3.5:.12;
      lamp.material.color.set(index===active?[0xff2525,0xffbd32,0x32d66e][index]:0x222222);
    });
  }
}
function updateTraffic(dt) {
  for (const [index, item] of traffic.entries()) {
    if (!realTrafficRoutes.length) continue;
    const route = realTrafficRoutes[item.routeIndex % realTrafficRoutes.length];
    const direction = item.direction;
    const distance = direction > 0 ? item.offset : route.length - item.offset;
    let segmentIndex = 1;
    while (segmentIndex < route.cumulative.length - 1 && route.cumulative[segmentIndex] < distance) segmentIndex++;
    const a = route.points[segmentIndex - 1], b = route.points[segmentIndex];
    const segmentLength = Math.max(.001, route.cumulative[segmentIndex] - route.cumulative[segmentIndex - 1]);
    const t = THREE.MathUtils.clamp((distance - route.cumulative[segmentIndex - 1]) / segmentLength, 0, 1);
    const dx = (b.x - a.x) * direction, dz = (b.z - a.z) * direction;
    const inv = 1 / Math.max(.001, Math.hypot(dx, dz));
    const normalX = dz * inv, normalZ = -dx * inv;
    const centerX = THREE.MathUtils.lerp(a.x, b.x, t), centerZ = THREE.MathUtils.lerp(a.z, b.z, t);
    const x = centerX + normalX * item.lane, z = centerZ + normalZ * item.lane;
    // Traffic lights and slower vehicles ahead influence acceleration/braking.
    let targetSpeed = item.type.speed;
    const redSignal = trafficSignals.some(signal => signal.state !== 'green' &&
      Math.hypot(signal.node.x - centerX, signal.node.z - centerZ) < 18);
    if (redSignal) targetSpeed = 0;
    for (const other of traffic) {
      if (other === item || other.car.visible === false) continue;
      if (other.routeIndex !== item.routeIndex || other.direction !== item.direction) continue;
      const gap = (other.offset - item.offset + route.length) % route.length;
      if (gap < 14 && gap > 0.1) targetSpeed = Math.min(targetSpeed, Math.max(0, (gap - 4) * 0.75));
    }
    const acceleration = targetSpeed < item.velocity ? 8.5 : 2.2;
    item.velocity = THREE.MathUtils.damp(item.velocity, targetSpeed, acceleration, dt);
    item.offset = (item.offset + item.velocity * dt * direction + route.length * 2) % route.length;
    item.car.position.set(x, getKathmanduElevationAtWorld(x, z), z);
    item.car.rotation.y = Math.atan2(dx, dz);
  }
}

// Ambient Kathmandu street life: walkers and street dogs use real OSM road geometry.
const pedestrians = [];
const streetDogs = [];
const crowdMaterials = [mat(0x9b4f36), mat(0x3d6475), mat(0x8a795c), mat(0x536b4d), mat(0x6d536f)];
function makeWalker(isDog = false) {
  const group = new THREE.Group();
  if (isDog) {
    const fur = new THREE.MeshStandardMaterial({ color: 0x9a7956, roughness: 1 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.22, .52, 3, 7), fur);
    body.rotation.z = Math.PI / 2; body.position.y = .48; group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.2, 10, 8), fur);
    head.position.set(0, .55, -.34); group.add(head);
    for (const side of [-1, 1]) for (const z of [-.22, .22]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(.045, .055, .34, 6), fur);
      leg.position.set(side * .13, .22, z); group.add(leg);
    }
  } else {
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(.22, .62, 4, 8), crowdMaterials[pedestrians.length % crowdMaterials.length]);
    body.position.y = 1.02; group.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(.17, 10, 8), mat(0xb9825f));
    head.position.y = 1.55; group.add(head);
    const legs = [];
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(.075, .42, 3, 6), mat(0x30343a));
      leg.position.set(side * .11, .43, 0); group.add(leg); legs.push(leg);
    }
    group.userData.legs = legs;
  }
  group.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(group);
  return group;
}
function spawnAmbientLife() {
  if (!realTrafficRoutes.length || pedestrians.length) return;
  for (let i = 0; i < 18; i++) {
    const routeIndex = (i * 7) % realTrafficRoutes.length;
    const route = realTrafficRoutes[routeIndex];
    const walker = makeWalker(false);
    pedestrians.push({ group: walker, route, distance: (i * 83) % route.length, side: i % 2 ? 1 : -1, speed: .65 + (i % 4) * .18 });
  }
  for (let i = 0; i < 5; i++) {
    const route = realTrafficRoutes[(i * 11 + 3) % realTrafficRoutes.length];
    const dog = makeWalker(true);
    streetDogs.push({ group: dog, route, distance: (i * 137 + 55) % route.length, side: i % 2 ? -1 : 1, speed: .45 + i * .08 });
  }
}
function updateAmbientLife(dt) {
  for (const item of [...pedestrians, ...streetDogs]) {
    const route = item.route;
    if (!route || route.length < 1) continue;
    item.distance = (item.distance + item.speed * dt) % route.length;
    let j = 1;
    while (j < route.cumulative.length - 1 && route.cumulative[j] < item.distance) j++;
    const a = route.points[j - 1], b = route.points[j];
    const len = Math.max(.001, route.cumulative[j] - route.cumulative[j - 1]);
    const t = THREE.MathUtils.clamp((item.distance - route.cumulative[j - 1]) / len, 0, 1);
    const dx = b.x - a.x, dz = b.z - a.z, inv = 1 / Math.max(.001, Math.hypot(dx, dz));
    const centerX = THREE.MathUtils.lerp(a.x, b.x, t);
    const centerZ = THREE.MathUtils.lerp(a.z, b.z, t);
    const isPedestrian = Boolean(item.group.userData.legs);
    let sidewalkSide = item.side;
    // At mapped 3+ way junctions, pedestrians cross to the opposite footpath.
    if (isPedestrian && realRoadGraph.length) {
      let nearest = null, nearestDistance = 8;
      for (const node of realRoadGraph) {
        if ((node.edges?.length || 0) < 3) continue;
        const d = Math.hypot(node.x - centerX, node.z - centerZ);
        if (d < nearestDistance) { nearest = node; nearestDistance = d; }
      }
      if (nearest && (!item.lastCrossingNode || item.lastCrossingNode !== nearest.id) && !item.crossing) {
        item.crossing = { progress: 0, from: item.side, to: -item.side, nodeId: nearest.id };
      }
      if (item.crossing) {
        item.crossing.progress = Math.min(1, item.crossing.progress + dt * .42);
        const p = item.crossing.progress;
        const smooth = p * p * (3 - 2 * p);
        sidewalkSide = THREE.MathUtils.lerp(item.crossing.from, item.crossing.to, smooth);
        if (p >= 1) {
          item.side = item.crossing.to;
          item.lastCrossingNode = item.crossing.nodeId;
          item.crossing = null;
        }
      }
    }
    const footpathOffset = isPedestrian ? 3.8 : 5.2;
    const x = centerX + (-dz * inv) * sidewalkSide * footpathOffset;
    const z = centerZ + (dx * inv) * sidewalkSide * footpathOffset;
    item.group.position.set(x, getKathmanduElevationAtWorld(x, z), z);
    item.group.rotation.y = Math.atan2(dx, dz);
    if (item.group.userData.legs) {
      const swing = Math.sin(performance.now() * .009 + item.distance) * .42;
      item.group.userData.legs[0].rotation.x = swing;
      item.group.userData.legs[1].rotation.x = -swing;
    }
  }
}
const clockEl = document.querySelector('#clock');
function updateClock(dt) {
  clockSeconds = (clockSeconds + dt * 90) % 86400;
  const h = Math.floor(clockSeconds / 3600), m = Math.floor(clockSeconds % 3600 / 60);
  clockEl.textContent = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  const night = h < 6 || h > 18;
  scene.background.set(night ? 0x172638 : 0x9db8c2);
  scene.fog.color.set(night ? 0x172638 : 0x9db8c2);
  sun.intensity = night ? .25 : 3.1;
}
const clock = new THREE.Clock();
const desiredCam = new THREE.Vector3();
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .04);
  const forward = keys.has('w') || keys.has('arrowup'), backward = keys.has('s') || keys.has('arrowdown');
  const left = keys.has('a') || keys.has('arrowleft'), right = keys.has('d') || keys.has('arrowright');
  if (riding) {
    if (forward) speed = Math.min(speed + 18 * dt, 72);
    else if (backward) speed = Math.max(speed - 28 * dt, -13);
    else speed *= Math.pow(.965, dt * 60);
    if (keys.has(' ')) speed *= Math.pow(.82, dt * 60);
    const steer = (left ? 1 : 0) - (right ? 1 : 0);
    // Speed-sensitive bicycle steering: the front wheel angle is limited at
    // speed, and yaw rate follows velocity / wheelbase rather than a fixed turn.
    const speedMs = speed / 3.6;
    const steerAngle = steer * THREE.MathUtils.lerp(0.34, 0.17, THREE.MathUtils.clamp(Math.abs(speed) / 72, 0, 1));
    if (Math.abs(speedMs) > 0.12) {
      const yawRate = speedMs / 2.24 * Math.tan(steerAngle);
      heading += THREE.MathUtils.clamp(yawRate, -1.35, 1.35) * dt;
    }
    bike.position.x += Math.sin(heading) * speedMs * dt;
    bike.position.z += Math.cos(heading) * speedMs * dt;
    bike.position.x = THREE.MathUtils.clamp(bike.position.x, -11000, 16500);
    bike.position.z = THREE.MathUtils.clamp(bike.position.z, -12000, 12000);
    bike.position.y = getKathmanduElevationAtWorld(bike.position.x, bike.position.z);
    resolveBuildingCollision(bike, 1.45);
    bike.rotation.y = heading;
    const leanTarget = THREE.MathUtils.clamp(-(speedMs * speedMs / 9.81) * Math.tan(steerAngle) / 2.24, -.52, .52);
    bikeFrame.rotation.z = THREE.MathUtils.damp(bikeFrame.rotation.z, leanTarget, 5.5, dt);
    const terrainAhead = getKathmanduElevationAtWorld(
      bike.position.x + Math.sin(heading) * 3,
      bike.position.z + Math.cos(heading) * 3
    );
    const terrainBehind = getKathmanduElevationAtWorld(
      bike.position.x - Math.sin(heading) * 3,
      bike.position.z - Math.cos(heading) * 3
    );
    const roadPitch = Math.atan2(terrainAhead - terrainBehind, 6);
    bikeFrame.rotation.x = THREE.MathUtils.damp(bikeFrame.rotation.x, -roadPitch, 4.5, dt);
    steering.rotation.y = THREE.MathUtils.damp(steering.rotation.y, steerAngle, 9, dt);
    for (const wheel of wheels) wheel.rotation.x += (speed / 3.6) * dt / .43;
  } else {
    const move = (forward ? 1 : 0) - (backward ? 1 : 0);
    const turn = (left ? 1 : 0) - (right ? 1 : 0);
    walkHeading += turn * dt * 2.4;
    person.rotation.y = walkHeading;
    person.position.x += Math.sin(walkHeading) * move * dt * 7;
    person.position.z += Math.cos(walkHeading) * move * dt * 7;
    person.position.x = THREE.MathUtils.clamp(person.position.x, -11000, 16500);
    person.position.z = THREE.MathUtils.clamp(person.position.z, -12000, 12000);
    person.position.y = getKathmanduElevationAtWorld(person.position.x, person.position.z);
    resolveBuildingCollision(person, .48);
    person.position.y += Math.abs(Math.sin(performance.now() * .012)) * (move ? .07 : 0);
    legL.rotation.x = move ? Math.sin(performance.now() * .012) * .6 : 0;
    legR.rotation.x = -legL.rotation.x;
  }
  for (const item of landmarkMarkers) {
    item.marker.position.y = getKathmanduElevationAtWorld(item.place.x, item.place.z);
  }
  const actor = riding ? bike : person;
  playerSaveTick += dt;
  if (realMapLoaded && playerSaveTick >= 5) {
    playerSaveTick = 0;
    savePlayerState();
  }
  rasterStreamTick += dt;
  if (rasterStreamTick >= 0.5 && satelliteMapLoaded && satelliteMapGroup) {
    rasterStreamTick = 0;
    updateKathmanduRasterStreaming(satelliteMapGroup, actor.position.x, actor.position.z);
  }
  const actorHeading = riding ? heading : walkHeading;
  const dist = riding ? 10 : 7;
  if (riding && cameraMode === 'rider') {
    desiredCam.set(actor.position.x - Math.sin(actorHeading) * .38, actor.position.y + 2.64, actor.position.z - Math.cos(actorHeading) * .38);
  } else {
    desiredCam.set(actor.position.x - Math.sin(actorHeading) * dist, actor.position.y + (riding ? 5.2 : 4.2), actor.position.z - Math.cos(actorHeading) * dist);
  }
  camera.position.lerp(desiredCam, 1 - Math.pow(.001, dt));
  const look = riding && cameraMode === 'rider'
    ? new THREE.Vector3(actor.position.x + Math.sin(actorHeading) * 24, actor.position.y + 2.35, actor.position.z + Math.cos(actorHeading) * 24)
    : new THREE.Vector3(actor.position.x + Math.sin(actorHeading) * 2, actor.position.y + 1.2, actor.position.z + Math.cos(actorHeading) * 2);
  camera.lookAt(look);
  updateClock(dt);
  updateIndicators(dt);
  updateTrafficSignals(dt);
  updateTraffic(dt);
  updateAmbientLife(dt);
  if (activeNavigation && navigationHud) {
    const actor = riding ? bike : person;
    let remaining = 0, nearestIndex = 0, nearestDistance = Infinity;
    for (let i = 0; i < activeNavigation.route.length; i++) {
      const point = activeNavigation.route[i];
      const d = Math.hypot(actor.position.x - point.x, actor.position.z - point.z);
      if (d < nearestDistance) { nearestDistance = d; nearestIndex = i; }
    }
    for (let i = nearestIndex + 1; i < activeNavigation.route.length; i++) {
      const a = activeNavigation.route[i - 1], b = activeNavigation.route[i];
      remaining += Math.hypot(b.x - a.x, b.z - a.z);
    }
    navigationHud.querySelector('span').textContent = activeNavigation.place.name + ' · ' + (remaining >= 1000 ? (remaining / 1000).toFixed(1) + ' km' : Math.round(remaining) + ' m') + (nearestDistance > 65 ? ' · RETURN TO ROUTE' : '');
    if (nearestDistance < 24 && nearestIndex >= activeNavigation.route.length - 2) {
      const reached = activeNavigation.place.name;
      cancelNavigation(false); notify('Arrived near ' + reached + '.');
    }
  }
  document.querySelector('#speed').textContent = String(Math.round(Math.abs(speed))).padStart(3, '0');
  const p = actor.position;
  document.querySelector('#coordinates').textContent = (27.7048 - p.z / 110540).toFixed(5) + '° N · ' + (85.3076 + p.x / (111320 * Math.cos(27.7048 * Math.PI / 180))).toFixed(5) + '° E';
  const d = Math.hypot(p.x, p.z + 34);
  const nearbyLandmark = landmarks.find(place => Math.hypot(p.x - place.x, p.z - place.z) < 28);
  document.querySelector('#location').textContent = nearbyLandmark ? nearbyLandmark.name : 'KATHMANDU VALLEY';
  if (toastTimer > 0 && (toastTimer -= dt) <= 0) toast.classList.remove('show');
  renderer.render(scene, camera);
}
animate();
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(renderPixelRatio());
});
notify('Welcome to Kathmandu. Explore freely.');
