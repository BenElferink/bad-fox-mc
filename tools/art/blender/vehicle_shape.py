"""The parked vehicles' shapes: a saloon, a hatchback, a pickup and a van, of no real make and with no badge.

Plain Python, no Blender, so the shapes can be checked in a second (check_vehicle.py). build_vehicle.py turns them into
meshes, bakes their shading and writes the GLBs. Metres; x to the driver's left, y up, z forward: the kit's own axes
(src/districts/kit/vehicles.ts), whose footprints and axles these keep.

A body is one skin wrapped round the car: `wrap(phi, y)` is a point on it, phi going from the middle of the tail (-90
degrees) along the left side to the middle of the nose (+90). Everything that lies on the body (lamps, shut lines, bumper
strips, plates) is laid on that same function, so it follows every curve. The bonnet and boot are patches between the
skin's top edge and the cab, and the cab is frames with panes set into them, open inside.

Levels: 0 within arm's reach (inside, spokes, handles), 1 across the street (no small parts, plain seats), 2 down the
block (dark windows, no inside). Beyond that the code-built one stands in.
"""
import math

LEVELS = 3
# most triangles per level: a street shows a few vehicles at level 0, a dozen at 1 and some thirty at 2
BUDGET = {'car': (10500, 2900, 700), 'hatch': (10500, 2900, 700), 'pickup': (10500, 2900, 700), 'van': (11500, 2900, 700)}

WHITE, BLACK, RUBBER = (1, 1, 1), (.028, .03, .032), (.02, .021, .022)
PLASTIC, CLOTH, LINING = (.05, .054, .058), (.115, .11, .1), (.36, .345, .315)
CREAM, RED, AMBER, CLEAR, STEEL, GREY = (.8, .76, .64), (.36, .018, .014), (.62, .2, .03), (.78, .79, .77), (.55, .56, .57), (.2, .21, .215)

SPECS = {
    'car': dict(
        size=(1.84, 4.5, 1.46), L=4.44, hw=.9, n=6.0, sill=.27, wheel=.33, axles=(-1.36, 1.38), tyre=.2, spokes=5,
        belt=[(-2.22, .92), (-1.7, .965), (-1, .93), (.3, .9), (1.08, .9), (1.7, .83), (2.22, .7)],
        side=[(0, .93), (.12, .965), (.4, .995), (.62, 1), (.8, .985), (1, .93)],
        cowl=1.08, deck=-1.55, bow=(.16, .1), crown=(.05, .035), shoulder=.05,
        header=(.32, -.8), rail=(.6, 1.345, .03), roof=.055, hood=.035,
        windows=[(.15, .5), (.545, .93)], doors=[-.95, .06, 1.0], lamps=((.5, .66), (.66, .83))),
    'hatch': dict(
        size=(1.8, 4, 1.52), L=3.92, hw=.88, n=6.5, sill=.27, wheel=.31, axles=(-1.24, 1.24), tyre=.19, spokes=7,
        belt=[(-1.96, .9), (-1.4, .955), (0, .925), (.9, .905), (1.4, .86), (1.96, .72)],
        side=[(0, .93), (.12, .965), (.4, .995), (.62, 1), (.8, .985), (1, .935)],
        cowl=.98, deck=-1.7, bow=(.15, .13), crown=(.05, .02), shoulder=.045,
        header=(.2, -1.42), rail=(.61, 1.42, .025), roof=.05, hood=.03,
        windows=[(.11, .475), (.52, .94)], doors=[-.88, .0, .92], lamps=((.52, .69), (.62, .88))),
    'pickup': dict(
        size=(1.98, 5.3, 1.84), L=5.16, hw=.95, n=8.0, sill=.42, wheel=.38, axles=(-1.62, 1.68), tyre=.24, spokes=6,
        belt=[(-2.58, 1.04), (-.42, 1.05), (1, 1.06), (1.7, 1.04), (2.3, .99), (2.58, .9)],
        side=[(0, .95), (.12, .975), (.4, .995), (.62, 1), (.8, .99), (1, .96)],
        cowl=1.16, deck=-.42, bow=(.12, 0), crown=(.045, .0), shoulder=.06,
        header=(.5, -.32), rail=(.68, 1.72, .015), roof=.05, hood=.03,
        windows=[(.07, .935)], doors=[-.34, 1.08], lamps=((.68, .86), (.7, .96)), bed=.72),
    'van': dict(
        size=(2, 5, 2.14), L=4.92, hw=.955, n=9.0, sill=.32, wheel=.34, axles=(-1.55, 1.62), tyre=.21, spokes=0,
        belt=[(-2.46, 1.1), (.9, 1.1), (1.5, 1.08), (2, 1), (2.46, .82)],
        side=[(0, .95), (.12, .975), (.4, .995), (.62, 1), (.8, .995), (1, .985)],
        cowl=1.7, deck=-2.36, bow=(.16, .05), crown=(.05, .01), shoulder=.02,
        header=(1.1, -2.33), rail=(.82, 2.0, .01), roof=.07, hood=.025,
        windows=[(.675, .945)], doors=[.36, 1.32], lamps=((.62, .82), (.72, 1.05))),
}
FRONT = [(0, .955), (.12, .985), (.3, 1), (.5, .995), (.7, .985), (1, .95)]
REAR = [(0, .96), (.15, .99), (.35, 1), (.55, .993), (1, .97)]


# ---------------------------------------------------------------- small maths

def add(a, b, k=1.0): return (a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k)
def sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def dot(a, b): return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
def cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])
def unit(a):
    k = math.sqrt(dot(a, a)) or 1
    return (a[0] / k, a[1] / k, a[2] / k)
def mix(a, b, t): return tuple(p + (q - p) * t for p, q in zip(a, b))
def lerp(a, b, t): return a + (b - a) * t


def curve(keys):
    """a smooth curve through (x, y) keys that never overshoots them (Fritsch-Carlson)"""
    xs, ys = [k[0] for k in keys], [k[1] for k in keys]
    d = [(ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]) for i in range(len(xs) - 1)]
    m = [d[0]] + [0 if a * b <= 0 else 2 * a * b / (a + b) for a, b in zip(d, d[1:])] + [d[-1]]

    def at(x):
        x = min(max(x, xs[0]), xs[-1])
        i = 0
        while i < len(d) - 1 and x > xs[i + 1]: i += 1
        h = xs[i + 1] - xs[i]
        t = (x - xs[i]) / h
        return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h * m[i] + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h * m[i + 1])
    return at


def spread(a, b, n): return [a + (b - a) * i / n for i in range(n + 1)]
def refine(stops, step):
    """the stops, with more between them wherever they are further apart than `step`"""
    out = [stops[0]]
    for a, b in zip(stops, stops[1:]): out += spread(a, b, max(1, math.ceil((b - a) / step - 1e-6)))[1:]
    return out


# ---------------------------------------------------------------- the mesh

class Mesh:
    """faces by material: paint (tinted per vehicle), trim (its own colours), metal, glass"""
    def __init__(self): self.faces = []  # (points, material, colour)

    def triangles(self): return sum(len(f[0]) - 2 for f in self.faces)

    def face(self, pts, mat, col=WHITE):
        keep = [p for i, p in enumerate(pts) if math.dist(p, pts[i - 1]) > 1e-4]
        if len(keep) > 2 and math.sqrt(dot(*(lambda n: (n, n))(area(keep)))) > 1e-8: self.faces.append((keep, mat, col))

    def grid(self, rows, mat, col=WHITE, away=None, toward=None, along=None, skip=None):
        """a sheet over rows of points, facing away from (or toward) a point, or along a direction"""
        quads = [(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]) for i in range(len(rows) - 1) for j in range(len(rows[0]) - 1) if not (skip and skip(i, j))]
        s = 0.0
        for q in quads:
            n, c = area(q), mix(mix(q[0], q[1], .5), mix(q[2], q[3], .5), .5)
            s += dot(n, along) if along else dot(n, sub(c, away)) if away else -dot(n, sub(c, toward)) if toward else 1
        for q in quads: self.face(q if s >= 0 else q[::-1], mat, col)

    def box(self, at, size, mat, col=WHITE, r=0.0, tilt=0.0, yaw=0.0):
        """a box round `at`, its edges cut back by r; tilt leans its top back, yaw turns it"""
        hx, hy, hz = (v / 2 for v in size)
        r = min(r, hx * .9, hy * .9, hz * .9)
        ct, st, cy, sy = math.cos(tilt), math.sin(tilt), math.cos(yaw), math.sin(yaw)

        def place(p):
            x, y, z = p
            y, z = y * ct + z * st, z * ct - y * st
            x, z = x * cy + z * sy, z * cy - x * sy
            return (at[0] + x, at[1] + y, at[2] + z)
        S = (1, -1)

        def poly(pts, d):
            q = [place(p) for p in pts]
            c = tuple(sum(p[k] for p in q) / len(q) for k in range(3))
            self.face(q if dot(area(q), sub(c, at)) > 0 else q[::-1], mat, col)
        for s in S:
            poly([(s * hx, a * (hy - r), b * (hz - r)) for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))], 0)
            poly([(a * (hx - r), s * hy, b * (hz - r)) for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))], 1)
            poly([(a * (hx - r), b * (hy - r), s * hz) for a, b in ((1, 1), (1, -1), (-1, -1), (-1, 1))], 2)
        if r <= 0: return
        for a in S:
            for b in S:
                poly([(k * (hx - r), a * y, b * z) for k, y, z in ((1, hy, hz - r), (-1, hy, hz - r), (-1, hy - r, hz), (1, hy - r, hz))], 0)
                poly([(a * x, k * (hy - r), b * z) for k, x, z in ((1, hx, hz - r), (-1, hx, hz - r), (-1, hx - r, hz), (1, hx - r, hz))], 0)
                poly([(a * x, b * y, k * (hz - r)) for k, x, y in ((1, hx, hy - r), (-1, hx, hy - r), (-1, hx - r, hy), (1, hx - r, hy))], 0)
                for c in S: poly([(a * hx, b * (hy - r), c * (hz - r)), (a * (hx - r), b * hy, c * (hz - r)), (a * (hx - r), b * (hy - r), c * hz)], 0)

    def lathe(self, centre, side, profile, seg, mat, col=WHITE):
        """a ring round the axle (x): profile is (radius, how far out along the axle)"""
        rows = [[(centre[0] + side * o, centre[1] + r * math.cos(a), centre[2] + r * math.sin(a)) for a in spread(0, 2 * math.pi, seg)] for r, o in profile]
        for i in range(len(rows) - 1):
            (r0, o0), (r1, o1) = profile[i], profile[i + 1]
            # listed from the outer face's middle, over the tread, to the inner face: it faces out all along
            for j in range(seg):
                q = (rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j])
                a = 2 * math.pi * (j + .5) / seg
                want = (side * (r1 - r0), (o0 - o1) * math.cos(a), (o0 - o1) * math.sin(a))
                self.face(q if dot(area(q), want) >= 0 else q[::-1], mat, col)

    def tube(self, pts, r, seg, mat, col=WHITE):
        rows = []
        for i, p in enumerate(pts):
            d = unit(sub(pts[min(i + 1, len(pts) - 1)], pts[max(i - 1, 0)]))
            a = unit(cross(d, (0, 1, 0) if abs(d[1]) < .9 else (1, 0, 0)))
            b = cross(d, a)
            rows.append([add(add(p, a, r * math.cos(t)), b, r * math.sin(t)) for t in spread(0, 2 * math.pi, seg)])
        for i in range(len(rows) - 1):
            for j in range(seg):
                q = (rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j])
                c, m = mix(mix(q[0], q[1], .5), mix(q[2], q[3], .5), .5), mix(pts[i], pts[i + 1], .5)
                self.face(q if dot(area(q), sub(c, m)) >= 0 else q[::-1], mat, col)

    def ribbon(self, pts, normals, width, mat='trim', col=BLACK):
        """a flat strip along points on the body: shut lines"""
        rows = [[], []]
        for i, (p, n) in enumerate(zip(pts, normals)):
            d = unit(cross(unit(sub(pts[min(i + 1, len(pts) - 1)], pts[max(i - 1, 0)])), n))
            for k in (0, 1): rows[k].append(add(p, d, (k - .5) * width))
        s = [area((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i])) for i in range(len(pts) - 1)]
        flip = sum(dot(a, n) for a, n in zip(s, normals)) < 0
        for i in range(len(pts) - 1):
            q = (rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i])
            self.face(q[::-1] if flip else q, mat, col)


def area(q):
    """a polygon's normal, as long as twice its area"""
    s = (0, 0, 0)
    for i in range(1, len(q) - 1): s = add(s, cross(sub(q[i], q[0]), sub(q[i + 1], q[0])))
    return s


# ---------------------------------------------------------------- a vehicle

class Vehicle:
    def __init__(self, kind, level):
        self.kind, self.level, self.s, self.m = kind, level, SPECS[kind], Mesh()
        s = self.s
        self.belt, self.side, self.nose, self.tail = curve(s['belt']), curve(s['side']), curve(FRONT), curve(REAR)
        self.R, self.A = s['wheel'], s['wheel'] + .065
        self.corner = .84  # where the side turns into the nose and the tail, as a share of the half width
        self.build()

    # the skin
    def phi(self, z):
        b = min(1, abs(z) / (self.s['L'] / 2))
        return math.copysign(math.asin(b ** (self.s['n'] / 2)), z)

    def phi_x(self, a, end): return end * math.acos(min(1, a) ** (self.s['n'] / 2))

    def wrap(self, phi, y, off=0.0):
        if off:
            e = 1e-3
            q = max(-math.pi / 2 + 2 * e, min(math.pi / 2 - 2 * e, phi)) if abs(phi) <= math.pi / 2 else phi
            du, dv = sub(self.wrap(q + e, y), self.wrap(q - e, y)), sub(self.wrap(q, y + e), self.wrap(q, y - e))
            n = unit(cross(dv, du))
            p = self.wrap(phi, y)
            if dot(n, (p[0], 0, p[2])) < 0: n = (-n[0], -n[1], -n[2])
            return add(p, n, off)
        s = self.s
        # beyond the middle of the nose or tail the other side carries on
        mirror = 1
        if phi > math.pi / 2: phi, mirror = math.pi - phi, -1
        elif phi < -math.pi / 2: phi, mirror = -math.pi - phi, -1
        a, b = max(0, math.cos(phi)) ** (2 / s['n']), abs(math.sin(phi)) ** (2 / s['n']) * (1 if phi >= 0 else -1)
        z0 = b * s['L'] / 2
        t = (y - s['sill']) / (self.belt(z0) - s['sill'])
        x = a * (s['hw'] * self.side(t) * (1 - .035 * abs(b) ** 4) + (self.flare(z0, y) if a > .8 else 0))
        return (mirror * x, y, z0 * (self.nose(t) if b > 0 else self.tail(t)))

    def normal(self, phi, y): return unit(sub(self.wrap(phi, y, 1.0), self.wrap(phi, y)))

    def flare(self, z, y):
        """the arches stand out a little"""
        d = min(abs(math.hypot(z - a, max(0, y - self.R)) - self.A) for a in self.s['axles'])
        return .012 * math.exp(-(d / .05) ** 2)

    def foot(self, phi):
        """the skin's lower edge: the sill, and the arches over the wheels"""
        z = math.copysign(abs(math.sin(phi)) ** (2 / self.s['n']), phi) * self.s['L'] / 2
        for a in self.s['axles']:
            if abs(z - a) < self.A: return self.R + math.sqrt(self.A ** 2 - (z - a) ** 2)
        return self.s['sill']

    def stations(self):
        """phi from the middle of the tail to the middle of the nose: close together round the arches and corners"""
        s, l = self.s, self.level
        arch, step, ends = [(12, .3, [0, .18, .36, .54, .7, .84, .93]), (6, .8, [0, .42, .84]), (4, 2.0, [0, .84])][l]
        z = [s['cowl'], s['deck']]
        for a in s['axles']:
            z += [a + self.A * 1.0002, a - self.A * 1.0002]
            z += [a + self.A * .9998 * math.cos(t) for t in spread(0, math.pi, arch)]
        edge = (1 - self.corner ** s['n']) ** (1 / s['n']) * s['L'] / 2
        z = sorted(v for v in z + [-edge, edge] if abs(v) <= edge)
        z = refine([v for i, v in enumerate(z) if not i or v - z[i - 1] > 1e-5], step)
        out = [self.phi(v) for v in z]
        inner = [self.phi_x(a, 1) for a in ends if a < self.corner]
        return sorted([-p for p in inner] + out + inner)

    def body(self):
        l, m, s = self.level, self.m, self.s
        self.st = self.stations()
        rows = [[0, .1, .26, .44, .6, .72, .86, .94, 1], [0, .3, .62, .84, 1], [0, .6, 1]][l]
        for k in (1, -1):
            sheet = []
            for v in rows:
                row = []
                for p in self.st:
                    f, top = self.foot(p), self.belt(self.z(p))
                    x, y, z = self.wrap(p, lerp(f, top, v))
                    row.append((k * x, y, z))
                sheet.append(row)
            m.grid(sheet, 'paint', away=(0, .5, 0))
            # its lower edge turns in, so the metal has a thickness; the arches' lip is the same strip
            if l < 2:
                m.grid([sheet[0], [(x - math.copysign(.03, x) if abs(x) > .03 else x, y + (.004 if y < s['sill'] + .01 else 0), z * .99) for x, y, z in sheet[0]]], 'trim', PLASTIC, along=(0, -1, 0))
        # what is under it: a dark floor, and a well over each wheel
        w, h = s['hw'] * .9, s['sill'] + .03
        m.grid([[(-w, h, z), (w, h, z)] for z in (-s['L'] / 2 * .96, s['L'] / 2 * .96)], 'trim', BLACK, along=(0, -1, 0))
        if l < 2:
            for a in s['axles']:
                for k in (1, -1):
                    arc = [(self.R + (self.A + .01) * math.sin(t), a + (self.A + .01) * math.cos(t)) for t in spread(0, math.pi, 8 if l == 0 else 5)]
                    m.grid([[(k * x, y, z) for y, z in arc] for x in (s['hw'] - .02, s['hw'] - .34)], 'trim', BLACK, toward=(k * s['hw'], self.R, a))
                    m.face([(k * (s['hw'] - .34), y, z) for y, z in (arc if k < 0 else arc[::-1])], 'trim', BLACK)

        else:
            for a in s['axles']: m.box((0, (s['sill'] + self.R + self.A) / 2 + .02, a), (2 * s['hw'] - .4, self.R + self.A - s['sill'], 2 * self.A), 'trim', BLACK)

    def z(self, phi): return math.copysign(abs(math.sin(phi)) ** (2 / self.s['n']), phi) * self.s['L'] / 2
    def top(self, phi): return self.wrap(phi, self.belt(self.z(phi)))

    def base(self, end, u):
        """the edge between the cab's glass and the bonnet (end 1) or the boot (-1); u from -1 to 1 across the whole body"""
        s, k = self.s, 0 if end > 0 else 1
        z0 = s['cowl'] if end > 0 else s['deck']
        x, y, _ = self.top(self.phi(z0))
        z = self.top(self.phi(z0))[2]
        return (u * x, y + s['crown'][k] * (1 - u * u), z + end * s['bow'][k] * (1 - u * u))

    def lid(self, end, u, v):
        """the bonnet or the boot: v from the cab (0) to the nose or tail (1), a patch between its four edges"""
        z0, zc = self.s['cowl'] if end > 0 else self.s['deck'], end * (1 - self.corner ** self.s['n']) ** (1 / self.s['n']) * self.s['L'] / 2
        def edge(k, v):
            x, y, z = self.top(self.phi(lerp(z0, zc, v)))
            return (k * x, y, z)
        def front(u):
            x, y, z = self.top(self.phi_x(abs(u) * self.corner, end))
            return (math.copysign(x, u), y, z)
        c, f, w = self.base(end, u), front(u), (u + 1) / 2
        a, b = edge(-1, v), edge(1, v)
        q = mix(mix(edge(-1, 0), edge(1, 0), w), mix(front(-1), front(1), w), v)
        p = add(add(mix(c, f, v), mix(a, b, w)), q, -1)
        rise = (self.s['hood'] if end > 0 else self.s['hood'] * .4) * (1 - u * u) * math.sin(math.pi * v)
        fold = .01 * math.exp(-((abs(u) - .62) / .09) ** 2) * math.sin(math.pi * v) if end > 0 and self.level == 0 else 0
        return (p[0], p[1] + rise + fold, p[2])

    def lids(self):
        s, m, l = self.s, self.m, self.level
        zc = (1 - self.corner ** s['n']) ** (1 / s['n']) * s['L'] / 2
        us = [-1, -.85, -.68, -.62, -.56, -.36, 0, .36, .56, .62, .68, .85, 1] if l == 0 else [-1, -.5, 0, .5, 1] if l == 1 else [-1, 0, 1]
        # across, at the nose, where the skin's own points are, so the two meet point to point
        ends = sorted({round(self.wrap(p, .5)[0] and (abs(math.cos(p)) ** (2 / s['n'])) / self.corner, 6) for p in self.st if self.z(p) >= zc - 1e-6})
        us = sorted({u for e in ends for u in (-min(1, e), min(1, e))} | (set(us) if l == 0 else set()))
        for end in ((1,) if 'bed' in s else (1, -1)):
            z0 = s['cowl'] if end > 0 else s['deck']
            vs = sorted({round((self.z(p) - z0) / (end * zc - z0), 6) for p in self.st if (self.z(p) - z0) * end >= -1e-6 and abs(self.z(p)) <= zc + 1e-6})
            m.grid([[self.lid(end, u, v) for u in us] for v in vs], 'paint', along=(0, 1, 0))
            if l == 0 and vs[-1] - vs[0] > .5 and abs(end * zc - z0) > .4:
                for k in (-1, 1): self.on_lid(end, [(k * .93, v) for v in spread(.03, .97, 10)])
                self.on_lid(end, [(u, .965) for u in spread(-.93, .93, 12)])

    def on_lid(self, end, uv):
        pts, ns = [], []
        for u, v in uv:
            p, a, b = self.lid(end, u, v), self.lid(end, min(1, u + .01), v), self.lid(end, u, min(1, v + .01))
            n = unit(cross(sub(b, p), sub(a, p)))
            if n[1] < 0: n = (-n[0], -n[1], -n[2])
            pts.append(add(p, n, .0025))
            ns.append(n)
        self.m.ribbon(pts, ns, .006)

    # the cab
    def rail(self, t):
        """the roof's edge, from the back (0) to the front (1)"""
        x, y, arc = self.s['rail']
        f, r = self.s['header']
        return (x * (1 - .05 * (2 * t - 1) ** 2), y + arc * (1 - (2 * t - 1) ** 2), lerp(r, f, t))

    def shoulder(self, end):
        """how far across `base` the glass begins, inside the body's edge"""
        x = self.top(self.phi(self.s['cowl' if end > 0 else 'deck']))[0]
        return (x - self.s['shoulder']) / x

    def flank(self, k, t, v):
        """the cab's side: t from the back to the front, v from the belt to the roof's edge"""
        a, b = self.base(-1, self.shoulder(-1)), self.base(1, self.shoulder(1))
        z = lerp(a[2], b[2], t)
        x, y, _ = self.top(self.phi(lerp(self.s['deck'], self.s['cowl'], t)))
        ends = (lerp(a[0] - (self.top(self.phi(self.s['deck']))[0] - self.s['shoulder']), b[0] - (self.top(self.phi(self.s['cowl']))[0] - self.s['shoulder']), t),
                lerp(a[1] - self.top(self.phi(self.s['deck']))[1], b[1] - self.top(self.phi(self.s['cowl']))[1], t))
        low, high = (x - self.s['shoulder'] + ends[0], y + ends[1], z), self.rail(t)
        p = mix(low, high, v)
        return (k * (p[0] + .018 * math.sin(math.pi * v)), p[1], p[2])

    def roof(self, u, t):
        x, y, z = self.rail(t)
        bow = lerp(-.07 if self.kind != 'van' else -.02, .1, t)
        return (u * x, y + self.s['roof'] * (1 - u * u), z + bow * (1 - u * u))

    def screen(self, end, u, v):
        """the windscreen (end 1) or the back window (-1): v from its foot to the roof"""
        a, b = self.base(end, u * self.shoulder(end)), self.roof(u, 1 if end > 0 else 0)
        p = mix(a, b, v)
        k = math.sin(math.pi * v)
        return (p[0] + u * .018 * k, p[1] + .012 * k * (1 - u * u), p[2] + end * .02 * k * (1 - u * u))

    def framed(self, at, us, vs, holes, away, step):
        """a panel with windows let into it: the frame, the step in, the pane, and its lining inside"""
        m, l = self.m, self.level
        U = refine(sorted(set(us + [h[0] for h in holes] + [h[1] for h in holes])), step)
        V = refine(sorted(set(vs + [h[2] for h in holes] + [h[3] for h in holes])), .34 if l == 0 else .6)
        within = lambda u, v: any(a - 1e-9 < u < b + 1e-9 and c - 1e-9 < v < d + 1e-9 for a, b, c, d in holes)
        skip = lambda i, j: within((U[j] + U[j + 1]) / 2, (V[i] + V[i + 1]) / 2)

        def sunk(u, v, d):
            e = 1e-3
            n = unit(cross(sub(at(u + e, v), at(u - e, v)), sub(at(u, v + e), at(u, v - e))))
            p = at(u, v)
            if dot(n, sub(p, away)) < 0: n = (-n[0], -n[1], -n[2])
            return add(p, n, -d)
        m.grid([[at(u, v) for u in U] for v in V], 'paint', away=away, skip=skip)
        if l < 2: m.grid([[sunk(u, v, .035) for u in U] for v in V], 'trim', LINING, toward=away, skip=skip)
        for a, b, c, d in holes:
            hu, hv = [u for u in U if a - 1e-9 <= u <= b + 1e-9], [v for v in V if c - 1e-9 <= v <= d + 1e-9]
            if l == 2:
                m.grid([[at(u, v) for u in hu] for v in hv], 'trim', (.018, .024, .028), away=away)
                continue
            m.grid([[sunk(u, v, .007) for u in hu] for v in hv], 'glass', away=away)
            mid = at((a + b) / 2, (c + d) / 2)
            for ring in ([(u, c) for u in hu], [(u, d) for u in hu], [(a, v) for v in hv], [(b, v) for v in hv]):
                m.grid([[sunk(u, v, -.001) for u, v in ring], [sunk(u, v, .036) for u, v in ring]], 'trim', RUBBER, toward=mid)
            if l == 0:
                # the black rubber round it, on the metal
                w = (.011 / max(.2, math.dist(at(a, c), at(b, c))) * (b - a), .011 / max(.2, math.dist(at(a, c), at(a, d))) * (d - c))
                out = [[(a - w[0], c - w[1]), (a, c)], [(b + w[0], c - w[1]), (b, c)], [(b + w[0], d + w[1]), (b, d)], [(a - w[0], d + w[1]), (a, d)]]
                for (o0, i0), (o1, i1) in zip(out, out[1:] + out[:1]):
                    n = 4
                    m.grid([[sunk(lerp(o0[0], o1[0], q), lerp(o0[1], o1[1], q), -.002) for q in spread(0, 1, n)], [sunk(lerp(i0[0], i1[0], q), lerp(i0[1], i1[1], q), -.002) for q in spread(0, 1, n)]], 'trim', RUBBER, away=away)

    def cab(self):
        s, m, l = self.s, self.m, self.level
        inside = (0, 1.1, (s['header'][0] + s['header'][1]) / 2)
        step = (.12, .25, .5)[l]
        for k in (1, -1):
            zs = [self.z(p) for p in self.st if s['deck'] - 1e-6 <= self.z(p) <= s['cowl'] + 1e-6]
            ts = [(z - s['deck']) / (s['cowl'] - s['deck']) for z in zs]
            holes = [(a, b, .05, .9) for a, b in s['windows']]
            self.framed(lambda t, v: self.flank(k, t, v), [0, 1], [0, 1], holes, inside, step)
            # the shoulder between the glass and the body's edge
            m.grid([[tuple((k * self.top(self.phi(z))[0], *self.top(self.phi(z))[1:])) for z in zs], [self.flank(k, t, 0) for t in ts]], 'paint', along=(k * .2, 1, 0))
        us = [-1, 0, 1]
        self.framed(lambda u, v: self.screen(1, u, v), us, [0, 1], [(-.94, .94, .05, .93)], inside, step * 1.6)
        back = [(-.9, -.06, .08, .86), (.06, .9, .08, .86)] if self.kind == 'van' else [(-.88, .88, .1, .9)]
        self.framed(lambda u, v: self.screen(-1, u, v), us, [0, 1], back, inside, step * 1.6)
        nu, nt = ((10, 6), (6, 3), (2, 1))[l]
        m.grid([[self.roof(u, t) for u in spread(-1, 1, nu)] for t in spread(0, 1, nt)], 'paint', along=(0, 1, 0))
        if l < 2: m.grid([[add(self.roof(u * .98, t), (0, -.035, 0)) for u in spread(-1, 1, 4)] for t in spread(0, 1, 2)], 'trim', LINING, along=(0, -1, 0))

    def bed(self):
        """the pickup's open back: a rail round it, lined walls and a ribbed floor"""
        s, m, l = self.s, self.m, self.level
        st = [p for p in self.st if self.z(p) <= s['deck'] + 1e-6]
        ring = [self.top(p) for p in st]
        inner = [(max(0, x - .075), y, max(z + .075, -s['L'] / 2 + .1)) for x, y, z in ring]
        for k in (1, -1):
            o, i = [(k * x, y, z) for x, y, z in ring], [(k * x, y, z) for x, y, z in inner]
            m.grid([o, i], 'paint', along=(0, 1, 0))
            m.grid([i, [(x, s['bed'], z) for x, y, z in i]], 'paint', (.8, .8, .8), toward=(0, .9, (s['deck'] - s['L'] / 2) / 2))
        w, z0, z1 = max(p[0] for p in inner), -s['L'] / 2 + .09, s['deck']
        m.grid([[(-w, s['bed'], z), (w, s['bed'], z)] for z in (z0, z1)], 'trim', PLASTIC, along=(0, 1, 0))
        m.grid([[(-w, y, z1), (w, y, z1)] for y in (s['bed'], self.belt(z1) + .002)], 'paint', (.8, .8, .8), along=(0, 0, -1))
        if l == 0:
            for i in range(9): m.box((lerp(-w + .1, w - .1, i / 8), s['bed'] + .008, (z0 + z1) / 2), (.05, .016, z1 - z0 - .1), 'trim', PLASTIC, .006)
            a = s['axles'][0]
            for k in (1, -1): m.box((k * (w - .11), s['bed'] + .1, a), (.22, .22, .86), 'trim', PLASTIC, .05)

    def inside(self):
        s, m, l, kind = self.s, self.m, self.level, self.kind
        if l == 2: return
        zb, zf = (s['deck'] + .12 if self.kind != 'van' else .1), s['cowl'] - .12
        floor, w = s['sill'] + .06, s['hw'] - .13
        for k in (1, -1):
            ts = spread(0, 1, 4)
            rows = [[self.flank(k, t, .03) for t in ts], [(k * w, self.belt(0) - .06, lerp(s['deck'], s['cowl'], t)) for t in ts], [(k * w, floor, lerp(s['deck'], s['cowl'], t)) for t in ts]]
            rows[0] = [(x - k * .036, y, z) for x, y, z in rows[0]]
            m.grid(rows, 'trim', PLASTIC, toward=(0, .8, 0))
        m.grid([[(-w, floor, z), (w, floor, z)] for z in (s['deck'], s['cowl'] + .1)], 'trim', BLACK, along=(0, 1, 0))
        for z, d in ((s['cowl'] + .02, -1), (zb if self.kind == 'van' else s['deck'] + .02, 1)):
            m.grid([[(-w, y, z), (w, y, z)] for y in (floor, self.belt(z) if self.kind != 'van' or d < 0 else s['rail'][1])], 'trim', PLASTIC if d < 0 or self.kind != 'van' else GREY, along=(0, 0, d))
        r = .05 if l == 0 else 0
        dash = self.belt(s['cowl']) - .03
        m.box((0, dash - .11, s['cowl'] - (.02 if kind != 'van' else .14)), (w * 1.96, .22, .42 if kind != 'van' else .34), 'trim', BLACK, .05)
        if self.kind in ('car', 'hatch'): m.box((0, self.belt(s['deck']) - .03, s['deck'] + .2), (w * 1.96, .05, .42), 'trim', BLACK, 0)
        # seats: a row by the doors, and a bench behind in the cars
        front = s['header'][0] - (.36 if self.kind in ('car', 'hatch') else .2)
        y = floor + .16
        def seat(x, z, wide):
            m.box((x, y, z + .02), (wide, .17, .52), 'trim', CLOTH, r)
            m.box((x, y + .36, z - .27), (wide * .96, .62, .13), 'trim', CLOTH, r, tilt=.24)
            if l == 0: m.box((x, y + .74, z - .37), (.25, .17, .09), 'trim', CLOTH, .035, tilt=.2)
        for x in (-.38, .38): seat(x, front, .5)
        if self.kind in ('car', 'hatch'):
            seat(0, front - .8, w * 1.7)
            if l == 0:
                for x in (-.4, .4): m.box((x, y + (.7 if kind == 'hatch' else .62), front - 1.12), (.24, .12, .08), 'trim', CLOTH, .03, tilt=.2)
        if l == 0:
            c, lean, R = (.38, dash + .04, front + .5), .42, .185
            hoop = [(c[0] + R * math.cos(a), c[1] + R * math.sin(a) * math.cos(lean), c[2] + R * math.sin(a) * math.sin(lean)) for a in spread(0, 2 * math.pi, 18)]
            m.tube(hoop, .014, 5, 'trim', BLACK)
            m.box(c, (.34, .06, .03), 'trim', BLACK, .012, tilt=-lean)
            m.tube([c, (c[0], c[1] - .1, c[2] + .28)], .03, 6, 'trim', BLACK)
            m.box((0, floor + .16, front + .1), (.2, .24, .8), 'trim', BLACK, .04)

    def wheels(self):
        s, m, l, R, W = self.s, self.m, self.level, self.R, self.s['tyre']
        seg = (24, 12, 8)[l]
        for a in s['axles']:
            for k in (1, -1):
                c = (k * (s['hw'] - W - .012), R, a)  # the wheel's inner face; o runs outward from it
                if l == 2:
                    m.lathe(c, k, [(0, W), (R * .62, W), (R, W * .92), (R, 0)], seg, 'trim', RUBBER)
                    m.lathe(c, k, [(0, W + .004), (R * .6, W + .004)], seg, 'metal', GREY)
                    continue
                rim = R * .66
                m.lathe(c, k, [(rim, W * .93), (rim * 1.04, W), (R * .9, W * 1.0), (R * .975, W * .93), (R, W * .78), (R, W * .22), (R * .96, .01), (rim, 0)], seg, 'trim', RUBBER)
                if s['spokes'] and l == 0:
                    m.lathe(c, k, [(rim * .9, W * .5), (rim * .93, W * .88), (rim * 1.01, W * .94)], seg, 'metal', STEEL)
                    m.lathe(c, k, [(0, W * .45), (rim * .92, W * .45)], seg, 'trim', BLACK)
                    m.lathe(c, k, [(.05, W * .5), (rim * .72, W * .5)], 18, 'metal', GREY)
                    for i in range(s['spokes']):
                        t = 2 * math.pi * i / s['spokes'] + .3
                        def at(r, side, o): return (c[0] + k * o, c[1] + r * math.cos(t) - side * math.sin(t), c[2] + r * math.sin(t) + side * math.cos(t))
                        wd = 2.1 * rim / s['spokes'] * .36
                        top = [at(.03, -wd * .8, W * .84), at(.03, wd * .8, W * .84), at(rim * .95, wd * .62, W * .9), at(rim * .95, -wd * .62, W * .9)]
                        low = [at(.03, -wd, W * .62), at(.03, wd, W * .62), at(rim * .95, wd * .8, W * .66), at(rim * .95, -wd * .8, W * .66)]
                        m.face(top if dot(area(top), (k, 0, 0)) > 0 else top[::-1], 'metal', STEEL)
                        mid = tuple(sum(p[q] for p in top + low) / 8 for q in range(3))
                        for i0, i1 in ((0, 3), (1, 2)):
                            q = [top[i0], top[i1], low[i1], low[i0]]
                            g = tuple(sum(p[j] for p in q) / 4 for j in range(3))
                            m.face(q if dot(area(q), sub(g, mid)) > 0 else q[::-1], 'metal', STEEL)
                    m.lathe(c, k, [(0, W * .9), (.045, W * .9), (.055, W * .8)], 12, 'metal', GREY)
                else:
                    # a pressed steel wheel (the van's), and every wheel from across the street
                    m.lathe(c, k, [(0, W * .84), (rim * .3, W * .84), (rim * .5, W * .62), (rim * .8, W * .7), (rim * .92, W * .9), (rim * 1.01, W * .94)], seg, 'metal', STEEL if s['spokes'] else GREY)
                    if l == 0:
                        for i in range(8):
                            t = 2 * math.pi * (i + .5) / 8
                            m.box((c[0] + k * W * .665, c[1] + rim * .66 * math.cos(t), c[2] + rim * .66 * math.sin(t)), (.012, .045, .045), 'trim', BLACK, .005)

    # what lies on the skin
    def even(self, p0, p1, step):
        """phi from p0 to p1 in even steps along the skin: phi itself crowds at the corners and leaps across the nose"""
        fine = spread(p0, p1, 400)
        at = [self.wrap(p, self.s['sill'] + .3) for p in fine]
        run = [0.0]
        for a, b in zip(at, at[1:]): run.append(run[-1] + math.dist(a, b))
        n, out, i = max(1, math.ceil(run[-1] / step - 1e-6)), [p0], 0
        for k in range(1, n):
            while run[i + 1] < run[-1] * k / n: i += 1
            out.append(lerp(fine[i], fine[i + 1], (run[-1] * k / n - run[i]) / ((run[i + 1] - run[i]) or 1)))
        return out + [p1]

    def patch(self, p0, p1, y0, y1, off, mat, col, nv=2, step=None):
        """a plate laid on the body from phi p0 to p1, its edges turned down to it. y0, y1: numbers"""
        l = self.level
        off += (0, .012, .03)[l]  # (the coarser skins' flats stand out past the true curve)
        P, Y = self.even(p0, p1, step or (.09, .22, .5)[l]), spread(y0, y1, nv if l == 0 else 1)
        sheet = [[self.wrap(p, y, off) for p in P] for y in Y]
        self.m.grid(sheet, mat, col, away=(0, .6, 0))
        if l == 0 and off > .002:
            for ring in ([(p, y0) for p in P], [(p, y1) for p in P], [(p0, y) for y in Y], [(p1, y) for y in Y]):
                mid = self.wrap((p0 + p1) / 2, (y0 + y1) / 2, off)
                self.m.grid([[self.wrap(p, y, off) for p, y in ring], [self.wrap(p, y, -.003) for p, y in ring]], mat, col, away=mid)

    def line(self, pts, width=.006):
        pts = [q for q in pts]
        self.m.ribbon([self.wrap(p, y, .0025) for p, y in pts], [self.normal(p, y) for p, y in pts], width)

    def nose_x(self, x, end): return self.phi_x(min(1, abs(x) / self.s['hw']), end)
    def across(self, x0, x1, end):
        """phi at both ends of a stretch across the nose or tail, by x; past the middle the other side carries on"""
        f = lambda x: self.nose_x(x, end) if x >= 0 else end * math.pi - self.nose_x(x, end)
        return f(x0), f(x1)

    def details(self):
        s, m, l, kind = self.s, self.m, self.level, self.kind
        (h0, h1), (t0, t1) = s['lamps']
        big = kind in ('pickup', 'van')
        for k in (1, -1):
            # lamps wrap round the corners: a bright bowl with two round lamps in a dark housing, amber at its end
            side = lambda p: p if k > 0 else math.copysign(math.pi, p) - p
            a, b = side(self.phi(s['L'] / 2 - .26)), self.across(k * s['hw'] * (.56 if not big else .64), 0, 1)[0]
            if l < 2:
                fine = .04 if l == 0 else .1
                self.patch(a, b, h0 - .01, h1 + .01, .006, 'trim', BLACK, step=fine)
                P = self.even(a, b, .02)
                self.patch(P[len(P) // 4], P[-2], h0 + .008, h1 - .008, .01, 'metal', (.42, .43, .43), step=fine)
                self.patch(P[1], P[len(P) // 4 - 1], h0 + .008, h1 - .008, .011, 'trim', AMBER, step=fine)
                if l == 0:
                    for q in (.5, .8):
                        c, r = self.wrap(P[int(len(P) * q)], (h0 + h1) / 2, .012), (h1 - h0) * .39
                        ring = [(c[0] + r * math.cos(t), c[1] + r * math.sin(t), c[2] + .012) for t in spread(0, 2 * math.pi, 14)[:-1]]
                        m.tube([(c[0], c[1], c[2] - .03), (c[0], c[1], c[2] + .012)], r, 14, 'metal', STEEL)
                        m.face(ring, 'metal', (.92, .92, .88))
            else: self.patch(a, b, h0, h1, .004, 'metal', CLEAR, step=.12)
            a, b = side(self.phi(-s['L'] / 2 + .2)), self.across(k * s['hw'] * (.62 if not big else .86), 0, -1)[0]
            self.patch(a, b, t0, t1, .01, 'trim', RED, step=(.04, .1, .12)[l])
            if l == 0:
                P = self.even(a, b, .02)
                self.patch(P[len(P) // 2], P[-3], lerp(t0, t1, .1), lerp(t0, t1, .34), .014, 'trim', CREAM, nv=1)
        # between the headlamps a dark grille with bars, and an air intake under the bumper
        w = s['hw'] * (.48 if not big else .57)
        a, b = self.across(w, -w, 1)
        self.patch(a, b, h0 + .01, h1 - .015, .003, 'trim', BLACK)
        if l == 0:
            for i in range(4): self.patch(*self.across(w * .96, -w * .96, 1), lerp(h0 + .02, h1 - .03, i / 3) - .005, lerp(h0 + .02, h1 - .03, i / 3) + .005, .012, 'trim', PLASTIC if not big else GREY, nv=1)
        if l < 2:
            low = s['sill'] + .035
            self.patch(*self.across(s['hw'] * .62, -s['hw'] * .62, 1), low, low + .085, .003, 'trim', BLACK)
            # bumpers: one dark band on the working vehicles, a slim strip on the cars
            y0, y1 = (s['sill'] + .1, h0 - .06) if big else (s['sill'] + .15, s['sill'] + .18)
            for end in (1, -1):
                # from one wheel arch round to the other
                r0 = self.phi(s['axles'][1 if end > 0 else 0] + end * (self.A + .015))
                r1 = end * math.pi - r0
                self.patch(r0, r1, y0, min(y1, t0 - .05) if end < 0 else y1, .014 if big else .006, 'trim', PLASTIC, nv=1)
            for end, y in ((1, s['sill'] + .17), (-1, (s['sill'] + .3 if big else t0 - .11))):
                # a blank plate: no letters, no country
                z = self.wrap(end * math.pi / 2, y)[2]
                m.box((0, y, z + end * .022), (.5, .115, .012), 'trim', CREAM, .004 if l == 0 else 0)
        for k in (1, -1):
            root = self.flank(k, s['windows'][-1][1] - .03, .06)
            c = add(root, (k * .1, .045, -.02))
            if l == 2: continue
            m.box(c, (.17, .125, .085), 'paint', WHITE, .035 if l == 0 else .02, yaw=k * .16)
            m.box(add(c, (0, 0, -.043)), (.145, .1, .008), 'metal', (.75, .78, .8), 0, yaw=k * .16)
            if l == 0: m.tube([add(root, (-k * .02, .0, 0)), add(c, (-k * .06, -.02, .01))], .017, 6, 'trim', BLACK)
        if l: return
        # shut lines round the doors, handles, the fuel flap, the sills
        for k in (1, -1):
            mir = (lambda p: p) if k > 0 else (lambda p: (math.pi - p) if p >= 0 else (-math.pi - p))
            for z in s['doors']:
                p = self.phi(z)
                y0 = max(self.foot(p), s['sill']) + .05
                self.line([(mir(p), y) for y in spread(y0, self.belt(z) - .004, 9)])
            for z0, z1 in zip(s['doors'], s['doors'][1:]):
                q = [mir(self.phi(z)) for z in spread(z0, z1, 12)]
                self.line([(p, max(s['sill'] + .05, self.foot(self.phi(lerp(z0, z1, i / 12))) + .02)) for i, p in enumerate(q)])
                z = z0 + .13
                p = self.wrap(self.phi(z), self.belt(z) - .12, .022)
                m.box((k * p[0], p[1], p[2]), (.018, .026, .17), 'paint', WHITE, .008)
                p = self.wrap(self.phi(z), self.belt(z) - .12, .002)
                m.box((k * p[0], p[1], p[2]), (.012, .05, .12), 'trim', BLACK, .005)
        z = s['axles'][0] + (.12 if not big else .62)
        flap = [(self.phi(z + .075 * math.cos(t)), self.belt(z) - (.15 if kind != 'van' else .32) + .075 * math.sin(t)) for t in spread(0, 2 * math.pi, 16)]
        self.line([(math.pi - p if p >= 0 else -math.pi - p, y) for p, y in flap], .004)
        # the tray at the foot of the windscreen, with its wipers
        tray = [[add(self.base(1, u * .97), (0, .006 + q * .004, (.045 - q * .09))) for u in spread(-1, 1, 12)] for q in (0, 1)]
        m.grid(tray, 'trim', BLACK, along=(0, 1, 0))
        for x in (.12, -.58):
            a, b = self.screen(1, x, .045), self.screen(1, x + .52, .1)
            m.tube([add(a, (0, .012, .012)), add(b, (0, .012, .012))], .007, 4, 'trim', BLACK)
        # the tailgate or boot, the exhaust, an aerial
        if big or kind == 'hatch':
            x = s['hw'] * (.8 if kind != 'hatch' else .72)
            for q in (x, -x): self.line([(self.across(q, q, -1)[0], y) for y in spread(t0 - .1 if kind == 'hatch' else s['sill'] + .16, self.belt(-s['L'] / 2) - .01, 6)])
        if kind == 'van': self.line([(-math.pi / 2, y) for y in spread(s['sill'] + .16, 1.08, 6)])
        m.tube([(-.52, s['sill'] + .0, -s['L'] / 2 + .3), (-.52, s['sill'] - .01, -s['L'] / 2 + .02)], .028, 10, 'metal', GREY)
        p = self.roof(.0, .06)
        if kind != 'van': m.tube([p, add(p, (0, .1, -.12))], .004, 4, 'trim', BLACK)
        if big:
            for a in s['axles']:
                for k in (1, -1): m.box((k * (s['hw'] - .14), self.R * .62, a - self.A - .02), (.24, .26, .012), 'trim', RUBBER, 0)
        if kind == 'van':
            # the load door's rail and the ribs pressed into its sides
            for k in (1, -1):
                for i in range(3):
                    z0, z1 = -2.0 + i * .78, -1.36 + i * .78
                    a, b = [(z - s['deck']) / (s['cowl'] - s['deck']) for z in (z0, z1)]
                    for v in (.16, .8):
                        pts = [self.flank(k, t, v) for t in spread(a, b, 5)]
                        m.tube([add(p, (k * .001, 0, 0)) for p in pts], .007, 4, 'paint', WHITE)
                rail = [self.wrap(self.phi(z), .98, .006) for z in spread(-1.7, .2, 8)]
                m.tube([(k * x, y, z) for x, y, z in rail], .012, 4, 'trim', BLACK)

    def build(self):
        self.body()
        self.lids()
        self.cab()
        if 'bed' in self.s: self.bed()
        self.inside()
        self.wheels()
        self.details()


def vehicle(kind, level): return Vehicle(kind, level).m
