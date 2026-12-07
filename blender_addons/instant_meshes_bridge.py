bl_info = {
    "name": "Retopo Tools (Instant Meshes + Quadriflow)",
    "author": "Tripo Grabber",
    "version": (1, 0, 0),
    "blender": (4, 2, 0),
    "location": "View3D > Sidebar > Retopo",
    "description": "ลดโพลิกอนด้วย Instant Meshes (batch) หรือ Quadriflow ในคลิกเดียว",
    "category": "Mesh",
}

import bpy
import os
import shutil
import subprocess
import tempfile

def _find_default_exe():
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(os.path.dirname(here), "tools", "instant-meshes", "Instant Meshes.exe"),
        shutil.which("Instant Meshes") or "",
        shutil.which("instant-meshes") or "",
    ]
    for c in candidates:
        if c and os.path.isfile(c):
            return c
    return ""


DEFAULT_EXE = _find_default_exe()


def _active_mesh(context):
    obj = context.active_object
    if not obj or obj.type != 'MESH':
        return None
    return obj


def _count_obj_faces(path):
    n = 0
    try:
        with open(path, "r", errors="ignore") as f:
            for line in f:
                if line.startswith("f "):
                    n += 1
    except Exception:
        return 0
    return n


class IM_OT_instant_meshes(bpy.types.Operator):
    """ส่ง mesh ที่เลือกไป Instant Meshes แล้ว import กลับมาเป็น quad mesh"""
    bl_idname = "object.instant_meshes_remesh"
    bl_label = "Instant Meshes (Quad Remesh)"
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        sc = context.scene
        obj = _active_mesh(context)
        if not obj:
            self.report({'ERROR'}, "เลือก mesh ที่ต้องลดโพลิกอนก่อน")
            return {'CANCELLED'}

        exe = bpy.path.abspath(sc.im_exe or DEFAULT_EXE)
        if not os.path.isfile(exe):
            self.report({'ERROR'}, "ไม่พบ Instant Meshes ที่: %s" % exe)
            return {'CANCELLED'}

        tmp = tempfile.mkdtemp(prefix="im_")
        src = os.path.join(tmp, "in.obj")
        dst = os.path.join(tmp, "out.obj")

        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        context.view_layer.objects.active = obj

        try:
            bpy.ops.wm.obj_export(
                filepath=src,
                export_selected_objects=True,
                apply_modifiers=True,
                export_materials=False,
                export_uv=False,
                export_normals=False,
            )
        except Exception as e:
            shutil.rmtree(tmp, ignore_errors=True)
            self.report({'ERROR'}, "export OBJ ไม่สำเร็จ: %s" % e)
            return {'CANCELLED'}

        cmd = [
            exe, src,
            "-o", dst,
            "-f", str(sc.im_faces),
            "-t", str(sc.im_threads),
            "-c", str(sc.im_crease),
            "-S", str(sc.im_smooth),
        ]
        if sc.im_deterministic:
            cmd.append("-d")
        if sc.im_boundaries:
            cmd.append("-b")

        def run(face_arg):
            cmd_local = list(cmd)
            cmd_local[cmd_local.index("-f") + 1] = str(face_arg)
            try:
                res = subprocess.run(cmd_local, capture_output=True, text=True, timeout=3600)
            except Exception as e:
                return 0, str(e)
            if not os.path.isfile(dst) or os.path.getsize(dst) == 0:
                return 0, (res.stderr or res.stdout or "")[-400:]
            return _count_obj_faces(dst), ""

        # IM ให้ผลจริงมากกว่าค่าที่ขอ ~3.5-4.5 เท่า -> คาลิเบรตอีกรอบ
        target = max(50, int(sc.im_faces))
        actual, err = run(target)
        if err:
            shutil.rmtree(tmp, ignore_errors=True)
            self.report({'ERROR'}, "Instant Meshes ไม่ได้ผลลัพธ์: %s" % err)
            return {'CANCELLED'}

        if actual and abs(actual - target) / float(target) > 0.15:
            corrected = max(50, int(round(target * target / float(actual))))
            actual2, err2 = run(corrected)
            if not err2:
                actual = actual2

        before = set(bpy.data.objects)
        try:
            bpy.ops.wm.obj_import(filepath=dst)
        except Exception as e:
            shutil.rmtree(tmp, ignore_errors=True)
            self.report({'ERROR'}, "import ผลลัพธ์ไม่สำเร็จ: %s" % e)
            return {'CANCELLED'}

        new_objs = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
        shutil.rmtree(tmp, ignore_errors=True)

        if not new_objs:
            self.report({'ERROR'}, "ไม่พบ mesh ใหม่หลัง import")
            return {'CANCELLED'}

        for o in new_objs:
            o.name = obj.name + "_quad"
            o.matrix_world = obj.matrix_world

        if sc.im_replace:
            obj.hide_set(True)
            obj.hide_render = True

        total = sum(len(o.data.polygons) for o in new_objs)
        self.report({'INFO'}, "Instant Meshes เสร็จ: %d faces" % total)
        return {'FINISHED'}


class IM_OT_quadriflow(bpy.types.Operator):
    """Quadriflow remesh (built-in) ด้วยจำนวนหน้าที่ตั้งไว้"""
    bl_idname = "object.quick_quadriflow"
    bl_label = "Quadriflow Remesh"
    bl_options = {'REGISTER', 'UNDO'}

    def execute(self, context):
        sc = context.scene
        obj = _active_mesh(context)
        if not obj:
            self.report({'ERROR'}, "เลือก mesh ก่อน")
            return {'CANCELLED'}

        bpy.ops.object.select_all(action='DESELECT')
        obj.select_set(True)
        context.view_layer.objects.active = obj

        try:
            bpy.ops.object.quadriflow_remesh(
                use_mesh_symmetry=False,
                use_preserve_sharp=sc.qf_preserve_sharp,
                use_preserve_boundary=sc.qf_preserve_boundary,
                preserve_attributes=True,
                smooth_normals=True,
                mode='FACES',
                target_faces=sc.qf_faces,
            )
        except Exception as e:
            self.report({'ERROR'}, "Quadriflow ล้มเหลว: %s" % e)
            return {'CANCELLED'}

        self.report({'INFO'}, "Quadriflow เสร็จ: %d faces" % len(obj.data.polygons))
        return {'FINISHED'}


class IM_PT_panel(bpy.types.Panel):
    bl_label = "Retopo Tools"
    bl_idname = "IM_PT_retopo"
    bl_space_type = 'VIEW_3D'
    bl_region_type = 'UI'
    bl_category = "Retopo"

    def draw(self, context):
        sc = context.scene
        layout = self.layout

        box = layout.box()
        box.label(text="Instant Meshes", icon='MESH_GRID')
        box.prop(sc, "im_exe")
        row = box.row(align=True)
        row.prop(sc, "im_faces")
        row.prop(sc, "im_threads")
        row = box.row(align=True)
        row.prop(sc, "im_crease")
        row.prop(sc, "im_smooth")
        row = box.row()
        row.prop(sc, "im_deterministic")
        row.prop(sc, "im_boundaries")
        box.prop(sc, "im_replace")
        box.operator("object.instant_meshes_remesh", icon='MOD_REMESH')
        box.label(text="ตั้ง Faces ตามที่ต้องการ (คาลิเบรตอัตโนมัติ)", icon='INFO')

        box = layout.box()
        box.label(text="Quadriflow (built-in)", icon='MOD_QUADRIFLOW')
        box.prop(sc, "qf_faces")
        row = box.row()
        row.prop(sc, "qf_preserve_sharp")
        row.prop(sc, "qf_preserve_boundary")
        box.operator("object.quick_quadriflow", icon='MOD_REMESH')

        layout.label(text="Tip: Merge by Distance ก่อน", icon='INFO')


def _menu(self, context):
    self.layout.separator()
    self.layout.operator("object.instant_meshes_remesh", icon='MOD_REMESH')
    self.layout.operator("object.quick_quadriflow", icon='MOD_REMESH')


def register():
    bpy.types.Scene.im_exe = bpy.props.StringProperty(
        name="Instant Meshes", subtype='FILE_PATH', default=DEFAULT_EXE
    )
    bpy.types.Scene.im_faces = bpy.props.IntProperty(name="Faces", default=5000, min=50, max=2000000)
    bpy.types.Scene.im_threads = bpy.props.IntProperty(
        name="Threads", default=max(1, (os.cpu_count() or 4) // 2), min=1, max=64
    )
    bpy.types.Scene.im_crease = bpy.props.FloatProperty(name="Crease", default=90.0, min=0.0, max=180.0)
    bpy.types.Scene.im_smooth = bpy.props.IntProperty(name="Smooth", default=2, min=0, max=20)
    bpy.types.Scene.im_deterministic = bpy.props.BoolProperty(name="Deterministic", default=True)
    bpy.types.Scene.im_boundaries = bpy.props.BoolProperty(name="Boundaries", default=False)
    bpy.types.Scene.im_replace = bpy.props.BoolProperty(name="ซ่อนตัวเดิม", default=True)

    bpy.types.Scene.qf_faces = bpy.props.IntProperty(name="Faces", default=5000, min=50, max=2000000)
    bpy.types.Scene.qf_preserve_sharp = bpy.props.BoolProperty(name="Preserve sharp", default=True)
    bpy.types.Scene.qf_preserve_boundary = bpy.props.BoolProperty(name="Preserve boundary", default=True)

    bpy.utils.register_class(IM_OT_instant_meshes)
    bpy.utils.register_class(IM_OT_quadriflow)
    bpy.utils.register_class(IM_PT_panel)
    bpy.types.VIEW3D_MT_object.append(_menu)


def unregister():
    bpy.types.VIEW3D_MT_object.remove(_menu)
    bpy.utils.unregister_class(IM_PT_panel)
    bpy.utils.unregister_class(IM_OT_quadriflow)
    bpy.utils.unregister_class(IM_OT_instant_meshes)

    for name in (
        "im_exe", "im_faces", "im_threads", "im_crease", "im_smooth",
        "im_deterministic", "im_boundaries", "im_replace",
        "qf_faces", "qf_preserve_sharp", "qf_preserve_boundary",
    ):
        delattr(bpy.types.Scene, name)


if __name__ == "__main__":
    register()
