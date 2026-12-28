"""Checks the vehicles' shapes without Blender, in a second: `python3 tools/art/blender/check_vehicle.py`.
Triangles per level against their budget, and the footprint, height and ground each keeps."""
import sys
from vehicle_shape import BUDGET, LEVELS, SPECS, vehicle

bad = 0
for kind, s in SPECS.items():
    for level in range(LEVELS):
        m = vehicle(kind, level)
        pts = [p for f in m.faces for p in f[0]]
        body = [p for f in m.faces if f[1] != 'none' for p in f[0]]
        lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
        n, most = m.triangles(), BUDGET[kind][level]
        faults = []
        if n > most: faults.append(f'{n} triangles, over {most}')
        # mirrors and the aerial may stand out; nothing else may leave the kit's footprint
        if hi[2] > s['size'][1] / 2 + .03 or lo[2] < -s['size'][1] / 2 - .03: faults.append(f'z {lo[2]:.2f} to {hi[2]:.2f}, outside its {s["size"][1]} m')
        if max(-lo[0], hi[0]) > s['size'][0] / 2 + .2: faults.append(f'{max(-lo[0], hi[0]):.2f} m to one side')
        if hi[1] > s['size'][2] + .12 or abs(lo[1]) > .01: faults.append(f'y {lo[1]:.2f} to {hi[1]:.2f}')
        by = {}
        for f in m.faces: by[f[1]] = by.get(f[1], 0) + len(f[0]) - 2
        print(f'{kind:7} L{level} {n:6} triangles', ' '.join(f'{k} {v}' for k, v in sorted(by.items())), f'| x {lo[0]:.2f}..{hi[0]:.2f} y {lo[1]:.2f}..{hi[1]:.2f} z {lo[2]:.2f}..{hi[2]:.2f}', '; '.join(faults))
        bad += bool(faults)
sys.exit(bad and 1)
