# NEPAL OPEN WORLD

An original browser-first 3D exploration game inspired by Nepal. This repository starts with a procedural Kathmandu Valley prototype; it is not a copy of another game's code or assets.

## Current alpha
- Three.js 3D scene with a stylized Kathmandu-inspired street grid, Newari-inspired buildings, chowk, pagoda landmark, trees and distant hills.
- Drivable original motorcycle with acceleration, steering, braking and a follow camera.
- Switch between riding and walking with **E**.
- Keyboard and touch controls.
- Expanded valley landmarks: Kathmandu Durbar Square, Swayambhunath, Boudhanath, Pashupatinath and a Patan-inspired palace courtyard.
- Ambient moving traffic, a three-stop landmark discovery objective, and location-aware HUD.
- Time-of-day progression and a landmark guide.

## Run locally
Requires Node.js 20.19+ or 22.12+.

```bash
npm install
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

The production site is generated in `dist/` and can be deployed to any static host.

## Roadmap
1. Improve the playable Kathmandu district with hand-authored landmarks and collision-aware streets.
2. Add traffic AI, pedestrians, sound, missions and save data.
3. Add selectable vehicles and richer weather.
4. Expand to Patan, Bhaktapur and Pokhara.
5. Optimize assets and controls for mobile; add optional multiplayer services after the single-player world is stable.

## Asset and map policy
The current world is procedurally generated and uses original geometry/materials. Future real-world map data, photographs, sounds and models must be sourced with appropriate licenses and attribution. The current coordinates in the HUD are illustrative game coordinates, not GPS navigation.
