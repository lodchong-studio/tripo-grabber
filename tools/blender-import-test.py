import bpy
import sys

path = sys.argv[sys.argv.index("--") + 1]
before = set(bpy.data.objects)
try:
    r = bpy.ops.import_scene.gltf(filepath=path)
    added = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in added if o.type == "MESH"]
    print("IMPORT_RESULT", r, "objects=%d meshes=%d" % (len(added), len(meshes)))
    for o in meshes[:3]:
        mats = [m.name for m in o.data.materials if m]
        print("  mesh=%s verts=%d polys=%d materials=%s" % (o.name, len(o.data.vertices), len(o.data.polygons), mats))
    imgs = [(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0] > 0]
    print("  images=%s" % (imgs,))
except Exception as e:
    print("IMPORT_FAIL", type(e).__name__, str(e))
