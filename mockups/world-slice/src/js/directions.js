// The three directions: the same three views (lobby, garage, and a game from the hood into rival turf, through trees to the water), different worlds.
import { smooth, fbm } from './lib.js';

const dist = (x, z, pts) => { let b = 1e9; for (let i = 0; i < pts.length - 1; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); b = Math.min(b, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return b; };

export const DIRECTIONS = {
  harbor: {
    key: 'harbor', name: 'Saltmarsh Point', short: 'Coastal hood, golden hour',
    blurb: 'A seaside hood an hour before sunset. Pastel stucco and clapboard, palms along the curbs, a coast road through a pine-and-oak bluff, and a marina where the road runs out.',
    sky: 'evening_road_01_puresky', sunAz: -22, exposure: 0.85, sunI: 4.2, envI: 0.5, skyI: 1.0,
    sunTint: 0xffb070, skyTint: [1.12, 0.97, 0.8], fog: { color: 0xdcb38a, density: 0.0015 },
    hemi: [0xbfd6ff, 0x6b5a45, 0.12],
    path: [[0, -14], [0, -80], [8, -160], [0, -235], [-32, -300], [-72, -370], [-84, -440], [-58, -510], [-24, -565], [-6, -612]],
    prof: [[0, 0.4], [200, 0.8], [320, 6.5], [430, 4.5], [490, 8], [575, 1.6], [700, 1.6]],
    zones: { hood: 235, woods: 545 }, hoodW: 34, frontW: 30, hills: [9, 55], terrace: 0,
    water: { color: 0x2a5560, level: 0, mask: (x, z) => smooth(-6, 30, -(z + 640 + Math.sin(x * 0.006) * 40 + Math.sin(x * 0.017) * 10)) },
    ground: ['Grass004', 'Ground037', 'Rock030', 'Ground080'], groundTint: [[1.0, 0.98, 0.82], [1.0, 0.95, 0.85], [1.05, 0.95, 0.85], [1.05, 1.0, 0.92]],
    road: 'Asphalt026C', lot: 'Asphalt031', walk: 'Concrete034',
    style: 'stucco', street: 'palm', woods: ['pine', 'broad', 'broad'], yard: 'olive', shrubLeaf: 'broad',
    leafTint: { broad: 0xd8dca8, pine: 0xb8c49a, palm: 0xd8d8a0, olive: 0xc8cc98 }, grass: ['#3d5220', '#7f8f38', '#d6c98a'], bark: '#6a5a4a',
    litFrac: 0.1, lamps: false,
    front: 'marina', lotWall: 'Plaster001', lotTint: 0xe8d6bf,
  },
  mill: {
    key: 'mill', name: 'Millrace', short: 'River mill town, misty morning',
    blurb: 'An old brick mill town on a cold river. Warehouses with water towers and fire escapes, cobbled quays, a road that climbs into pine hills and drops to a steel truss bridge in the morning mist.',
    sky: 'kloofendal_28d_misty_puresky', sunAz: 52, exposure: 1.05, sunI: 2.4, envI: 0.85, skyI: 1.0,
    sunTint: 0xffe2c2, skyTint: [1.0, 1.0, 1.03], fog: { color: 0xb5b9b0, density: 0.0036 },
    hemi: [0xc4d0dc, 0x4a4a40, 0.25],
    path: [[0, -14], [0, -90], [-14, -170], [-4, -240], [30, -300], [62, -380], [58, -460], [34, -530], [22, -598]],
    prof: [[0, 0.6], [210, 0.8], [330, 6], [430, 4], [490, 8], [570, 1.8], [700, 1.8]],
    zones: { hood: 225, woods: 520 }, hoodW: 32, frontW: 26, hills: [16, 90], terrace: 0,
    water: { color: 0x29352f, level: 0, river: [[-700, -700], [-300, -640], [-80, -655], [80, -628], [300, -660], [700, -610]], mask(x, z) { return smooth(32, 20, dist(x, z, this.river)); } },
    ground: ['Grass004', 'Ground037', 'Rock030', 'Gravel022'], groundTint: [[0.82, 0.92, 0.78], [0.95, 0.95, 0.9], [0.9, 0.9, 0.92], [0.9, 0.9, 0.9]],
    road: 'Asphalt026C', lot: 'Asphalt031', walk: 'PavingStones070',
    style: 'brick', street: 'broad', woods: ['pine', 'pine', 'pine', 'broad'], yard: 'broad', shrubLeaf: 'broad',
    leafTint: { broad: 0xb6c094, pine: 0x9aac8c, palm: 0xffffff, olive: 0xb0b890 }, grass: ['#25391c', '#4f6a2e', '#9fa868'], bark: '#4a3e36',
    litFrac: 0.22, lamps: true,
    front: 'quay', lotWall: 'Bricks097', lotTint: 0xffffff,
  },
  desert: {
    key: 'desert', name: 'Dry Wash', short: 'Desert edge, reservoir at dusk',
    blurb: 'A cinderblock town where the desert starts. Motel strip, corrugated sheds and power poles, a road through a mesquite wash between red mesas, and a reservoir with a concrete dam going pink at dusk.',
    sky: 'qwantani_dusk_2_puresky', sunAz: -96, exposure: 1.1, sunI: 2.2, envI: 0.9, skyI: 1.0,
    sunTint: 0xffa77a, skyTint: [1.05, 0.95, 1.0], fog: { color: 0xb59aa4, density: 0.0017 },
    hemi: [0xb9a8d6, 0x6a4a3a, 0.35],
    path: [[0, -14], [0, -100], [18, -190], [58, -262], [70, -350], [42, -430], [4, -500], [-14, -560], [-16, -594]],
    prof: [[0, 0.5], [200, 0.6], [330, 3.5], [430, 3], [490, 9], [575, 2], [700, 2]],
    zones: { hood: 225, woods: 520 }, hoodW: 36, frontW: 30, hills: [10, 140], terrace: 9,
    water: { color: 0x3d5a63, level: 0, mask: (x, z) => { const dx = (x + 40) / 260, dz = (z + 790) / 175; return smooth(1.08, 0.86, Math.hypot(dx, dz) + (fbm(x * 0.01, z * 0.01, 3) - 0.5) * 0.18); } },
    ground: ['Ground054', 'Gravel022', 'Rock030', 'Ground080'], groundTint: [[1.0, 0.86, 0.72], [1.0, 0.92, 0.82], [1.05, 0.72, 0.55], [1.0, 0.92, 0.8]],
    road: 'Asphalt026C', lot: 'Asphalt031', walk: 'Concrete034',
    style: 'block', street: 'olive', woods: ['olive', 'olive', 'shrub'], yard: 'olive', shrubLeaf: 'olive',
    leafTint: { broad: 0xb0b07a, pine: 0xffffff, palm: 0xd6d29a, olive: 0xa6aa78 }, grass: ['#6b5a34', '#a08a52', '#e0cf98'], bark: '#5a4a3e', grassSparse: true,
    litFrac: 0.42, lamps: true,
    front: 'dam', lotWall: 'Plaster001', lotTint: 0xd9b89a,
  },
};
export const ORDER = ['harbor', 'mill', 'desert'];
