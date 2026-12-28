"""One vehicle, headless: vehicle_shape.py's three levels as smooth meshes with their shading baked in, one GLB, and a
contact sheet to look at. One kind per run, one run at a time; it plays no sound and opens no window.

  blender -b --factory-startup -noaudio -t 6 --python-exit-code 1 -P tools/art/blender/build_vehicle.py -- <kind> <raw dir> [sheet.png]

The GLB (<raw dir>/own/vehicle_<kind>.glb) holds meshes L0, L1 and L2, each with the materials paint, trim, metal and
glass. Colours are vertex colours, linear, with the baked shade in them; paint is white, for the game to tint. The front
faces +z and the wheels stand on y = 0, as the kit's do. `bun src/build.mjs vehicle_<kind>` packs it.
"""
import math, os, sys
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bmesh, bpy
from mathutils import Vector
from vehicle_shape import LEVELS, SPECS, vehicle

args = sys.argv[sys.argv.index('--') + 1:]
kind, raw, sheet = args[0], args[1], args[2] if len(args) > 2 else None
if kind not in SPECS: raise SystemExit(f'no {kind}: {", ".join(SPECS)}')
out = os.path.join(raw, 'own')
os.makedirs(out, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 48
scene.cycles.use_denoising = False
world = scene.world or bpy.data.worlds.new('world')
scene.world = world

LOOK = {'paint': (.28, 0), 'trim': (.62, 0), 'metal': (.32, .85), 'glass': (.05, 0)}  # roughness, metalness
materials = {}
for name, (rough, metal) in LOOK.items():
    m = materials[name] = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value, b.inputs['Metallic'].default_value = rough, metal
    if name == 'glass':
        b.inputs['Base Color'].default_value, b.inputs['Alpha'].default_value = (.02, .03, .035, 1), .35
    else:
        c = m.node_tree.nodes.new('ShaderNodeVertexColor')
        c.layer_name = 'Color'
        m.node_tree.links.new(c.outputs['Color'], b.inputs['Base Color'])

# the game's axes (y up, z forward) to Blender's (z up); the exporter turns them back
def turn(p): return (p[0], -p[2], p[1])


def mesh(level, glass):
    """a level's panes, or everything else in it (they are baked apart: glass would shade the seats)"""
    faces = [f for f in vehicle(kind, level).faces if (f[1] == 'glass') == glass]
    if not faces: return None
    names = [n for n in LOOK if any(f[1] == n for f in faces)]
    bm = bmesh.new()
    colour = bm.loops.layers.float_color.new('Color')
    for pts, mat, col in faces:
        f = bm.faces.new([bm.verts.new(turn(p)) for p in pts])
        f.material_index, f.smooth = names.index(mat), True
        for q in f.loops: q[colour] = (*col, 1)
    # points that meet become one, so light runs smoothly across; each corner keeps its own colour
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-4)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new(f'L{level}{"g" if glass else ""}')
    bm.to_mesh(me)
    bm.free()
    me.set_sharp_from_angle(angle=math.radians(38))
    for n in names: me.materials.append(materials[n])
    o = bpy.data.objects.new(me.name, me)
    scene.collection.objects.link(o)
    return o


def only(*objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]


def shade(o):
    """bakes ambient occlusion, with the ground under it, and multiplies it into the colours"""
    me = o.data
    ao = me.color_attributes.new('AO', 'FLOAT_COLOR', 'CORNER')
    me.color_attributes.active_color = ao
    only(o)
    bpy.ops.object.bake(type='AO', target='VERTEX_COLORS')
    n = len(me.loops)
    a, c = [0.0] * (n * 4), [0.0] * (n * 4)
    me.color_attributes['AO'].data.foreach_get('color', a)
    me.color_attributes['Color'].data.foreach_get('color', c)
    lit = 0
    for i in range(n):
        k = .22 + .78 * min(1, a[i * 4]) ** .9  # (never black: the sky still reaches in)
        lit += a[i * 4]
        for j in range(3): c[i * 4 + j] *= k
    me.color_attributes['Color'].data.foreach_set('color', c)
    me.color_attributes.remove(me.color_attributes['AO'])
    me.color_attributes.active_color = me.color_attributes['Color']
    if not .2 < lit / n < .98: raise SystemExit(f'{o.name}: the baked shade averages {lit / n:.2f}; the bake went wrong')
    return lit / n


ground = bpy.data.meshes.new('ground')
ground.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
ground = bpy.data.objects.new('ground', ground)
scene.collection.objects.link(ground)
world.light_settings.distance = 1.2

levels = []
for level in range(LEVELS):
    body, panes = mesh(level, False), mesh(level, True)
    for o in [q for pair in levels for q in pair] + ([panes] if panes else []): o.hide_render = True
    mean = shade(body)
    levels.append([o for o in (body, panes) if o])
    print(f'{kind} L{level}: {sum(len(o.data.polygons) for o in levels[-1])} triangles, mean shade {mean:.2f}', flush=True)

if sheet:
    # looked at before it is packed: near three-quarter views, the side, and the two far levels
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle, sun.rotation_euler = 3.2, .02, (math.radians(38), math.radians(12), math.radians(150))
    scene.collection.objects.link(sun)
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background') or world.node_tree.nodes.new('ShaderNodeBackground')
    bg.inputs['Color'].default_value, bg.inputs['Strength'].default_value = (.5, .64, .85, 1), .7
    paint = materials['paint'].node_tree
    tint = paint.nodes.new('ShaderNodeVectorMath')
    tint.operation, tint.inputs[1].default_value = 'MULTIPLY', (.05, .16, .25)
    paint.links.new(paint.nodes['Color Attribute'].outputs['Color'] if 'Color Attribute' in paint.nodes else next(n for n in paint.nodes if n.type == 'VERTEX_COLOR').outputs['Color'], tint.inputs[0])
    paint.links.new(tint.outputs['Vector'], paint.nodes['Principled BSDF'].inputs['Base Color'])
    cam = bpy.data.objects.new('camera', bpy.data.cameras.new('camera'))
    scene.collection.objects.link(cam)
    scene.camera, cam.data.lens = cam, 60
    scene.cycles.samples, scene.cycles.use_denoising = 40, True
    W, H = scene.render.resolution_x, scene.render.resolution_y = 800, 480
    scene.render.image_settings.file_format = 'PNG'
    shots = [(0, (5.6, 1.7, 6.4), (0, .65, 0)), (0, (-5.8, 1.9, -6.2), (0, .65, 0)), (0, (9.6, 1.3, 0), (0, .7, 0)), (0, (2.5, 1.5, 4.1), (.25, .75, .9)), (1, (5.6, 1.7, 6.4), (0, .65, 0)), (2, (5.6, 1.7, 6.4), (0, .65, 0))]
    pixels = [0.0] * (W * 2 * H * 3 * 4)
    for i, (level, eye, at) in enumerate(shots):
        for k, objs in enumerate(levels):
            for o in objs: o.hide_render = k != level
        eye, at = Vector(turn(eye)), Vector(turn(at))
        cam.location, cam.rotation_euler = eye, (at - eye).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = f'{sheet}.{i}.png'
        bpy.ops.render.render(write_still=True)
        shot = bpy.data.images.load(scene.render.filepath)
        px, x0, y0 = shot.pixels[:], (i % 2) * W, (2 - i // 2) * H
        for y in range(H): pixels[((y0 + y) * W * 2 + x0) * 4:((y0 + y) * W * 2 + x0 + W) * 4] = px[y * W * 4:(y + 1) * W * 4]
        bpy.data.images.remove(shot)
        os.remove(scene.render.filepath)
    whole = bpy.data.images.new('sheet', W * 2, H * 3)
    whole.pixels = pixels
    whole.filepath_raw, whole.file_format = sheet, 'PNG'
    whole.save()
    print('sheet', sheet, flush=True)

# one mesh per level
for level, objs in enumerate(levels):
    for o in objs: o.hide_render = False
    if len(objs) > 1:
        only(*objs)
        bpy.ops.object.join()
    objs[0].name = objs[0].data.name = f'L{level}'
only(*[objs[0] for objs in levels])
file = os.path.join(out, f'vehicle_{kind}.glb')
bpy.ops.export_scene.gltf(filepath=file, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_animations=False,
                          export_normals=True, export_texcoords=False, export_vertex_color='NAME', export_vertex_color_name='Color', export_all_vertex_colors=False)
print(f'BUILT {file} {os.path.getsize(file) / 1e6:.2f} MB', flush=True)
