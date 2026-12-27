# Blender fallback: converts every FBX under argv[-2] into a GLB under argv[-1] (same relative path), armature and
# animations only (no meshes are needed to retarget). Run by ual.mjs only when a pack ships no glTF.
# blender -b --factory-startup -P fbx2glb.py -- <src dir> <out dir>
import bpy, os, sys

src, out = sys.argv[sys.argv.index('--') + 1:][:2]
for dirpath, _, files in os.walk(src):
    for f in sorted(files):
        if not f.lower().endswith('.fbx'):
            continue
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.ops.import_scene.fbx(filepath=os.path.join(dirpath, f), automatic_bone_orientation=False, ignore_leaf_bones=False)
        for o in list(bpy.data.objects):
            if o.type not in ('ARMATURE', 'EMPTY'):
                bpy.data.objects.remove(o, do_unlink=True)
        dest = os.path.join(out, os.path.relpath(dirpath, src), f[:-4] + '.glb')
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=dest, export_format='GLB', export_animations=True, export_animation_mode='ACTIONS',
                                  export_force_sampling=True, export_frame_step=1, export_skins=True, export_def_bones=False)
        print('glb', dest)
