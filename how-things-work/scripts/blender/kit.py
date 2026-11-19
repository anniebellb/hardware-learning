"""Modeling kit for teardown models. Import it from a device script run inside Blender:

    Blender --background --factory-startup --python model.py -- --kit <this dir> --out <build dir>

Conventions (see references/blender-pipeline.md):
  * Units are millimetres, Z is up, the device's base sits on z = 0 where it makes sense.
  * Every exported object is a top-level object registered with part(); names match [A-Za-z0-9_-]+.
  * Explode vectors are given in Blender coordinates; finish() converts them to glTF (Y-up).
  * An object's origin is its pivot: set_origin() before registering anything that rotates or scales.
"""
import json
import math
import os
import re

import bmesh
import bpy
from mathutils import Matrix, Vector

NAME_OK = re.compile(r"^[A-Za-z0-9_-]+$")
_PARTS = {}  # object name -> {"part": id, "explode": [x, y, z] in Blender coords}


# ── scene ────────────────────────────────────────────────────────────────

def reset():
    for coll in (bpy.data.objects, bpy.data.meshes, bpy.data.materials, bpy.data.curves,
                 bpy.data.cameras, bpy.data.lights):
        for item in list(coll):
            coll.remove(item)
    _PARTS.clear()


def args(argv):
    """Parse `-- --key value ...` script arguments into a dict."""
    tail = argv[argv.index("--") + 1:] if "--" in argv else []
    return {k.lstrip("-"): v for k, v in zip(tail[::2], tail[1::2])}


# ── materials ────────────────────────────────────────────────────────────

def _lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(hex_color):
    h = hex_color.lstrip("#")
    return tuple(_lin(int(h[i:i + 2], 16)) for i in (0, 2, 4))


def material(name, color, metallic=0.0, roughness=0.5, alpha=1.0):
    m = bpy.data.materials.new(name)
    if m.node_tree is None:
        m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*rgb(color), 1)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1:
        bsdf.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    m.diffuse_color = (*rgb(color), alpha)
    return m


# ── primitives (all return a linked mesh object) ─────────────────────────

def _smooth(bm, angle_deg):
    limit = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) != 2 or e.calc_face_angle(0) > limit:
            e.smooth = False


def _obj(name, bm, loc, mat, smooth_angle):
    if smooth_angle:
        _smooth(bm, smooth_angle)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = loc
    if mat:
        me.materials.append(mat)
    return obj


def zbox(name, w, d, z0, z1, x=0.0, y=0.0, mat=None, bevel=0.0, segments=3, taper=None, smooth_angle=40):
    """Box spanning z0..z1, centred on (x, y). taper=(sx, sy) scales the top face."""
    h = z1 - z0
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        sx, sy = (taper if taper and v.co.z > 0 else (1, 1))
        v.co = Vector((v.co.x * w * sx, v.co.y * d * sy, v.co.z * h))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=segments,
                        profile=0.5, affect="EDGES", clamp_overlap=True)
    return _obj(name, bm, (x, y, (z0 + z1) / 2), mat, smooth_angle)


def cyl(name, r, z0, z1, x=0.0, y=0.0, mat=None, r_top=None, segments=48, axis="Z", smooth_angle=40):
    """Cylinder (or cone with r_top) spanning z0..z1 along its axis, centred on (x, y).
    axis='X' or 'Y' lays it down: z0..z1 then runs along that axis and (x, y) become the
    other two coordinates (for X: y and z; for Y: x and z)."""
    h = z1 - z0
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments,
                          radius1=r, radius2=r if r_top is None else r_top, depth=h)
    if axis == "Z":
        loc = (x, y, (z0 + z1) / 2)
    else:
        rot = Matrix.Rotation(math.pi / 2, 3, "Y" if axis == "X" else "X")
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=rot)
        mid = (z0 + z1) / 2
        loc = (mid, x, y) if axis == "X" else (x, mid, y)
    return _obj(name, bm, loc, mat, smooth_angle)


def helix(r, z0, z1, coils, wire, end_turns=1.0, steps_per_turn=40):
    """Points for a compression spring: closed (touching) end turns, open active coils."""
    turns = coils + 2 * end_turns
    closed_rise = 2 * wire
    active_rise = (z1 - z0 - 2 * wire - 2 * end_turns * closed_rise) / coils
    pts = []
    n = int(turns * steps_per_turn)
    for i in range(n + 1):
        t = i / steps_per_turn  # turns so far
        if t <= end_turns:
            z = t * closed_rise
        elif t <= end_turns + coils:
            z = end_turns * closed_rise + (t - end_turns) * active_rise
        else:
            z = end_turns * closed_rise + coils * active_rise + (t - end_turns - coils) * closed_rise
        a = 2 * math.pi * t
        pts.append(Vector((r * math.cos(a), r * math.sin(a), z0 + wire + z)))
    return pts


def tube(name, points, radius, ring=12, mat=None, smooth_angle=80):
    """Sweep a circle of `radius` along `points` (wires, springs, cables, pipes)."""
    bm = bmesh.new()
    rings = []
    n = len(points)
    for i, p in enumerate(points):
        t = (points[min(i + 1, n - 1)] - points[max(i - 1, 0)]).normalized()
        ref = Vector((0, 0, 1)) if abs(t.z) < 0.9 else Vector((1, 0, 0))
        nrm = t.cross(ref).normalized()
        bi = t.cross(nrm).normalized()
        rings.append([bm.verts.new(p + (nrm * math.cos(a) + bi * math.sin(a)) * radius)
                      for a in (2 * math.pi * k / ring for k in range(ring))])
    for a, b in zip(rings, rings[1:]):
        for k in range(ring):
            bm.faces.new((a[k], a[(k + 1) % ring], b[(k + 1) % ring], b[k]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    return _obj(name, bm, (0, 0, 0), mat, smooth_angle)


def text(name, body, size, depth, loc, mat=None, rot=(0, 0, 0)):
    """Extruded text converted to a mesh (legends, labels, logos)."""
    cu = bpy.data.curves.new(name + "_crv", "FONT")
    cu.body, cu.size, cu.extrude = body, size, depth
    cu.align_x, cu.align_y = "CENTER", "CENTER"
    tmp = bpy.data.objects.new(name + "_crv", cu)
    bpy.context.scene.collection.objects.link(tmp)
    tmp.location, tmp.rotation_euler = loc, rot
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.matrix_world = tmp.matrix_world.copy()
    bpy.data.objects.remove(tmp)
    bpy.data.curves.remove(cu)
    me.materials.clear()
    if mat:
        me.materials.append(mat)
    return obj


# ── operations ───────────────────────────────────────────────────────────

def bake(obj):
    """Apply all modifiers into the mesh data."""
    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    me = bpy.data.meshes.new_from_object(obj.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = obj.data
    obj.modifiers.clear()
    obj.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)
    return obj


def cut(obj, *cutters, op="DIFFERENCE"):
    """Boolean each cutter into obj (cutters are deleted). Cutters should have no material."""
    for c in cutters:
        mod = obj.modifiers.new("bool", "BOOLEAN")
        mod.operation, mod.object, mod.solver = op, c, "EXACT"
        bake(obj)
        bpy.data.objects.remove(c, do_unlink=True)
    return obj


def join(name, *objs):
    """Merge objects (keeping each one's materials) into one object called `name`."""
    target = objs[0]
    with bpy.context.temp_override(active_object=target, object=target,
                                   selected_objects=list(objs), selected_editable_objects=list(objs)):
        bpy.ops.object.join()
    target.name = name
    target.data.name = name
    return target


def set_origin(obj, point):
    """Move the object's origin (its pivot for rotation/scale) to a world point."""
    point = Vector(point)
    local = obj.matrix_world.inverted() @ point
    obj.data.transform(Matrix.Translation(-local))
    obj.location = point
    return obj


def part(obj, part_id, explode=(0, 0, 0)):
    """Register a top-level object as (one node of) a teachable part."""
    if not NAME_OK.match(obj.name):
        raise ValueError(f"Bad object name {obj.name!r}: use letters, digits, _ or -")
    _PARTS[obj.name] = {"part": part_id, "explode": list(explode)}
    return obj


# ── export ───────────────────────────────────────────────────────────────

def _to_gltf(v):
    x, y, z = v
    return [round(x, 4), round(z, 4), round(-y, 4)]


def _mesh_objects():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"]


def finish(out_dir, posters=True):
    """Export model.glb + model.json (part manifest) and render QA posters into out_dir."""
    os.makedirs(out_dir, exist_ok=True)
    meshes = _mesh_objects()
    stray = [o.name for o in meshes if o.name not in _PARTS]
    if stray:
        raise RuntimeError(f"Objects not registered with part(): {stray}")

    # Face-area weighted normals keep big flat faces flat next to smoothed bevels
    # (otherwise booleans + bevels leave shading streaks across large n-gons).
    for o in meshes:
        wn = o.modifiers.new("weighted_normals", "WEIGHTED_NORMAL")
        wn.mode, wn.keep_sharp, wn.weight = "FACE_AREA", True, 100

    glb = os.path.join(out_dir, "model.glb")
    bpy.ops.export_scene.gltf(filepath=glb, export_format="GLB", export_apply=True, export_yup=True)

    parts, nodes, total = {}, {}, 0
    for o in meshes:
        meta = _PARTS[o.name]
        tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
        total += tris
        p = parts.setdefault(meta["part"], {"nodes": [], "explode": _to_gltf(meta["explode"])})
        p["nodes"].append(o.name)
        if _to_gltf(meta["explode"]) != p["explode"]:
            p.setdefault("nodeExplode", {})[o.name] = _to_gltf(meta["explode"])
        nodes[o.name] = {"part": meta["part"], "tris": tris}
    manifest = {"units": "mm", "upAxis": "Y", "parts": parts, "nodes": nodes,
                "triangles": total, "bytes": os.path.getsize(glb)}
    with open(os.path.join(out_dir, "model.json"), "w") as f:
        json.dump(manifest, f, indent=2)
    print(f"[kit] exported {len(meshes)} objects, {total:,} triangles, {manifest['bytes'] / 1e6:.2f} MB -> {glb}")

    if posters:
        render_poster(os.path.join(out_dir, "poster.png"), explode=0)
        render_poster(os.path.join(out_dir, "poster_exploded.png"), explode=1)
    return manifest


def render_poster(path, explode=0.0, direction=(1.0, -1.6, 1.1), size=(1200, 900)):
    """Quick EEVEE render for checking the model (assembled or exploded)."""
    scene = bpy.context.scene
    moved = []
    for name, meta in _PARTS.items():
        o = bpy.data.objects[name]
        off = Vector(meta["explode"]) * explode
        o.location += off
        moved.append((o, off))

    if not scene.world:
        scene.world = bpy.data.worlds.new("World")
    bg = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.82, 0.82, 0.84, 1)
    bg.inputs["Strength"].default_value = 0.9
    if "Key" not in bpy.data.objects:
        sun = bpy.data.objects.new("Key", bpy.data.lights.new("Key", "SUN"))
        sun.data.energy = 3.0
        sun.rotation_euler = (math.radians(50), math.radians(10), math.radians(35))
        scene.collection.objects.link(sun)

    dg = bpy.context.evaluated_depsgraph_get()
    dg.update()
    pts = [o.matrix_world @ Vector(c) for o in _mesh_objects() for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    center, radius = (lo + hi) / 2, (hi - lo).length / 2

    cam = bpy.data.objects.get("PosterCam")
    if not cam:
        cam = bpy.data.objects.new("PosterCam", bpy.data.cameras.new("PosterCam"))
        scene.collection.objects.link(cam)
    d = Vector(direction).normalized()
    fov = min(cam.data.angle_x, cam.data.angle_y if size[1] < size[0] else cam.data.angle_x)
    cam.location = center + d * (radius / math.sin(fov / 2) * 1.05)
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = size
    scene.render.filepath = path
    scene.view_settings.view_transform = "AgX"
    bpy.ops.render.render(write_still=True)

    for o, off in moved:
        o.location -= off
    print(f"[kit] poster -> {path}")
