import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const lat = 27.7048;
const lon = 85.3076;
const zoom = 12;
const n = 2 ** zoom;
const latRad = lat * Math.PI / 180;
const centerX = (lon + 180) / 360 * n;
const centerY = (1 - Math.asinh(Math.tan(latRad)) / Math.PI) / 2 * n;
const baseX = Math.floor(centerX);
const baseY = Math.floor(centerY);
const dir = join(process.cwd(), 'public', 'terrain');
await mkdir(dir, { recursive: true });

let loaded = 0;
for (let dy = -1; dy <= 1; dy++) {
  for (let dx = -1; dx <= 1; dx++) {
    const x = baseX + dx;
    const y = baseY + dy;
    const target = join(dir, `${x}_${y}.png`);
    const urls = [
      `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${zoom}/${x}/${y}.png`,
      `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${x}/${y}.png`
    ];
    let saved = false;
    for (const url of urls) {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const bytes = Buffer.from(await response.arrayBuffer());
        if (bytes.length < 1000) throw new Error('Tile response too small');
        await writeFile(target, bytes);
        saved = true;
        loaded++;
        break;
      } catch (error) {
        console.warn(`Terrain download failed ${x}/${y}:`, error.message);
      }
    }
    if (!saved) console.warn(`Terrain tile missing: ${x}/${y}`);
  }
}
console.log(`Downloaded ${loaded}/9 Kathmandu elevation tiles.`);
if (loaded < 5 || !(await import('node:fs')).existsSync(join(dir, `${baseX}_${baseY}.png`))) {
  throw new Error('Not enough Kathmandu elevation tiles downloaded.');
}
