# Headless Blender: list the objects of a raw gender FBX (meshes, armature) as JSON.
# usage: blender -b --factory-startup -P fbx_dump.py -- <in.fbx> <out.json>
import bpy, sys, json
fbx, out = sys.argv[sys.argv.index('--') + 1:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.fbx(filepath=fbx, automatic_bone_orientation=False)
objs = []
for o in bpy.data.objects:
    d = {'name': o.name, 'type': o.type, 'parent': o.parent.name if o.parent else None}
    if o.type == 'MESH':
        d['verts'] = len(o.data.vertices); d['groups'] = [g.name for g in o.vertex_groups]
    if o.type == 'ARMATURE':
        d['bones'] = [b.name for b in o.data.bones]
    objs.append(d)
json.dump({'objects': objs}, open(out, 'w'), indent=1)
print('DUMPED', fbx.split('/')[-1], len(objs))
