# Step 5 (headless Blender): one GLB per trait value from a raw gender FBX and the prepared textures.
# usage: blender -b --factory-startup --python-exit-code 1 -P build_parts.py -- <gender.fbx> <other gender.fbx> <spec_tex.json> <F|M> <out dir>
# Each GLB holds the full raw armature plus that trait's meshes. Parts with source "minted" are left to refit.mjs.
# Parts with "borrow" take the other gender's mesh and move it onto this rig (e.g. the female hockey stick).
import bpy, json, sys, os, re
from mathutils import Matrix
fbx, other_fbx, specf, G, outdir = sys.argv[sys.argv.index('--') + 1:]
os.makedirs(outdir, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, automatic_bone_orientation=False)
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
spec = json.load(open(specf))
key = lambda n: re.sub(r'^(Female[ _]*Fox[ _]*|MaleFox[ _]*)', '', n)
def img(p, color=True):
    im = bpy.data.images.load(p, check_existing=True)
    if not color: im.colorspace_settings.name = 'Non-Color'
    return im
def material(name, out, cat):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes['Principled BSDF']
    b.inputs['Roughness'].default_value = 0.6; b.inputs['Metallic'].default_value = 0.0
    if out.get('base'):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(out['base']); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if out.get('alpha'):
            if cat == 'Eyewear':
                nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
                try: m.surface_render_method = 'BLENDED'
                except Exception: m.blend_method = 'BLEND'
            else:
                gt = nt.nodes.new('ShaderNodeMath'); gt.operation = 'GREATER_THAN'; gt.inputs[1].default_value = 0.5
                nt.links.new(t.outputs['Alpha'], gt.inputs[0]); nt.links.new(gt.outputs[0], b.inputs['Alpha'])
    if out.get('mr'):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(out['mr'], False); sep = nt.nodes.new('ShaderNodeSeparateColor')
        nt.links.new(t.outputs['Color'], sep.inputs['Color']); nt.links.new(sep.outputs['Green'], b.inputs['Roughness']); nt.links.new(sep.outputs['Blue'], b.inputs['Metallic'])
    if out.get('normal'):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(out['normal'], False); nm = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
    if out.get('emissive'):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = img(out['emissive']); nt.links.new(t.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1.0
    return m
def export(slug, objs):
    bpy.ops.object.select_all(action='DESELECT')
    arm.select_set(True)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(filepath=f'{outdir}/{slug}.glb', export_format='GLB', use_selection=True, export_animations=False, export_skins=True,
                              export_morph=False, export_image_format='WEBP', export_image_quality=85, export_yup=True, export_extras=False)
done = 0; errs = []
for slug, e in spec.items():
    if e['g'] != G or e.get('source') == 'minted' or e.get('borrow'): continue
    objs = []
    for p in e['parts']:
        o = bpy.data.objects.get(p['mesh'])
        if not o: errs.append(f"{slug}: no object {p['mesh']}"); continue
        o.data.materials.clear(); o.data.materials.append(material(f"{slug}{'_eye' if p.get('eye') else ''}", p.get('out', {}), e['c']))
        objs.append(o)
    if objs: export(slug, objs); done += 1
borrowed = [(s, e) for s, e in spec.items() if e['g'] == G and e.get('borrow')]
if borrowed:
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=other_fbx, automatic_bone_orientation=False)
    new = [o for o in bpy.data.objects if o not in before]
    oarm = [o for o in new if o.type == 'ARMATURE'][0]
    bones = {key(b.name): b for b in arm.data.bones}
    for slug, e in borrowed:
        objs = []
        for p in e['parts']:
            o = next((x for x in new if x.type == 'MESH' and re.sub(r'\.\d{3}$', '', x.name) == p['mesh']), None)
            if not o: errs.append(f"{slug}: no borrowed object {p['mesh']}"); continue
            # move the mesh from the other rig's bone to the same bone of this rig (dominant vertex group)
            w = {}
            for v in o.data.vertices:
                for g in v.groups: w[g.group] = w.get(g.group, 0) + g.weight
            gname = o.vertex_groups[max(w, key=w.get)].name
            ob, tb = oarm.data.bones[gname], bones[key(gname)]
            src = (oarm.matrix_world @ ob.matrix_local).normalized(); dst = (arm.matrix_world @ tb.matrix_local).normalized()
            o.data.transform(dst @ src.inverted() @ o.matrix_world)
            for vg in o.vertex_groups: vg.name = bones[key(vg.name)].name
            for md in o.modifiers:
                if md.type == 'ARMATURE': md.object = arm
            o.parent = arm; o.matrix_parent_inverse = arm.matrix_world.inverted(); o.matrix_basis = Matrix.Identity(4)
            o.data.materials.clear(); o.data.materials.append(material(slug, p.get('out', {}), e['c']))
            objs.append(o)
        if objs: export(slug, objs); done += 1
print('BUILT', G, done, 'errors', errs)
if errs: sys.exit(1)
