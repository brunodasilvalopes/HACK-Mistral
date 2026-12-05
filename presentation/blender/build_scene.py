# -*- coding: utf-8 -*-
"""Amont — vidéo de présentation (actes 1 à 3, 150 s) : source de vérité de la scène.

Régénère tout (paysage, centrale, lignes, datacenter, pipeline de données, studio des
résultats, textes, caméra, animation) puis enregistre presentation/blender/amont_pitch.blend.

    Blender -b --factory-startup --python presentation/blender/build_scene.py

Aucun asset téléchargé, aucun add-on : tout est procédural (bpy, bmesh, mathutils).
Chiffres réels utilisés (README du dépôt) : MAE J+1 0,632 vs 0,905 °C, Brier proxy J+1
0,0360 vs 0,0820, MAE J+3/5/7/10, n = 244, seuil réglementaire 28 °C, seuil proxy 25 °C.
Tout le reste (courbes de prévision, risque, charge) est ILLUSTRATIF et étiqueté comme tel.
"""
import math
import os
import random

import bmesh
import bpy
from bpy_extras import anim_utils
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
BLEND_OUT = os.path.join(HERE, "amont_pitch.blend")
FPS = 25
TOTAL = 3750
random.seed(7)


def F(sec):
    """Seconde (depuis le début des 150 s) -> numéro de frame (1-based)."""
    return int(round(sec * FPS)) + 1


# --------------------------------------------------------------------------- couleurs
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hexc(h):
    h = h.lstrip("#")
    return tuple(_lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4))


INK = hexc("11282e")
MUTED = hexc("5a7177")
RIVER = hexc("0b6f7a")
HEAT = hexc("c4501f")
LLM = hexc("5a4fb0")
WHITE = hexc("ffffff")
CARD = hexc("fbfcfc")
WATER_COOL = hexc("3d9be0")
WATER_HOT = hexc("f07a2a")
DATA = hexc("6fe3ff")
METEO = hexc("ffd75e")
GOOD = hexc("2e9e5b")
BAD = hexc("d64533")
GREY = hexc("a7b3b8")
CHY = hexc("f6d140")

# --------------------------------------------------------------------------- utilitaires
def smooth(e0, e1, x):
    t = max(0.0, min(1.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def coll(name, parent=None):
    c = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(c)
    return c


def link(ob, c):
    c.objects.link(ob)
    return ob


def empty(name, c, loc=(0, 0, 0), parent=None):
    ob = bpy.data.objects.new(name, None)
    ob.empty_display_size = 2
    link(ob, c)
    ob.location = loc
    if parent:
        ob.parent = parent
    return ob


def obj_from_bm(name, bm, mats, c, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, smooth_shade=False):
    me = bpy.data.meshes.new(name)
    if smooth_shade:
        for f in bm.faces:
            f.smooth = True
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    ob = bpy.data.objects.new(name, me)
    link(ob, c)
    ob.location = loc
    ob.rotation_euler = rot
    if parent:
        ob.parent = parent
    return ob


def principled(name, color, rough=0.85, emit=None, estr=0.0, spec=0.25, alpha=None):
    m = bpy.data.materials.new(name)
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = spec
    if emit is not None:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = estr
    if alpha is not None:
        b.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    return m


def bsdf(m):
    return next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")


def flat_mat(name, color, alpha=1.0, strength=1.0):
    """Matériau non éclairé (emission) avec un nœud Value d'opacité animable.
    Retourne (material, value_node)."""
    m = bpy.data.materials.new(name)
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    val = nt.nodes.new("ShaderNodeValue")
    val.outputs[0].default_value = alpha
    em.inputs["Color"].default_value = (*color, 1)
    em.inputs["Strength"].default_value = strength
    nt.links.new(val.outputs[0], mix.inputs[0])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    m.surface_render_method = "BLENDED"
    m["alpha_node"] = val.name
    m["emit_node"] = em.name
    return m, val


def fcurves_of(idb):
    ad = idb.animation_data
    if not ad or not ad.action:
        return []
    cb = anim_utils.action_get_channelbag_for_slot(ad.action, ad.action_slot)
    return list(cb.fcurves) if cb else []


def kv(target, prop, frame, value, index=-1):
    setattr(target, prop, value)
    target.keyframe_insert(prop, frame=frame, index=index)


def ksock(sock, frame, value):
    sock.default_value = value
    sock.keyframe_insert("default_value", frame=frame)


def fade(val, f_in, f_out, a=1.0, dur=8):
    """Opacité 0 -> a -> 0 entre f_in et f_out (nœud Value)."""
    s = val.outputs[0]
    if f_in > 1:
        ksock(s, f_in, 0.0)
        ksock(s, f_in + dur, a)
    else:
        ksock(s, 1, a)
    if f_out < TOTAL:
        ksock(s, max(f_out - dur, f_in + dur + 1), a)
        ksock(s, f_out, 0.0)


def visible_range(ob, f0, f1):
    """hide_render hors de [f0, f1] (et hide_viewport pour la lisibilité dans l'UI)."""
    if f0 > 1:
        ob.hide_render = True
        ob.keyframe_insert("hide_render", frame=1)
        ob.hide_render = False
        ob.keyframe_insert("hide_render", frame=f0)
    else:
        ob.hide_render = False
        ob.keyframe_insert("hide_render", frame=1)
    if f1 < TOTAL:
        ob.hide_render = True
        ob.keyframe_insert("hide_render", frame=f1 + 1)


def pop(ob, f, dur=14, s=1.0):
    kv(ob, "scale", f, (0.001,) * 3)
    kv(ob, "scale", f + int(dur * 0.65), (1.12 * s,) * 3)
    kv(ob, "scale", f + dur, (s,) * 3)


def unpop(ob, f, dur=10, s=1.0):
    kv(ob, "scale", f, (s,) * 3)
    kv(ob, "scale", f + dur, (0.001,) * 3)


def set_interp(idb, interp="LINEAR", prefix=None, cyclic=False):
    for fc in fcurves_of(idb):
        if prefix and not fc.data_path.startswith(prefix):
            continue
        for k in fc.keyframe_points:
            k.interpolation = interp
        if cyclic and not any(m.type == "CYCLES" for m in fc.modifiers):
            fc.modifiers.new("CYCLES")


def rrect(bm, w, h, r, seg=6, z=0.0, ox=0.0, oy=0.0):
    r = min(r, w / 2 - 1e-4, h / 2 - 1e-4)
    pts = []
    for cx, cy, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90),
                       (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((ox + cx + r * math.cos(a), oy + cy + r * math.sin(a), z))
    return bm.faces.new([bm.verts.new(p) for p in pts])


def rrect_obj(name, w, h, r, mat, c, loc=(0, 0, 0), rot=(0, 0, 0), parent=None, thick=0.0):
    bm = bmesh.new()
    f = rrect(bm, w, h, r)
    if thick > 0:
        ext = bmesh.ops.extrude_face_region(bm, geom=[f])
        vs = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, verts=vs, vec=(0, 0, -thick))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(name, bm, [mat], c, loc, rot, parent)


def beam(bm, p0, p1, t):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    M = Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((t, t, d.length, 1))
    bmesh.ops.create_cube(bm, size=1.0, matrix=M)


# --------------------------------------------------------------------------- polices
FONT_BOLD = bpy.data.fonts.load("/System/Library/Fonts/Avenir Next.ttc")        # Avenir Next Bold
FONT_REG = bpy.data.fonts.load("/System/Library/Fonts/Avenir.ttc")              # Avenir Book
FONT_NUM = bpy.data.fonts.load("/System/Library/Fonts/Supplemental/DIN Alternate Bold.ttf")
FONT_MONO = bpy.data.fonts.load("/System/Library/Fonts/SFNSMono.ttf")


def text(name, body, size, mat, c, font=None, loc=(0, 0, 0), rot=(0, 0, 0), ax="CENTER", ay="CENTER",
         extrude=0.0, parent=None):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = body
    cu.font = font or FONT_BOLD
    cu.size = size
    cu.align_x = ax
    cu.align_y = ay
    cu.extrude = extrude
    cu.materials.append(mat)
    ob = bpy.data.objects.new(name, cu)
    link(ob, c)
    ob.location = loc
    ob.rotation_euler = rot
    if parent:
        ob.parent = parent
    return ob


FACE_S = (math.pi / 2, 0, 0)  # plan vertical tourné vers -Y (vers les caméras)


def face_rot(from_pt, to_cam):
    d = Vector(to_cam) - Vector(from_pt)
    return (math.pi / 2, 0, math.atan2(d.x, -d.y))


# =========================================================================== SCÈNE
def reset():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x, sc.render.resolution_y = 1920, 1080
    sc.render.fps = FPS
    sc.frame_start, sc.frame_end = 1, TOTAL
    sc.eevee.taa_render_samples = 16
    sc.eevee.use_raytracing = False
    sc.view_settings.view_transform = "Standard"
    try:
        sc.view_settings.look = "None"
    except TypeError:
        pass
    sc.render.film_transparent = False
    return sc


SC = reset()
C_LAND = coll("Paysage")
C_PLANT = coll("Centrale")
C_GRID = coll("Reseau")
C_DC = coll("Datacenter")
C_SKY = coll("Ciel")
C_ACT2 = coll("Acte2_Pipeline")
C_STUDIO = coll("Acte3_Studio")
C_VALUE = coll("Acte3_Valeur")
C_CAM = coll("Camera_HUD")

# --------------------------------------------------------------------------- contrôle "chaleur"
# Courbe de chaleur commune (0 = calme, 1 = canicule) : rivière, herbe, ciel, thermomètre.
HEAT_KEYS = [(1, 0.0), (F(6.0), 0.0), (F(13.2), 1.0), (F(30) - 1, 1.0), (F(30), 0.12), (F(150), 0.12)]
HEAT_KEYS_V = [(1, 0.0), (F(6.0), 0.0), (F(13.2), 1.0), (F(30) - 1, 1.0), (F(30), 0.12), (F(90) - 1, 0.12),
               (F(90), 0.0), (F(150), 0.0)]


def key_heat(sock, scale=1.0, base=0.0):
    for f, v in HEAT_KEYS_V:
        ksock(sock, f, base + v * scale)


def heat_fix(idb):
    # sauts nets aux coupes entre actes
    for fc in fcurves_of(idb):
        for k in fc.keyframe_points:
            if int(k.co.x) in (F(30) - 1, F(90) - 1):
                k.interpolation = "CONSTANT"


# --------------------------------------------------------------------------- monde (ciel)
def build_world():
    w = bpy.data.worlds.new("Ciel")
    SC.world = w
    nt = w.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mr = nt.nodes.new("ShaderNodeMapRange")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    heat = nt.nodes.new("ShaderNodeValue")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    nt.links.new(sep.outputs["Z"], mr.inputs["Value"])
    mr.inputs["From Min"].default_value = -0.02
    mr.inputs["From Max"].default_value = 0.42
    nt.links.new(mr.outputs[0], ramp.inputs[0])
    ramp.color_ramp.elements[0].color = (*hexc("cfeaf8"), 1)
    ramp.color_ramp.elements[1].color = (*hexc("3a86d4"), 1)
    e = ramp.color_ramp.elements.new(0.25)
    e.color = (*hexc("86c2ef"), 1)
    nt.links.new(ramp.outputs[0], mix.inputs["A"])
    mix.inputs["B"].default_value = (*hexc("ffd9a0"), 1)
    nt.links.new(heat.outputs[0], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = 1.0
    nt.links.new(bg.outputs[0], out.inputs[0])
    key_heat(heat.outputs[0], 0.45)
    heat_fix(nt)


build_world()

# --------------------------------------------------------------------------- terrain
def ry(x):
    """Axe de la rivière (y en fonction de x), écoulement vers +x."""
    return 30 * math.sin(x / 90.0) - 10 + 6 * math.sin(x / 37.0 + 1.3)


FLATS = [(32, 68, 58, 1.0), (210, 80, 48, 1.0), (135, 70, 30, 1.2)]
WATER_Z = -0.6


def terrain_h(x, y):
    n = noise.noise(Vector((x / 70, y / 70, 0.3)))
    n2 = noise.noise(Vector((x / 22, y / 22, 1.7)))
    hills = smooth(110, 330, y) * (24 + 22 * noise.noise(Vector((x / 120, y / 120, 4.2))))
    side = smooth(260, 420, abs(x)) * 18
    h = 2.0 + 2.2 * n + 0.5 * n2 + hills + side
    for cx, cy, r, lvl in FLATS:
        d = math.hypot(x - cx, y - cy)
        h = lerp(h, lvl, smooth(r, r * 0.7, d))
    d = abs(y - ry(x))
    h = lerp(-2.6, h, smooth(9, 21, d))
    return h


FIELD_COLS = [hexc(c) for c in ("7cc05a", "8fcf62", "6db352", "a8d672", "d6c95f", "93c95a", "7ab84e")]


def ground_color(x, y, h, rnd):
    d = abs(y - ry(x))
    if d < 13.5:
        return hexc("d9cf9f")
    if h > 9:
        base = hexc("5aa04a") if rnd < 0.5 else hexc("4f9142")
        t = smooth(9, 40, h)
        return tuple(lerp(a, b, t * 0.5) for a, b in zip(base, hexc("3f7f3a")))
    # patchwork de champs en plaine (cellules tournées)
    u = x * 0.94 + y * 0.34
    v = -x * 0.34 + y * 0.94
    cell = (int(math.floor(u / 46)) * 73856093) ^ (int(math.floor(v / 38)) * 19349663)
    col = FIELD_COLS[cell % len(FIELD_COLS)]
    j = 0.92 + 0.1 * rnd
    return tuple(min(1, c * j) for c in col)


def build_terrain():
    nx, ny = 170, 150
    x0, x1, y0, y1 = -430, 430, -260, 470
    bm = bmesh.new()
    vs = []
    for j in range(ny + 1):
        row = []
        for i in range(nx + 1):
            x = lerp(x0, x1, i / nx) + (random.random() - 0.5) * 1.5
            y = lerp(y0, y1, j / ny) + (random.random() - 0.5) * 1.5
            row.append(bm.verts.new((x, y, terrain_h(x, y))))
        vs.append(row)
    col = bm.loops.layers.color.new("Col")
    for j in range(ny):
        for i in range(nx):
            a, b, c_, d = vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]
            for tri in ((a, b, c_), (a, c_, d)) if (i + j) % 2 == 0 else ((a, b, d), (b, c_, d)):
                f = bm.faces.new(tri)
                cen = sum((v.co for v in tri), Vector()) / 3
                cc = ground_color(cen.x, cen.y, cen.z, random.random())
                for lp in f.loops:
                    lp[col] = (*cc, 1)
    m = bpy.data.materials.new("Sol")
    nt = m.node_tree
    b = bsdf(m)
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "Col"
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["B"].default_value = (*hexc("f2d27a"), 1)
    heat = nt.nodes.new("ShaderNodeValue")
    nt.links.new(attr.outputs["Color"], mix.inputs["A"])
    nt.links.new(heat.outputs[0], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Specular IOR Level"].default_value = 0.15
    key_heat(heat.outputs[0], 0.4)
    heat_fix(nt)
    return obj_from_bm("Terrain", bm, [m], C_LAND)


build_terrain()


# --------------------------------------------------------------------------- rivière
def build_river():
    bm = bmesh.new()
    prev = None
    for k in range(0, 216):
        x = -430 + k * 4
        y = ry(x)
        dy = (ry(x + 0.5) - ry(x - 0.5))
        n = Vector((-dy, 1, 0)).normalized()
        w = 13.5 + 1.5 * math.sin(x / 50)
        a = bm.verts.new((x + n.x * w, y + n.y * w, WATER_Z))
        b = bm.verts.new((x - n.x * w, y - n.y * w, WATER_Z))
        if prev:
            bm.faces.new((prev[1], b, a, prev[0]))
        prev = (a, b)
    m = bpy.data.materials.new("Eau")
    nt = m.node_tree
    bs = bsdf(m)
    heat = nt.nodes.new("ShaderNodeValue")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = (*WATER_COOL, 1)
    mix.inputs["B"].default_value = (*WATER_HOT, 1)
    nt.links.new(heat.outputs[0], mix.inputs["Factor"])
    # reflets d'écoulement (bandes qui glissent vers +x)
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.inputs["Scale"].default_value = 0.11
    wave.inputs["Distortion"].default_value = 4
    wave.inputs["Detail"].default_value = 1.5
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    nt.links.new(mp.outputs["Vector"], wave.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.86
    ramp.color_ramp.elements[0].color = (0, 0, 0, 1)
    ramp.color_ramp.elements[1].position = 0.95
    ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    nt.links.new(wave.outputs["Fac"], ramp.inputs[0])
    mix2 = nt.nodes.new("ShaderNodeMix")
    mix2.data_type = "RGBA"
    mix2.blend_type = "SCREEN"
    nt.links.new(ramp.outputs[0], mix2.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], mix2.inputs["A"])
    mix2.inputs["B"].default_value = (0.55, 0.75, 0.85, 1)
    mix2.inputs["Factor"].default_value = 0.0
    sc = nt.nodes.new("ShaderNodeMath")
    sc.operation = "MULTIPLY"
    sc.inputs[1].default_value = 0.14
    nt.links.new(ramp.outputs[0], sc.inputs[0])
    nt.links.new(sc.outputs[0], mix2.inputs["Factor"])
    nt.links.new(mix2.outputs["Result"], bs.inputs["Base Color"])
    nt.links.new(mix.outputs["Result"], bs.inputs["Emission Color"])
    bs.inputs["Emission Strength"].default_value = 0.35
    bs.inputs["Roughness"].default_value = 0.22
    bs.inputs["Specular IOR Level"].default_value = 0.6
    key_heat(heat.outputs[0])
    heat_fix(nt)
    ksock(mp.inputs["Location"], 1, (0, 0, 0))
    ksock(mp.inputs["Location"], TOTAL, (-260, 0, 0))
    for fc in fcurves_of(nt):
        if "Location" in fc.data_path or "inputs[1]" in fc.data_path:
            pass
    for fc in fcurves_of(nt):
        if fc.data_path.endswith("default_value") and fc.array_index in (0, 1, 2) and len(fc.keyframe_points) == 2:
            for k in fc.keyframe_points:
                k.interpolation = "LINEAR"
    return obj_from_bm("Riviere", bm, [m], C_LAND)


RIVER_OB = build_river()


# --------------------------------------------------------------------------- arbres
def tree_meshes():
    mats_leaf = [principled("Feuillage_A", hexc("3f8f3f")), principled("Feuillage_B", hexc("5aa845")),
                 principled("Feuillage_C", hexc("2f7a46"))]
    trunk = principled("Tronc", hexc("7a5a3c"))
    meshes = []
    for i, ml in enumerate(mats_leaf):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.45, radius2=0.35, depth=3,
                              matrix=Matrix.Translation((0, 0, 1.5)))
        nt = len(bm.faces)
        if i == 1:
            bmesh.ops.create_icosphere(bm, subdivisions=1, radius=3.2,
                                       matrix=Matrix.Translation((0, 0, 5.2)) @ Matrix.Diagonal((1, 1, 1.15, 1)))
        else:
            bmesh.ops.create_cone(bm, cap_ends=True, segments=7, radius1=3.0, radius2=0.0, depth=7.5,
                                  matrix=Matrix.Translation((0, 0, 6.2)))
        for k, f in enumerate(bm.faces):
            f.material_index = 0 if k < nt else 1
        me = bpy.data.meshes.new(f"Arbre_{i}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(trunk)
        me.materials.append(ml)
        meshes.append(me)
    return meshes


def seg_dist(p, a, b):
    p, a, b = Vector(p), Vector(a), Vector(b)
    ab = b - a
    t = max(0, min(1, (p - a).dot(ab) / ab.length_squared))
    return (a + ab * t - p).length


LINE_A = (88, 64)
LINE_B = (180, 78)
NO_TREE = []  # (x, y, r) ajoutés après la définition des caméras


def build_trees():
    meshes = tree_meshes()
    c = coll("Arbres", C_LAND)
    n = 0
    tries = 0
    while n < 330 and tries < 9000:
        tries += 1
        x = random.uniform(-420, 420)
        y = random.uniform(-150, 440)
        if abs(y - ry(x)) < 24:
            continue
        if -40 < x < 105 and 20 < y < 115:
            continue
        if 160 < x < 260 and 40 < y < 120:
            continue
        if seg_dist((x, y, 0), (*LINE_A, 0), (*LINE_B, 0)) < 12:
            continue
        if any(math.hypot(x - cx, y - cy) < r for cx, cy, r in NO_TREE):
            continue
        # bosquets : densité modulée par un bruit
        if noise.noise(Vector((x / 60, y / 60, 9.1))) < -0.05 and random.random() < 0.8:
            continue
        me = random.choice(meshes)
        ob = bpy.data.objects.new(f"Arbre.{n:03d}", me)
        link(ob, c)
        ob.location = (x, y, terrain_h(x, y) - 0.3)
        s = random.uniform(0.8, 1.45) * (1.0 + 0.3 * smooth(120, 300, y))
        ob.scale = (s, s, s * random.uniform(0.9, 1.15))
        ob.rotation_euler.z = random.uniform(0, 6.28)
        n += 1


# --------------------------------------------------------------------------- centrale
CONCRETE = principled("Beton", hexc("ece8df"), rough=0.9)
CONCRETE_D = principled("Beton_fonce", hexc("c9c4b8"), rough=0.9)
ROOF = principled("Toit_bleu", hexc("2f6db5"), rough=0.7)
STRIPE = principled("Bande_orange", hexc("e2782f"), rough=0.7)
PAD = principled("Dalle", hexc("cfd3cf"), rough=0.95)
STEAM = principled("Vapeur", hexc("e6ecf1"), rough=1.0, emit=hexc("ffffff"), estr=0.12, spec=0.0)
TOWER_POS = [(10, 82), (52, 88)]
TOWER_H = 44
PLUMES = []


def hyperboloid(name, loc):
    bm = bmesh.new()
    seg, rings = 36, 14
    rows = []
    for j in range(rings + 1):
        z = TOWER_H * j / rings
        zt = TOWER_H * 0.72
        a, cc = 10.5, 14.0
        r = a * math.sqrt(1 + ((z - zt) / cc) ** 2)
        r = min(r, 17.5)
        rows.append([bm.verts.new((r * math.cos(2 * math.pi * i / seg), r * math.sin(2 * math.pi * i / seg), z))
                     for i in range(seg)])
    for j in range(rings):
        for i in range(seg):
            f = bm.faces.new((rows[j][i], rows[j][(i + 1) % seg], rows[j + 1][(i + 1) % seg], rows[j + 1][i]))
            f.material_index = 1 if j == rings - 1 else 0
            f.smooth = True
    # épaisseur visible au sommet (intérieur sombre)
    inner = [bm.verts.new((v.co.x * 0.93, v.co.y * 0.93, v.co.z - 0.2)) for v in rows[-1]]
    for i in range(seg):
        bm.faces.new((rows[-1][i], rows[-1][(i + 1) % seg], inner[(i + 1) % seg], inner[i])).material_index = 1
    bm.faces.new(list(reversed(inner))).material_index = 2
    dark = principled("Tour_interieur", hexc("6b6b66"))
    ob = obj_from_bm(name, bm, [CONCRETE, CONCRETE_D, dark], C_PLANT, loc=(*loc, 0.6))
    return ob


def puff_mesh():
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new("Bouffee")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(STEAM)
    return me


def build_plume(name, loc, phase0=0):
    root = empty(name, C_PLANT, loc=(loc[0], loc[1], TOWER_H + 0.6))
    me = puff_mesh()
    N, P = 11, 110
    for i in range(N):
        ob = bpy.data.objects.new(f"{name}_b{i:02d}", me)
        link(ob, C_PLANT)
        ob.parent = root
        ob.visible_shadow = False
        jx, jy = random.uniform(-2.5, 2.5), random.uniform(-2.5, 2.5)
        R = random.uniform(6.5, 9.0)
        f0 = 1 + int(i * P / N) + phase0 - P
        kv(ob, "location", f0, (jx, jy, 1.0))
        kv(ob, "scale", f0, (R * 0.45,) * 3)
        kv(ob, "scale", f0 + int(P * 0.55), (R * 1.25,) * 3)
        kv(ob, "location", f0 + P, (jx + 26, jy + 6, 58))
        kv(ob, "scale", f0 + P, (0.01,) * 3)
        ob.rotation_euler = (random.random() * 3, random.random() * 3, random.random() * 3)
        set_interp(ob, "LINEAR", "location", cyclic=True)
        for fc in fcurves_of(ob):
            if fc.data_path == "scale":
                fc.modifiers.new("CYCLES")
    # force du panache : faiblit pendant l'acte 1, revient ensuite
    for f, s in ((1, 1.0), (F(14.6), 1.0), (F(18.0), 0.32), (F(30) - 1, 0.32), (F(30), 0.55), (F(44) - 1, 0.55),
                 (F(44), 0.001), (F(90) - 1, 0.001), (F(90), 1.0)):
        kv(root, "scale", f, (s,) * 3)
    for fc in fcurves_of(root):
        for k in fc.keyframe_points:
            if int(k.co.x) in (F(30) - 1, F(44) - 1, F(90) - 1):
                k.interpolation = "CONSTANT"
    PLUMES.append(root)
    return root


def build_plant():
    pad_bm = bmesh.new()
    rrect(pad_bm, 120, 78, 6)
    obj_from_bm("Dalle_centrale", pad_bm, [PAD], C_PLANT, loc=(30, 66, 1.02))
    for i, p in enumerate(TOWER_POS):
        hyperboloid(f"Tour_refroidissement_{i}", p)
        build_plume(f"Panache_{i}", p, phase0=i * 37)
    # bâtiment réacteur : cylindre + dôme
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=32, radius1=9, radius2=9, depth=16,
                          matrix=Matrix.Translation((0, 0, 8)))
    for f in bm.faces:
        f.smooth = len(f.verts) == 4
    obj_from_bm("Reacteur", bm, [CONCRETE], C_PLANT, loc=(22, 50, 1.0))
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=9)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.01], context="VERTS")
    obj_from_bm("Reacteur_dome", bm, [CONCRETE_D], C_PLANT, loc=(22, 50, 17.0), smooth_shade=True)
    # bande orange sur le réacteur
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=32, radius1=9.08, radius2=9.08, depth=1.4,
                          matrix=Matrix.Translation((0, 0, 13)))
    obj_from_bm("Reacteur_bande", bm, [STRIPE], C_PLANT, loc=(22, 50, 1.0), smooth_shade=True)
    # salle des machines
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((34, 14, 12, 1)) @ Matrix.Translation((0, 0, 0.5)))
    obj_from_bm("Salle_machines", bm, [CONCRETE], C_PLANT, loc=(52, 50, 1.0))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((35, 15, 1.2, 1)))
    obj_from_bm("Salle_machines_toit", bm, [ROOF], C_PLANT, loc=(52, 50, 13.6))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((34.2, 0.3, 1.2, 1)))
    obj_from_bm("Salle_machines_bande", bm, [STRIPE], C_PLANT, loc=(52, 42.9, 9.5))
    # cheminée de ventilation
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=1.6, radius2=1.2, depth=46,
                          matrix=Matrix.Translation((0, 0, 23)))
    obj_from_bm("Cheminee", bm, [CONCRETE], C_PLANT, loc=(4, 52, 1.0), smooth_shade=True)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=16, radius1=1.32, radius2=1.28, depth=3,
                          matrix=Matrix.Translation((0, 0, 42)))
    obj_from_bm("Cheminee_bande", bm, [STRIPE], C_PLANT, loc=(4, 52, 1.0), smooth_shade=True)
    # station de pompage au bord de l'eau + conduite
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((14, 8, 6, 1)) @ Matrix.Translation((0, 0, 0.5)))
    obj_from_bm("Station_pompage", bm, [CONCRETE], C_PLANT, loc=(30, ry(30) + 17, 0.0))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((14.4, 8.4, 0.8, 1)))
    obj_from_bm("Station_pompage_toit", bm, [ROOF], C_PLANT, loc=(30, ry(30) + 17, 6.3))
    bm = bmesh.new()
    beam(bm, (30, ry(30) + 21, 2.0), (30, 42, 2.0), 1.6)
    obj_from_bm("Conduite", bm, [CONCRETE_D], C_PLANT)
    # bâtiments annexes
    for i, (x, y, sx, sy, sz) in enumerate(((78, 72, 12, 10, 7), (76, 52, 8, 10, 5), (-8, 66, 10, 14, 6))):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((sx, sy, sz, 1)) @ Matrix.Translation((0, 0, 0.5)))
        obj_from_bm(f"Annexe_{i}", bm, [CONCRETE], C_PLANT, loc=(x, y, 1.0))
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((sx + 0.4, sy + 0.4, 0.6, 1)))
        obj_from_bm(f"Annexe_{i}_toit", bm, [ROOF], C_PLANT, loc=(x, y, 1.0 + sz + 0.3))


# --------------------------------------------------------------------------- pylônes et lignes
STEEL = principled("Acier", hexc("8e98a2"), rough=0.55, spec=0.4)
WIRE_MAT = principled("Cable", hexc("3b4a52"), rough=0.6, emit=hexc("9ff0ff"), estr=1.2)
PYLON_H = 25


def pylon_mesh():
    bm = bmesh.new()
    t = 0.32
    def corner(z, sx, sy):
        k = z / PYLON_H
        w = lerp(3.2, 0.9, k)
        return (sx * w, sy * w, z)
    cs = [(1, 1), (-1, 1), (-1, -1), (1, -1)]
    for sx, sy in cs:
        beam(bm, corner(0, sx, sy), corner(PYLON_H, sx, sy), t * 1.3)
    levels = [0.5, 6, 11.5, 16.5, 21, PYLON_H]
    for z in levels[1:]:
        for i in range(4):
            beam(bm, corner(z, *cs[i]), corner(z, *cs[(i + 1) % 4]), t)
    for a, b in zip(levels[:-1], levels[1:]):
        for i in range(4):
            beam(bm, corner(a, *cs[i]), corner(b, *cs[(i + 1) % 4]), t * 0.8)
    for z, w in ((16.5, 7.2), (21, 5.2)):
        beam(bm, (-w, 0, z), (w, 0, z), t * 1.4)
        beam(bm, (-w, 0, z), (-1.2, 0, z + 2.6), t)
        beam(bm, (w, 0, z), (1.2, 0, z + 2.6), t)
    bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=1.2, radius2=0.0, depth=2.5,
                          matrix=Matrix.Translation((0, 0, PYLON_H + 1.25)) @ Matrix.Rotation(math.pi / 4, 4, "Z"))
    me = bpy.data.meshes.new("Pylone")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(STEEL)
    return me


ATTACH = [(-7.0, 0, 16.0), (7.0, 0, 16.0), (-5.0, 0, 20.5), (5.0, 0, 20.5)]
ATTACH_PORTAL = [(-5.0, 0, 11.0), (5.0, 0, 11.0), (-2.5, 0, 12.5), (2.5, 0, 12.5)]


def portal(name, loc, rz):
    bm = bmesh.new()
    for sx in (-6, 6):
        beam(bm, (sx, 0, 0), (sx, 0, 13), 0.5)
    beam(bm, (-6.5, 0, 12.6), (6.5, 0, 12.6), 0.5)
    beam(bm, (-6.5, 0, 11.0), (6.5, 0, 11.0), 0.4)
    return obj_from_bm(name, bm, [STEEL], C_GRID, loc=loc, rot=(0, 0, rz))


def build_grid():
    a = Vector((*LINE_A, 0))
    b = Vector((*LINE_B, 0))
    d = (b - a).normalized()
    rz = math.atan2(d.y, d.x) + math.pi / 2  # bras perpendiculaires à la ligne
    me = pylon_mesh()
    supports = []
    pa = portal("Portique_centrale", (a.x, a.y, terrain_h(a.x, a.y)), rz)
    supports.append((pa, ATTACH_PORTAL))
    for i, t in enumerate((0.25, 0.5, 0.75)):
        p = a.lerp(b, t)
        ob = bpy.data.objects.new(f"Pylone_{i}", me)
        link(ob, C_GRID)
        ob.location = (p.x, p.y, terrain_h(p.x, p.y) - 0.2)
        ob.rotation_euler.z = rz
        supports.append((ob, ATTACH))
    pb = portal("Portique_datacenter", (b.x, b.y, terrain_h(b.x, b.y)), rz)
    supports.append((pb, ATTACH_PORTAL))
    bpy.context.view_layer.update()
    for (o1, at1), (o2, at2) in zip(supports[:-1], supports[1:]):
        for k in range(4):
            p1 = o1.matrix_world @ Vector(at1[k])
            p2 = o2.matrix_world @ Vector(at2[k])
            cu = bpy.data.curves.new(f"Cable_{o1.name}_{k}", "CURVE")
            cu.dimensions = "3D"
            cu.bevel_depth = 0.13
            cu.bevel_resolution = 1
            sp = cu.splines.new("POLY")
            n = 14
            sp.points.add(n - 1)
            for i in range(n):
                t = i / (n - 1)
                p = p1.lerp(p2, t)
                p.z -= 2.2 * (1 - (2 * t - 1) ** 2)
                sp.points[i].co = (*p, 1)
            cu.materials.append(WIRE_MAT)
            ob = bpy.data.objects.new(cu.name, cu)
            link(ob, C_GRID)
            ob.visible_shadow = False
    # lueur des câbles : baisse quand la centrale ralentit
    s = bsdf(WIRE_MAT).inputs["Emission Strength"]
    for f, v in ((1, 1.2), (F(14.6), 1.2), (F(18.0), 0.15), (F(30) - 1, 0.15), (F(30), 1.2)):
        ksock(s, f, v)
    heat_fix(WIRE_MAT.node_tree)


# --------------------------------------------------------------------------- datacenter
DC_POS = (212, 82)
DC_LIGHT = principled("Serveurs_lumiere", hexc("17222a"), rough=0.4, emit=hexc("5fd0ff"), estr=2.5)
FANS = []


def build_datacenter():
    x, y = DC_POS
    z0 = 1.0
    wall = principled("DC_mur", hexc("e9eef0"), rough=0.8)
    dark = principled("DC_sombre", hexc("2b3a42"), rough=0.6)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((48, 26, 11, 1)) @ Matrix.Translation((0, 0, 0.5)))
    obj_from_bm("DC_hall", bm, [wall], C_DC, loc=(x, y, z0))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((48.6, 26.6, 0.8, 1)))
    obj_from_bm("DC_toit", bm, [dark], C_DC, loc=(x, y, z0 + 11.4))
    # bandes lumineuses (baies de serveurs) en façade sud et ouest
    bm = bmesh.new()
    for row in range(3):
        zz = 2.6 + row * 2.9
        for i in range(8):
            xx = -21 + i * 6
            bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((xx, -13.05, zz)) @ Matrix.Diagonal((4.6, 0.3, 1.3, 1)))
        for i in range(4):
            yy = -9 + i * 6
            bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((-24.05, yy, zz)) @ Matrix.Diagonal((0.3, 4.6, 1.3, 1)))
    obj_from_bm("DC_baies", bm, [DC_LIGHT], C_DC, loc=(x, y, z0))
    # annexe + groupes froids
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((16, 14, 7, 1)) @ Matrix.Translation((0, 0, 0.5)))
    obj_from_bm("DC_annexe", bm, [wall], C_DC, loc=(x + 34, y + 4, z0))
    blade_mat = principled("Pale", hexc("cfd8dc"), rough=0.5)
    for i in range(6):
        fx = x - 18 + i * 7.2
        fy = y + 4
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=2.8, radius2=2.8, depth=1.6,
                              matrix=Matrix.Translation((0, 0, 0.8)))
        obj_from_bm(f"DC_ventilo_{i}", bm, [dark], C_DC, loc=(fx, fy, z0 + 11.8))
        bm = bmesh.new()
        for k in range(3):
            M = Matrix.Rotation(k * 2 * math.pi / 3, 4, "Z") @ Matrix.Translation((1.2, 0, 0)) @ Matrix.Diagonal((2.3, 0.6, 0.15, 1))
            bmesh.ops.create_cube(bm, size=1, matrix=M)
        ob = obj_from_bm(f"DC_pales_{i}", bm, [blade_mat], C_DC, loc=(fx, fy, z0 + 13.75))
        FANS.append(ob)
    # vitesse des ventilateurs : normale, à fond (acte 1, fin), normale
    segs = [(1, 1.0), (F(20.0), 1.0), (F(20.5), 4.0), (F(30) - 1, 4.0), (F(30), 1.0), (TOTAL, 1.0)]
    for i, ob in enumerate(FANS):
        ang = i * 0.7
        kv(ob, "rotation_euler", 1, (0, 0, ang))
        for (f0, r0), (f1, r1) in zip(segs[:-1], segs[1:]):
            ang += (r0 + r1) / 2 * (f1 - f0) / FPS * 2 * math.pi
            kv(ob, "rotation_euler", f1, (0, 0, ang))
        set_interp(ob, "LINEAR")
    # baies : bleu calme -> orange "à fond" (acte 1) -> bleu ; acte 3 suit la charge
    b = bsdf(DC_LIGHT)
    col, st = b.inputs["Emission Color"], b.inputs["Emission Strength"]
    ksock(col, 1, (*hexc("5fd0ff"), 1))
    ksock(col, F(20.0), (*hexc("5fd0ff"), 1))
    ksock(col, F(20.6), (*hexc("ff4a1c"), 1))
    ksock(col, F(30) - 1, (*hexc("ff4a1c"), 1))
    ksock(col, F(30), (*hexc("5fd0ff"), 1))
    ksock(st, 1, 2.5)
    ksock(st, F(20.0), 2.5)
    f = F(20.6)
    hi = True
    while f < F(30) - 2:
        ksock(st, f, 3.2 if hi else 2.0)
        hi = not hi
        f += 5
    ksock(st, F(30) - 1, 3.0)
    ksock(st, F(30), 2.5)
    heat_fix(DC_LIGHT.node_tree)
    # enseigne
    m, _ = flat_mat("DC_enseigne", INK)
    text("DC_texte", "DATACENTER · IA", 2.2, m, C_DC, loc=(x - 8, y - 13.25, z0 + 8.7), rot=FACE_S)


# --------------------------------------------------------------------------- ciel : soleil, nuages
SUN_POS = Vector((123, 464, 150))
SUN_LAMP = None


def build_sky():
    global SUN_LAMP
    sun_mat = principled("Soleil", hexc("ffd34d"), emit=hexc("ffe27a"), estr=2.0)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=26)
    sun = obj_from_bm("Soleil_disque", bm, [sun_mat], C_SKY, loc=SUN_POS, smooth_shade=True)
    sun.visible_shadow = False
    sun.hide_render = False
    sun.keyframe_insert("hide_render", frame=1)
    sun.hide_render = True
    sun.keyframe_insert("hide_render", frame=F(36))
    sun.hide_render = False
    sun.keyframe_insert("hide_render", frame=F(90))
    s = bsdf(sun_mat).inputs["Emission Strength"]
    for f, v in ((1, 2.0), (F(6.0), 2.0), (F(9.0), 4.0), (F(30) - 1, 4.0), (F(30), 2.0)):
        ksock(s, f, v)
    for f, v in ((1, 1.0), (F(6.0), 1.0), (F(9.0), 1.35), (F(30) - 1, 1.35), (F(30), 1.0)):
        kv(sun, "scale", f, (v,) * 3)
    heat_fix(sun_mat.node_tree)
    for fc in fcurves_of(sun):
        for k in fc.keyframe_points:
            if int(k.co.x) == F(30) - 1:
                k.interpolation = "CONSTANT"
    # rayons (acte 1, canicule)
    ray_mat, ray_val = flat_mat("Rayons", hexc("ffd34d"), alpha=0.0)
    bm = bmesh.new()
    for i in range(14):
        a = i * 2 * math.pi / 14
        r0, r1, w = 34, 58, 5.5
        p = [(r0 * math.cos(a - 0.07), 0, r0 * math.sin(a - 0.07)), (r1 * math.cos(a), 0, r1 * math.sin(a)),
             (r0 * math.cos(a + 0.07), 0, r0 * math.sin(a + 0.07))]
        bm.faces.new([bm.verts.new(v) for v in p])
    rays = obj_from_bm("Soleil_rayons", bm, [ray_mat], C_SKY, loc=SUN_POS)
    rays.visible_shadow = False
    d = (Vector((0, -150, 30)) - SUN_POS).normalized()
    rays.rotation_euler = (0, 0, math.atan2(d.x, -d.y))
    fade(ray_val, F(6.5), F(30) - 1, 0.85, dur=20)
    kv(rays, "rotation_euler", 1, (0, 0, rays.rotation_euler.z))
    kv(rays, "rotation_euler", TOTAL, (0, 0.0, rays.rotation_euler.z))
    # rotation lente dans le plan du disque : on anime Y local via un parent
    rp = empty("Rayons_pivot", C_SKY, loc=SUN_POS)
    rays.parent = rp
    rays.location = (0, 0, 0)
    rp.rotation_euler = (0, 0, math.atan2(d.x, -d.y))
    rays.rotation_euler = (0, 0, 0)
    rays.animation_data_clear()
    kv(rays, "rotation_euler", 1, (0, 0, 0))
    kv(rays, "rotation_euler", TOTAL, (0, math.radians(300), 0))
    set_interp(rays, "LINEAR")
    # lampe soleil (sud-ouest, pour éclairer les faces vues par la caméra)
    ld = bpy.data.lights.new("Soleil_lampe", "SUN")
    ld.energy = 3.2
    ld.angle = math.radians(4)
    ld.color = hexc("fff4e0")
    lamp = bpy.data.objects.new("Soleil_lampe", ld)
    link(lamp, C_SKY)
    to_light = Vector((-0.62, -0.42, 0.66)).normalized()
    lamp.rotation_euler = to_light.to_track_quat("Z", "Y").to_euler()
    for f, v in ((1, 3.2), (F(6.0), 3.2), (F(12.0), 3.9), (F(30) - 1, 3.9), (F(30), 3.2)):
        kv(ld, "energy", f, v)
    for f, v in ((1, hexc("fff4e0")), (F(6.0), hexc("fff4e0")), (F(12.0), hexc("ffd9a8")), (F(30) - 1, hexc("ffd9a8")),
                 (F(30), hexc("fff4e0"))):
        kv(ld, "color", f, v)
    heat_fix(ld)
    SUN_LAMP = lamp
    # nuages : amas de sphères
    cloud_mat = principled("Nuage", hexc("e4ebf2"), rough=1.0, emit=hexc("eef6ff"), estr=0.1, spec=0.0)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    for f in bm.faces:
        f.smooth = True
    puff = bpy.data.meshes.new("Nuage_bouffee")
    bm.to_mesh(puff)
    bm.free()
    puff.materials.append(cloud_mat)
    clouds = [(-330, 330, 105, 1.0), (-140, 420, 140, 1.25), (-20, 330, 120, 0.9), (300, 340, 118, 1.0),
              (440, 420, 150, 1.2), (-470, 430, 150, 1.1), (235, 470, 182, 1.0), (40, 520, 230, 0.9)]
    for ci, (cx, cy, cz, s) in enumerate(clouds):
        root = empty(f"Nuage_{ci}", C_SKY, loc=(cx, cy, cz))
        for k in range(9):
            ob = bpy.data.objects.new(f"Nuage_{ci}_{k}", puff)
            link(ob, C_SKY)
            ob.parent = root
            ob.visible_shadow = False
            ang = k / 9 * 2 * math.pi
            rr = random.uniform(10, 26) * s
            r = random.uniform(12, 20) * s * (1.25 if k in (0, 4) else 1.0)
            ob.location = (math.cos(ang) * rr * 1.5, math.sin(ang) * rr * 0.5, random.uniform(-2, 10) * s)
            ob.scale = (r, r * 0.9, r * 0.8)
        kv(root, "location", 1, (cx, cy, cz))
        kv(root, "location", TOTAL, (cx + 55, cy, cz))
        set_interp(root, "LINEAR")


# --------------------------------------------------------------------------- étiquettes 3D (non éclairées)
def label3d(name, body, loc, size, c, face_to, fg=INK, bg=CARD, font=None, parent=None, pad=0.55):
    root = empty(name, c, loc=loc, parent=parent)
    root.rotation_euler = face_rot(loc, face_to) if face_to else FACE_S
    tm, tv = flat_mat(name + "_txt", fg)
    t = text(name + "_t", body, size, tm, c, font=font or FONT_BOLD, parent=root, loc=(0, 0, 0.05))
    bpy.context.view_layer.update()
    w = t.dimensions.x + 2 * pad * size
    h = size * 1.05 + pad * size
    bm, bv = flat_mat(name + "_bg", bg, alpha=0.93)
    card = rrect_obj(name + "_card", w, h, h / 2, bm, c, parent=root)
    card.location = (0, 0.0, 0)
    t.location = (0, -0.02 * size, 0.05)
    return root, (tv, bv)


# --------------------------------------------------------------------------- CAMÉRA
CAM_D = bpy.data.cameras.new("Camera")
CAM_D.lens = 35
CAM_D.sensor_width = 36
CAM_D.clip_start = 0.05
CAM_D.clip_end = 1600
CAM = link(bpy.data.objects.new("Camera", CAM_D), C_CAM)
TGT = empty("Camera_cible", C_CAM)
SC.camera = CAM
con = CAM.constraints.new("TRACK_TO")
con.target = TGT
con.track_axis = "TRACK_NEGATIVE_Z"
con.up_axis = "UP_Y"

STUDIO = Vector((0, -5000, 0))


def S(x, y, z):
    return (STUDIO.x + x, STUDIO.y + y, STUDIO.z + z)


# Plans : (sec début, sec fin, [(t, caméra, cible), ...])
SHOTS = [
    # ---- ACTE 1 — le problème (0–30 s)
    (0.0, 6.0, [(0, (-70, -215, 52), (55, 70, 14)), (1, (-48, -200, 47), (60, 70, 16))]),
    (6.0, 14.4, [(0, (-118, -128, 34), (-10, 40, 20)), (1, (-82, -100, 27), (0, 45, 22))]),
    (14.4, 18.4, [(0, (-66, -78, 30), (30, 75, 30)), (1, (-52, -66, 34), (30, 75, 32))]),
    (18.4, 22.0, [(0, (64, -26, 19), (128, 72, 30)), (1, (74, -18, 22), (130, 72, 33))]),
    (22.0, 25.6, [(0, (170, 4, 13), (213, 80, 9)), (1, (180, 14, 14), (213, 80, 9))]),
    (25.6, 30.0, [(0, (-150, -150, 105), (-60, 10, 0)), (1, (-115, -160, 98), (-40, 10, 0))]),
    # ---- ACTE 2 — comment ça marche (30–90 s)
    (30.0, 36.0, [(0, (-176, -78, 6.5), (-152, -42, 4)), (1, (-168, -72, 8), (-150, -40, 6))]),
    (36.0, 44.0, [(0, (-170, -95, 14), (-148, -35, 18)), (0.5, (-152, -104, 62), (-132, -28, 74)),
                  (1, (-128, -94, 121), (-112, -20, 114))]),
    (44.0, 52.0, [(0, (-150, -100, 130), (-112, -16, 116)), (1, (-142, -97, 129), (-110, -16, 115))]),
    (52.0, 64.0, [(0, (-50, -82, 116), (-38, -20, 110.5)), (1, (-37, -79, 115), (-38, -20, 110.5))]),
    (64.0, 76.0, [(0, (38, -102, 118), (46, -20, 112)), (1, (50, -99, 117), (46, -20, 112))]),
    (76.0, 84.0, [(0, (96, -62, 119), (112, -20, 113)), (1, (102, -54, 119), (112, -20, 113))]),
    (84.0, 90.0, [(0, (148, -78, 117), (164, -20, 116)), (1, (162, -66, 116), (164, -20, 116))]),
    # ---- ACTE 3 — résultats et valeur (90–150 s)
    (90.0, 100.0, [(0, S(-2, -60, 5.5), S(0, 0, 5.5)), (1, S(2, -57, 5.5), S(0, 0, 5.5))]),
    (100.0, 108.0, [(0, S(78, -60, 5.5), S(80, 0, 5.5)), (1, S(82, -58, 5.5), S(80, 0, 5.5))]),
    (108.0, 114.0, [(0, S(158, -52, 6), S(160, 0, 6.5)), (1, S(161, -50, 6), S(160, 0, 6.5))]),
    (114.0, 120.0, [(0, (164, -44, 37), (196, 62, 33)), (1, (167, -40, 37), (196, 62, 33))]),
    (120.0, 132.0, [(0, (167, -40, 37), (196, 62, 33)), (1, (171, -35, 37), (196, 62, 33))]),
    (132.0, 138.0, [(0, (-20, -170, 46), (70, 60, 18)), (1, (-40, -195, 52), (60, 60, 16))]),
    (138.0, 150.0, [(0, S(258, -48, 6), S(260, 0, 6)), (1, S(260, -46, 6), S(260, 0, 6))]),
]


def build_camera():
    flat_frames, cut_frames = set(), set()
    prev_end = None
    for s0, s1, wps in SHOTS:
        f0 = F(s0) if prev_end is None else prev_end + 1
        f1 = F(s1) - 1
        for t, cpos, tpos in wps:
            fr = int(round(f0 + t * (f1 - f0)))
            kv(CAM, "location", fr, cpos)
            kv(TGT, "location", fr, tpos)
        flat_frames.update((f0, f1))
        cut_frames.add(f1)
        prev_end = f1
    for ob in (CAM, TGT):
        for fc in fcurves_of(ob):
            kps = fc.keyframe_points
            for i, k in enumerate(kps):
                fr = int(round(k.co.x))
                if fr in flat_frames:
                    dl = (k.co.x - kps[i - 1].co.x) / 3 if i > 0 else 5
                    dr = (kps[i + 1].co.x - k.co.x) / 3 if i + 1 < len(kps) else 5
                    k.handle_left_type = "FREE"
                    k.handle_right_type = "FREE"
                    k.handle_left = (k.co.x - dl, k.co.y)
                    k.handle_right = (k.co.x + dr, k.co.y)
                if fr in cut_frames:
                    k.interpolation = "CONSTANT"
    # pas d'arbres devant les caméras
    for _, _, wps in SHOTS:
        for _, cpos, _ in wps:
            if cpos[1] > -1000:
                NO_TREE.append((cpos[0], cpos[1], 28))


build_camera()

# --------------------------------------------------------------------------- HUD (titres à l'écran)
HUD_D = 0.5
HW = 36 / 35 * HUD_D
HH = HW * 9 / 16
C_HUD = coll("HUD", C_CAM)


def hud_xy(u, v, dz=0.0):
    return (u * HW, v * HH, -HUD_D + dz)


def hud_block(name, title, sub, f_in, f_out, accent, u=-0.455, v=-0.40, ts=0.062, ss=0.036,
              anchor="LEFT", bg=CARD, fg=INK, sub_fg=MUTED, bg_alpha=0.94, dur=6):
    """Carte titre + sous-titre ancrée en (u, v) = coin bas-gauche (anchor LEFT)."""
    ts_, ss_ = ts * HH, ss * HH
    root = empty(name, C_HUD, parent=CAM)
    root.location = (0, 0, 0)
    tm, tv = flat_mat(name + "_tm", fg)
    t = text(name + "_titre", title, ts_, tm, C_HUD, font=FONT_BOLD, ax="LEFT", ay="BOTTOM_BASELINE", parent=root)
    objs = [t]
    vals = [(tv, 1.0)]
    s = None
    if sub:
        sm, sv = flat_mat(name + "_sm", sub_fg)
        s = text(name + "_sous", sub, ss_, sm, C_HUD, font=FONT_REG, ax="LEFT", ay="BOTTOM_BASELINE", parent=root)
        objs.append(s)
        vals.append((sv, 1.0))
    bpy.context.view_layer.update()
    pad = 0.032 * HH
    wmax = max(o.dimensions.x for o in objs)
    x0, y0 = u * HW, v * HH
    acc_w = 0.010 * HH
    if s:
        sb = y0 + pad + 0.28 * ss_
        tb = sb + 0.78 * ss_ + 0.026 * HH + 0.24 * ts_
    else:
        tb = y0 + pad + 0.26 * ts_
    top = tb + 0.74 * ts_ + pad
    W = wmax + 2 * pad + acc_w
    H = top - y0
    if anchor == "RIGHT":
        x0 -= W
    tx = x0 + acc_w + pad * 1.15
    t.location = (tx, tb, -HUD_D + 0.002)
    if s:
        s.location = (tx, sb, -HUD_D + 0.002)
    cm, cv = flat_mat(name + "_cm", bg, alpha=bg_alpha)
    card = rrect_obj(name + "_carte", W, H, 0.018 * HH, cm, C_HUD, loc=(x0 + W / 2, y0 + H / 2, -HUD_D), parent=root)
    am, av = flat_mat(name + "_am", accent)
    bar = rrect_obj(name + "_accent", acc_w, H, acc_w / 2, am, C_HUD,
                    loc=(x0 + acc_w / 2, y0 + H / 2, -HUD_D + 0.001), parent=root)
    vals += [(cv, bg_alpha), (av, 1.0)]
    for val, a in vals:
        fade(val, f_in, f_out, a, dur)
    for o in objs + [card, bar]:
        o.visible_shadow = False
        visible_range(o, f_in, f_out)
    # légère montée à l'apparition
    kv(root, "location", f_in, (0, -0.012 * HH, 0))
    kv(root, "location", f_in + dur + 4, (0, 0, 0))
    return root


def hud_tag(name, body, f_in, f_out, accent):
    """Pastille d'acte en haut à gauche."""
    sz = 0.030 * HH
    root = empty(name, C_HUD, parent=CAM)
    tm, tv = flat_mat(name + "_tm", WHITE)
    t = text(name + "_t", body, sz, tm, C_HUD, font=FONT_BOLD, ax="LEFT", ay="BOTTOM_BASELINE", parent=root)
    bpy.context.view_layer.update()
    pad = 0.022 * HH
    W = t.dimensions.x + 2 * pad
    H = sz * 0.75 + 2 * pad
    x0, y0 = -0.455 * HW, 0.43 * HH - H
    t.location = (x0 + pad, y0 + pad, -HUD_D + 0.002)
    pm, pv = flat_mat(name + "_pm", accent, alpha=0.95)
    p = rrect_obj(name + "_pill", W, H, H / 2, pm, C_HUD, loc=(x0 + W / 2, y0 + H / 2, -HUD_D), parent=root)
    for val, a in ((tv, 1), (pv, 0.95)):
        fade(val, f_in, f_out, a, 10)
    for o in (t, p):
        o.visible_shadow = False
        visible_range(o, f_in, f_out)


def hud_thermometer(f_in, f_out):
    """Thermomètre (qualitatif) : monte jusqu'au seuil réglementaire de 28 °C."""
    root = empty("Thermometre", C_HUD, parent=CAM)
    ux, vb, vt = 0.43, -0.22, 0.30
    x = ux * HW
    yb, yt = vb * HH, vt * HH
    tw = 0.050 * HH
    vals = []
    cm, cv = flat_mat("Thermo_tube", CARD, alpha=0.95)
    tube = rrect_obj("Thermo_tube", tw, yt - yb, tw / 2, cm, C_HUD, loc=(x, (yb + yt) / 2, -HUD_D), parent=root)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=32, radius=tw * 1.05)
    bulb_bg = obj_from_bm("Thermo_bulbe_fond", bm, [cm], C_HUD, loc=(x, yb, -HUD_D), parent=root)
    fm, fv = flat_mat("Thermo_liquide", WATER_COOL)
    em = fm.node_tree.nodes[fm["emit_node"]]
    for f, c in ((f_in, WATER_COOL), (F(9.0), hexc("f0b02a")), (F(13.2), BAD)):
        ksock(em.inputs["Color"], f, (*c, 1))
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=32, radius=tw * 0.72)
    bulb = obj_from_bm("Thermo_bulbe", bm, [fm], C_HUD, loc=(x, yb, -HUD_D + 0.001), parent=root)
    fill_h = (yt - yb) - tw * 0.6
    bm = bmesh.new()
    rrect(bm, tw * 0.5, fill_h, tw * 0.25, oy=fill_h / 2)
    fill = obj_from_bm("Thermo_colonne", bm, [fm], C_HUD, loc=(x, yb, -HUD_D + 0.0012), parent=root)
    level0, level1 = 0.30, 0.86
    kv(fill, "scale", f_in, (1, level0, 1))
    kv(fill, "scale", F(6.4), (1, level0, 1))
    kv(fill, "scale", F(13.2), (1, level1, 1))
    # repère du seuil
    ys = yb + level1 * fill_h
    rm, rv = flat_mat("Thermo_seuil", BAD)
    mark = rrect_obj("Thermo_seuil_trait", tw * 1.9, 0.006 * HH, 0.002 * HH, rm, C_HUD,
                     loc=(x, ys, -HUD_D + 0.0015), parent=root)
    lm, lv = flat_mat("Thermo_seuil_txt", INK)
    lab = text("Thermo_seuil_label", "seuil 28 °C", 0.034 * HH, lm, C_HUD, font=FONT_BOLD, ax="RIGHT", ay="CENTER",
               loc=(x - tw * 1.3, ys, -HUD_D + 0.002), parent=root)
    km, kv_ = flat_mat("Thermo_titre_txt", INK)
    lab2 = text("Thermo_titre", "Garonne", 0.032 * HH, km, C_HUD, font=FONT_BOLD, ax="CENTER", ay="BOTTOM_BASELINE",
                loc=(x, yt + 0.04 * HH, -HUD_D + 0.002), parent=root)
    # fond derrière les libellés pour la lisibilité
    gm, gv = flat_mat("Thermo_label_fond", CARD, alpha=0.9)
    bpy.context.view_layer.update()
    lw = lab.dimensions.x + 0.04 * HH
    lbg = rrect_obj("Thermo_label_carte", lw, 0.06 * HH, 0.03 * HH, gm, C_HUD,
                    loc=(x - tw * 1.3 - lw / 2 + 0.02 * HH, ys, -HUD_D + 0.0005), parent=root)
    l2w = lab2.dimensions.x + 0.04 * HH
    l2bg = rrect_obj("Thermo_titre_carte", l2w, 0.055 * HH, 0.027 * HH, gm, C_HUD,
                     loc=(x, yt + 0.052 * HH, -HUD_D + 0.0005), parent=root)
    for val, a in ((cv, 0.95), (fv, 1), (lv, 1), (kv_, 1), (gv, 0.9)):
        fade(val, f_in, f_out, a)
    # le repère du seuil clignote quand on l'atteint
    s = rv.outputs[0]
    ksock(s, f_in, 0)
    ksock(s, f_in + 8, 1)
    f = F(13.0)
    on = False
    while f < f_out - 10:
        ksock(s, f, 1.0 if on else 0.25)
        on = not on
        f += 6
    ksock(s, f_out, 0)
    for o in (tube, bulb_bg, bulb, fill, mark, lab, lab2, lbg, l2bg):
        o.visible_shadow = False
        visible_range(o, f_in, f_out)


# --------------------------------------------------------------------------- ACTE 1 : flèche de prix
def build_price_arrow():
    f_in, f_out = F(18.8), F(30) - 1
    root = empty("Prix_fleche", C_GRID, loc=(128, 58, 36))
    m = principled("Prix", hexc("e0452b"), rough=0.5, emit=hexc("ff5a3a"), estr=1.4)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, 0, 7)) @ Matrix.Diagonal((3.4, 3.4, 14, 1)))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=4, radius1=6.2, radius2=0, depth=7,
                          matrix=Matrix.Translation((0, 0, 17.5)) @ Matrix.Rotation(math.pi / 4, 4, "Z"))
    arrow = obj_from_bm("Prix_fleche_mesh", bm, [m], C_GRID, parent=root)
    arrow.visible_shadow = False
    kv(arrow, "scale", f_in, (0.001, 0.001, 0.001))
    kv(arrow, "scale", f_in + 6, (1, 1, 0.15))
    kv(arrow, "scale", F(21.0), (1, 1, 1.0))
    kv(arrow, "scale", F(22.0), (1, 1, 1.12))
    kv(arrow, "scale", F(30) - 1, (1, 1, 1.25))
    visible_range(arrow, f_in, f_out)
    lab, vals = label3d("Prix_label", "prix de l'électricité", (128, 56, 33.0), 2.6, C_GRID, (70, -20, 22),
                        fg=WHITE, bg=hexc("c93a24"))
    for v in vals:
        fade(v, f_in + 10, f_out, 1.0)
    for ch in lab.children:
        visible_range(ch, f_in, f_out)
        ch.visible_shadow = False


# --------------------------------------------------------------------------- ACTE 2 : pipeline de données
ACT2_F0, ACT2_F1 = F(30), F(90) - 1
ACT2_OBJS = []
PLATFORM = principled("Plateforme", hexc("ffffff"), rough=0.6)
PLATFORM_RIM = principled("Plateforme_bord", hexc("0b6f7a"), rough=0.5, emit=hexc("2fc6d6"), estr=0.8)
STREAM_MAT = principled("Flux", hexc("bff6ff"), rough=0.3, emit=DATA, estr=2.2)
STREAM_MAT_M = principled("Flux_meteo", hexc("fff2bf"), rough=0.3, emit=METEO, estr=2.2)


def reg(ob):
    ACT2_OBJS.append(ob)
    return ob


def platform(name, loc, r=10, parent=None):
    root = reg(empty(name, C_ACT2, loc=loc, parent=parent))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=r, radius2=r * 0.92, depth=1.2,
                          matrix=Matrix.Translation((0, 0, -0.6)))
    reg(obj_from_bm(name + "_disque", bm, [PLATFORM], C_ACT2, parent=root))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=False, segments=48, radius1=r * 1.01, radius2=r * 1.01, depth=0.35,
                          matrix=Matrix.Translation((0, 0, -0.1)))
    reg(obj_from_bm(name + "_bord", bm, [PLATFORM_RIM], C_ACT2, parent=root, smooth_shade=True))
    return root


def stream(name, pts, f_draw0, f_draw1, mat=STREAM_MAT, n_pulses=7, period=60, pulse_col=DATA, r=0.32):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 20
    cu.bevel_depth = r
    cu.bevel_resolution = 2
    cu.use_fill_caps = True
    cu.bevel_factor_mapping_end = "SPLINE"
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    cu.materials.append(mat)
    ob = reg(link(bpy.data.objects.new(name, cu), C_ACT2))
    ob.visible_shadow = False
    kv(cu, "bevel_factor_end", 1, 0.0)
    kv(cu, "bevel_factor_end", f_draw0, 0.0)
    kv(cu, "bevel_factor_end", f_draw1, 1.0)
    pm = principled(name + "_impulsion", WHITE, emit=pulse_col, estr=7.0)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r * 2.6)
    for f in bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(name + "_impulsion")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(pm)
    for i in range(n_pulses):
        p = reg(link(bpy.data.objects.new(f"{name}_imp{i}", me), C_ACT2))
        p.visible_shadow = False
        c = p.constraints.new("FOLLOW_PATH")
        c.target = ob
        c.use_fixed_location = True
        start = f_draw1 - period + int(i * period / n_pulses)
        c.offset_factor = 0.0
        c.keyframe_insert("offset_factor", frame=start)
        c.offset_factor = 1.0
        c.keyframe_insert("offset_factor", frame=start + period)
        for fc in fcurves_of(p):
            for k in fc.keyframe_points:
                k.interpolation = "LINEAR"
            fc.modifiers.new("CYCLES")
        kv(p, "scale", 1, (0.001,) * 3)
        kv(p, "scale", f_draw1, (0.001,) * 3)
        kv(p, "scale", f_draw1 + 6, (1,) * 3)
    return ob


def chart_curve(name, pts, mat, c, parent, r=0.18, f0=None, f1=None):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 12
    cu.bevel_depth = r
    cu.bevel_resolution = 2
    cu.use_fill_caps = True
    cu.bevel_factor_mapping_end = "SPLINE"
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(len(pts) - 1)
    for bp, p in zip(sp.bezier_points, pts):
        bp.co = p
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    cu.materials.append(mat)
    ob = link(bpy.data.objects.new(name, cu), c)
    ob.parent = parent
    ob.visible_shadow = False
    if f0 is not None:
        kv(cu, "bevel_factor_end", 1, 0.0)
        kv(cu, "bevel_factor_end", f0, 0.0)
        kv(cu, "bevel_factor_end", f1, 1.0)
    return ob


def wipe_mat(name, color, alpha, reveal_keys):
    """Matériau non éclairé révélé de gauche à droite (x objet < seuil animé)."""
    m, val = flat_mat(name, color, alpha=alpha)
    nt = m.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    lt = nt.nodes.new("ShaderNodeMath")
    lt.operation = "LESS_THAN"
    rv = nt.nodes.new("ShaderNodeValue")
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    nt.links.new(sep.outputs["X"], lt.inputs[0])
    nt.links.new(rv.outputs[0], lt.inputs[1])
    nt.links.new(lt.outputs[0], mul.inputs[0])
    nt.links.new(val.outputs[0], mul.inputs[1])
    mix = next(n for n in nt.nodes if n.type == "MIX_SHADER")
    nt.links.new(mul.outputs[0], mix.inputs[0])
    for f, v in reveal_keys:
        ksock(rv.outputs[0], f, v)
    return m


# -- prévision ILLUSTRATIVE (forme seulement, aucune valeur réelle) : médiane qui monte, fourchette qui s'élargit
ILL_MED = [0.30, 0.36, 0.43, 0.50, 0.57, 0.63, 0.68, 0.70, 0.69, 0.66]
ILL_THR = 0.74


def ill_band(h):
    return 0.05 + 0.024 * h


def phi(z):
    return 0.5 * (1 + math.erf(z / math.sqrt(2)))


def build_forecast_chart(name, parent, c, W, H, f_draw, with_labels=True, dark=False, wipe=True):
    """Graphique J+1…J+10 : fourchette q10–q90, médiane, seuil, P(T > seuil). Coordonnées locales X/Y."""
    ink = WHITE if dark else INK
    muted = hexc("9fb8bf") if dark else MUTED
    xs = [-W / 2 + W * (i + 0.5) / 10 for i in range(10)]
    y0 = -H / 2 + H * 0.36   # bas de la zone courbe
    y1 = H / 2 - H * 0.04
    def Y(v):
        return y0 + (y1 - y0) * v
    objs = []
    ax_m, _ = flat_mat(name + "_axe", muted)
    bm = bmesh.new()
    rrect(bm, W, H * 0.008 + 0.04, 0.02, oy=y0 - 0.15)
    objs.append(obj_from_bm(name + "_axe_x", bm, [ax_m], c, parent=parent))
    # fourchette
    q10 = [m - 1.2816 * ill_band(i + 1) / 1.2816 for i, m in enumerate(ILL_MED)]
    q90 = [m + ill_band(i + 1) for i, m in enumerate(ILL_MED)]
    q10 = [m - ill_band(i + 1) for i, m in enumerate(ILL_MED)]
    bm = bmesh.new()
    top = [bm.verts.new((x, Y(v), 0.02)) for x, v in zip(xs, q90)]
    bot = [bm.verts.new((x, Y(v), 0.02)) for x, v in zip(xs, q10)]
    for i in range(9):
        bm.faces.new((bot[i], bot[i + 1], top[i + 1], top[i]))
    reveal = [(1, -W), (f_draw, -W / 2 - 0.5), (f_draw + 50, W / 2 + 0.5)] if wipe else [(1, W)]
    band_m = wipe_mat(name + "_fourchette", hexc("3fb6c6"), 0.55, reveal)
    objs.append(obj_from_bm(name + "_fourchette", bm, [band_m], c, parent=parent))
    med_m, _ = flat_mat(name + "_mediane_m", RIVER if not dark else DATA)
    objs.append(chart_curve(name + "_mediane", [(x, Y(v), 0.08) for x, v in zip(xs, ILL_MED)], med_m, c, parent,
                            r=H * 0.012, f0=f_draw, f1=f_draw + 50))
    # seuil (tirets)
    thr_m, _ = flat_mat(name + "_seuil_m", BAD)
    bm = bmesh.new()
    n = 22
    for i in range(n):
        xa = -W / 2 + W * i / n
        rrect(bm, W / n * 0.6, H * 0.012, H * 0.004, ox=xa + W / n * 0.3, oy=Y(ILL_THR), z=0.1)
    objs.append(obj_from_bm(name + "_seuil", bm, [thr_m], c, parent=parent))
    # barres P(T > seuil) (cohérentes avec la fourchette illustrative)
    bar_m, _ = flat_mat(name + "_proba_m", HEAT)
    pb_h = H * 0.14
    pbase = -H / 2 + H * 0.06
    for i, (x, m) in enumerate(zip(xs, ILL_MED)):
        sd = ill_band(i + 1) / 1.2816
        p = 1 - phi((ILL_THR - m) / sd)
        bm = bmesh.new()
        hh = max(0.04, p * pb_h)
        rrect(bm, W / 10 * 0.5, hh, min(0.1, hh / 2), oy=hh / 2)
        b = obj_from_bm(f"{name}_proba_{i}", bm, [bar_m], c, parent=parent, loc=(x, pbase, 0.05))
        b.visible_shadow = False
        kv(b, "scale", 1, (1, 0.001, 1))
        kv(b, "scale", f_draw + 40 + i * 3, (1, 0.001, 1))
        kv(b, "scale", f_draw + 52 + i * 3, (1, 1, 1))
        objs.append(b)
    if with_labels:
        lm, _ = flat_mat(name + "_lbl", ink)
        lm2, _ = flat_mat(name + "_lbl2", muted)
        for i, x in enumerate(xs):
            objs.append(text(f"{name}_J{i+1}", f"J+{i+1}", H * 0.062, lm2, c, font=FONT_BOLD, parent=parent,
                             loc=(x, y0 - H * 0.07, 0.05)))
        objs.append(text(name + "_seuil_txt", "seuil", H * 0.07, thr_m, c, font=FONT_BOLD, ax="LEFT", parent=parent,
                         loc=(-W / 2, Y(ILL_THR) + H * 0.06, 0.05)))
        objs.append(text(name + "_proba_txt", "P(T > seuil)", H * 0.07, bar_m, c, font=FONT_BOLD, ax="LEFT",
                         parent=parent, loc=(-W / 2, pbase + pb_h * 0.55, 0.05)))
        objs.append(text(name + "_q_txt", "fourchette q10–q90", H * 0.066, lm2, c, font=FONT_BOLD, ax="CENTER",
                         parent=parent, loc=(xs[7], Y(q10[7]) - H * 0.07, 0.05)))
    for o in objs:
        o.visible_shadow = False
    return objs


def build_act2():
    T = dict(sensor=F(30.4), sat=F(37.6), ch=F(40.6), ts=F(51.0), ag=F(63.0), hu=F(75.2), db=F(83.4))
    ink_m, _ = flat_mat("A2_ink", INK)
    # 1. capteur dans la rivière
    sx = -150
    sy = ry(sx)
    sroot = reg(empty("A2_capteur", C_ACT2, loc=(sx, sy, WATER_Z)))
    buoy = principled("Bouee", hexc("ffcc33"), rough=0.5)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=1.6, radius2=1.6, depth=1.8,
                          matrix=Matrix.Translation((0, 0, 0.4)))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=1.4, radius2=0.3, depth=2.2,
                          matrix=Matrix.Translation((0, 0, 2.4)))
    reg(obj_from_bm("A2_bouee", bm, [buoy], C_ACT2, parent=sroot, smooth_shade=True))
    bm = bmesh.new()
    beam(bm, (0, 0, 3.4), (0, 0, 6.5), 0.18)
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.45, matrix=Matrix.Translation((0, 0, 6.7)))
    led = principled("Capteur_led", WHITE, emit=DATA, estr=6)
    reg(obj_from_bm("A2_antenne", bm, [led], C_ACT2, parent=sroot))
    ring_m, ring_v = flat_mat("A2_onde", DATA, alpha=0.0)
    for k in range(3):
        bm = bmesh.new()
        ring = bmesh.ops.create_circle(bm, cap_ends=False, segments=48, radius=1.0)
        ext = bmesh.ops.extrude_edge_only(bm, edges=bm.edges[:])
        for v in [e for e in ext["geom"] if isinstance(e, bmesh.types.BMVert)]:
            v.co *= 1.12
        rg = reg(obj_from_bm(f"A2_onde_{k}", bm, [ring_m], C_ACT2, parent=sroot, loc=(0, 0, 0.12)))
        rg.visible_shadow = False
        f0 = T["sensor"] + 10 + k * 15 - 45
        kv(rg, "scale", f0, (1.5, 1.5, 1))
        kv(rg, "scale", f0 + 45, (9, 9, 1))
        set_interp(rg, "LINEAR", cyclic=True)
    fade(ring_v, T["sensor"] + 5, ACT2_F1, 0.8)
    pop(sroot, T["sensor"], 14)
    l, vals = label3d("A2_lbl_capteur", "Capteur · Hub'Eau", (sx, sy, 10.5), 1.25, C_ACT2, (-170, -80, 8))
    for v in vals:
        fade(v, T["sensor"] + 12, F(44), 1)
    for ch in l.children:
        reg(ch)
    reg(l)
    # 2. satellite météo + nuage
    sat_pos = Vector((-132, -10, 124))
    sat = reg(empty("A2_satellite", C_ACT2, loc=sat_pos))
    gold = principled("Sat_corps", hexc("e8b84a"), rough=0.35, spec=0.6)
    panel = principled("Sat_panneau", hexc("1f4f9a"), rough=0.3, emit=hexc("2a6fd0"), estr=0.4, spec=0.7)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Diagonal((2.4, 2.4, 3.2, 1)))
    reg(obj_from_bm("A2_sat_corps", bm, [gold], C_ACT2, parent=sat))
    bm = bmesh.new()
    for sgn in (-1, 1):
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((sgn * 5.2, 0, 0)) @ Matrix.Diagonal((7, 2.6, 0.15, 1)))
    reg(obj_from_bm("A2_sat_panneaux", bm, [panel], C_ACT2, parent=sat))
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=1.6, radius2=0.2, depth=1.0,
                          matrix=Matrix.Translation((0, 0, -2.2)) @ Matrix.Rotation(math.pi, 4, "X"))
    reg(obj_from_bm("A2_sat_antenne", bm, [CONCRETE], C_ACT2, parent=sat, smooth_shade=True))
    sat.rotation_euler = (0.25, 0.15, 0.4)
    sat.scale = (1.8, 1.8, 1.8)
    kv(sat, "rotation_euler", T["sat"], (0.25, 0.15, 0.4))
    kv(sat, "rotation_euler", ACT2_F1, (0.25, 0.15, 1.3))
    pop(sat, T["sat"], 14, s=1.8)
    l, vals = label3d("A2_lbl_meteo", "Météo GFS · Open-Meteo", (sat_pos.x + 6, sat_pos.y - 4, sat_pos.z - 8), 2.0,
                      C_ACT2, (-128, -94, 121))
    for v in vals:
        fade(v, T["sat"] + 10, F(52), 1)
    for ch in l.children:
        reg(ch)
    reg(l)
    # 3. ClickHouse
    ch_pos = (-100, -20, 110)
    chp = platform("A2_clickhouse", ch_pos, r=9)
    ybar = principled("CH_barres", CHY, rough=0.5, emit=CHY, estr=0.25)
    hs = [7.5, 6.0, 8.5, 5.0, 7.0, 6.5]
    bars = []
    for i, hgt in enumerate(hs):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, 0, 0.5)) @ Matrix.Diagonal((1.3, 1.3, 1, 1)))
        b = reg(obj_from_bm(f"A2_ch_barre_{i}", bm, [ybar], C_ACT2, parent=chp, loc=(-4.5 + i * 1.8, 0, 0)))
        kv(b, "scale", 1, (1, 1, 0.3))
        kv(b, "scale", T["ch"] + 30, (1, 1, 0.3))
        kv(b, "scale", T["ch"] + 60 + i * 6, (1, 1, hgt))
        bars.append(b)
    pop(chp, T["ch"], 14)
    reg(text("A2_ch_titre", "ClickHouse", 3.4, ink_m, C_ACT2, font=FONT_BOLD, parent=chp, loc=(0, -2, 11.5),
             rot=FACE_S, extrude=0.12))
    # 4. Timestral : panneau de prévision
    ts_pos = (-38, -20, 114)
    tsp = reg(empty("A2_timestral", C_ACT2, loc=ts_pos))
    panel_m = principled("Panneau", hexc("ffffff"), rough=0.7, emit=hexc("ffffff"), estr=0.55)
    W, H = 36, 21
    pnl = reg(rrect_obj("A2_ts_panneau", W, H, 1.6, panel_m, C_ACT2, parent=tsp, rot=FACE_S, thick=0.6))
    pnl.location = (0, 0.0, 0)
    chart_root = reg(empty("A2_ts_graph", C_ACT2, parent=tsp, loc=(0, -0.08, -1.2)))
    chart_root.rotation_euler = FACE_S
    for o in build_forecast_chart("A2_ts", chart_root, C_ACT2, W * 0.84, H * 0.72, T["ts"] + 40):
        reg(o)
    reg(text("A2_ts_titre", "Timestral", 2.3, ink_m, C_ACT2, font=FONT_BOLD, parent=tsp,
             loc=(-W / 2 + 1.6, -0.1, H / 2 - 2.6), rot=FACE_S, ax="LEFT"))
    mm, _ = flat_mat("A2_ts_mention_m", MUTED)
    reg(text("A2_ts_mention", "illustration (forme, pas une vraie prévision)", 1.4, mm, C_ACT2, font=FONT_REG, parent=tsp,
             loc=(W / 2 - 1.6, -0.1, H / 2 - 2.3), rot=FACE_S, ax="RIGHT"))
    pop(tsp, T["ts"], 16)
    # 5. agents (ordre imposé) + Critique qui bloque
    ag_x = [14, 30, 46, 62, 78]
    names = ["Orchestrateur", "Données", "Prévision", "Critique", "Rédacteur"]
    agp = reg(empty("A2_agents", C_ACT2, loc=(46, -20, 108)))
    bm = bmesh.new()
    rrect(bm, 78, 12, 6)
    reg(obj_from_bm("A2_agents_socle", bm, [PLATFORM], C_ACT2, parent=agp, loc=(0, 0, -0.2)))
    lm, _ = flat_mat("A2_agent_lbl", INK)
    for i, (x, nm) in enumerate(zip(ag_x, names)):
        lx = x - 46
        am = principled(f"Agent_{i}", LLM, rough=0.45, emit=hexc("8c7ff0"), estr=0.0)
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=5.0, matrix=Matrix.Translation((0, 0, 2.6)))
        bmesh.ops.bevel(bm, geom=list(bm.verts) + list(bm.edges), offset=1.1, segments=3, affect="EDGES",
                        profile=0.5)
        ob = reg(obj_from_bm(f"A2_agent_{i}", bm, [am], C_ACT2, parent=agp, loc=(lx, 0, 0), smooth_shade=True))
        fa = T["ag"] + 30 + i * 22
        s = bsdf(am).inputs["Emission Strength"]
        ksock(s, 1, 0.0)
        ksock(s, fa, 0.0)
        ksock(s, fa + 6, 2.2)
        ksock(s, fa + 30, 0.5)
        kv(ob, "scale", fa, (1, 1, 1))
        kv(ob, "scale", fa + 5, (1.15, 1.15, 1.15))
        kv(ob, "scale", fa + 14, (1, 1, 1))
        reg(text(f"A2_agent_lbl_{i}", nm, 2.0, lm, C_ACT2, font=FONT_BOLD, parent=agp, loc=(lx, -3.6, 7.6),
                 rot=FACE_S))
        if i < 4:
            bm = bmesh.new()
            beam(bm, (lx + 3.1, 0, 2.6), (lx + 12.9, 0, 2.6), 0.5)
            reg(obj_from_bm(f"A2_lien_{i}", bm, [STREAM_MAT], C_ACT2, parent=agp))
    mistral_m, _ = flat_mat("A2_mistral_m", LLM)
    reg(text("A2_agents_titre", "Agents Mistral Large · ordre imposé", 2.2, mistral_m, C_ACT2, font=FONT_BOLD,
             parent=agp, loc=(-14, -3.2, 12.4), rot=FACE_S))
    # pastilles d'échéances au-dessus de la Critique : J+1…J+5 admises, J+6 et J+7 bloquées
    fcrit = T["ag"] + 30 + 3 * 22 + 8
    for k in range(7):
        px = ag_x[3] - 46 - 12 + k * 4.0
        pm = principled(f"Pastille_{k}", hexc("dfe6e8"), rough=0.6, emit=hexc("dfe6e8"), estr=0.6)
        bm = bmesh.new()
        rrect(bm, 3.5, 2.0, 1.0)
        pobj = reg(obj_from_bm(f"A2_pastille_{k}", bm, [pm], C_ACT2, parent=agp, loc=(px, -3.0, 16.0), rot=FACE_S))
        good = k < 5
        col = GOOD if good else BAD
        b = bsdf(pm)
        for sock in (b.inputs["Base Color"], b.inputs["Emission Color"]):
            ksock(sock, 1, (*hexc("dfe6e8"), 1))
            ksock(sock, fcrit + k * 4, (*hexc("dfe6e8"), 1))
            ksock(sock, fcrit + k * 4 + 5, (*col, 1))
        wm, _ = flat_mat(f"A2_pastille_txt_{k}", WHITE if True else INK)
        reg(text(f"A2_pastille_t_{k}", f"J+{k+1}", 1.0, wm, C_ACT2, font=FONT_BOLD, parent=agp,
                 loc=(px, -3.15, 15.95), rot=FACE_S))
        kv(pobj, "scale", 1, (0.001,) * 3)
        kv(pobj, "scale", T["ag"] + 20 + k * 3, (0.001,) * 3)
        kv(pobj, "scale", T["ag"] + 30 + k * 3, (1, 1, 1))
    # panneau "stop" de la Critique
    stop_m = principled("Stop", BAD, rough=0.5, emit=BAD, estr=0.8)
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, cap_ends=True, segments=8, radius=1.9)
    stop = reg(obj_from_bm("A2_stop", bm, [stop_m], C_ACT2, parent=agp, loc=(ag_x[3] - 46 + 6.5, -3.0, 7.0),
                           rot=(math.pi / 2, math.pi / 8, 0)))
    bm = bmesh.new()
    rrect(bm, 2.4, 0.55, 0.2)
    reg(obj_from_bm("A2_stop_barre", bm, [principled("Stop_blanc", WHITE, emit=WHITE, estr=1)], C_ACT2,
                    parent=stop, loc=(0, 0, 0.06)))
    pop(stop, fcrit + 26, 12)
    # trace Langfuse
    trace_m, _ = flat_mat("A2_trace_m", hexc("3a8ea0"))
    for i in range(5):
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=True, segments=16, radius=0.55)
        d = reg(obj_from_bm(f"A2_trace_pt_{i}", bm, [trace_m], C_ACT2, parent=agp,
                            loc=(ag_x[i] - 46, -6.2, -1.6), rot=FACE_S))
        pop(d, T["ag"] + 34 + i * 22, 8)
    bm = bmesh.new()
    rrect(bm, 64, 0.18, 0.09)
    reg(obj_from_bm("A2_trace_ligne", bm, [trace_m], C_ACT2, parent=agp, loc=(0, -6.15, -1.6), rot=FACE_S))
    reg(text("A2_trace_txt", "chaque étape tracée dans Langfuse", 1.7, trace_m, C_ACT2, font=FONT_BOLD,
             parent=agp, loc=(32, -7.0, -4.2), rot=FACE_S, ax="RIGHT"))
    pop(agp, T["ag"], 16)
    # 6. humain qui valide
    hu_pos = (112, -20, 110)
    hup = platform("A2_humain", hu_pos, r=8)
    skin = principled("Humain", hexc("e07a4a"), rough=0.6)
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.0,
                              matrix=Matrix.Translation((0, 0, 2.6)) @ Matrix.Diagonal((1.5, 1.2, 2.6, 1)))
    bmesh.ops.create_uvsphere(bm, u_segments=24, v_segments=12, radius=1.25, matrix=Matrix.Translation((0, 0, 6.6)))
    reg(obj_from_bm("A2_personne", bm, [skin], C_ACT2, parent=hup, loc=(-2.5, 0, 0), smooth_shade=True))
    check_m = principled("Coche", GOOD, rough=0.4, emit=GOOD, estr=1.2)
    cu = bpy.data.curves.new("A2_coche", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.55
    cu.bevel_resolution = 3
    cu.use_fill_caps = True
    cu.bevel_factor_mapping_end = "SPLINE"
    sp = cu.splines.new("POLY")
    sp.points.add(2)
    for p, co in zip(sp.points, ((-1.6, 0, 1.0), (0, 0, -0.8), (3.0, 0, 3.2))):
        p.co = (*co, 1)
    cu.materials.append(check_m)
    chk = reg(link(bpy.data.objects.new("A2_coche", cu), C_ACT2))
    chk.parent = hup
    chk.location = (3.4, -1.0, 6.0)
    kv(cu, "bevel_factor_end", 1, 0.0)
    kv(cu, "bevel_factor_end", T["hu"] + 60, 0.0)
    kv(cu, "bevel_factor_end", T["hu"] + 75, 1.0)
    mono_m, _ = flat_mat("A2_mono", WHITE)
    l, vals = label3d("A2_lbl_approve", "amont approve", (hu_pos[0], hu_pos[1] - 2, hu_pos[2] + 11.5), 1.3,
                      C_ACT2, (100, -58, 119), fg=WHITE, bg=INK, font=FONT_MONO)
    for v in vals:
        fade(v, T["hu"] + 40, ACT2_F1, 1)
    for ch in l.children:
        reg(ch)
    reg(l)
    pop(hup, T["hu"], 14)
    # 7. tableau de bord
    db_pos = (164, -20, 116)
    dbp = reg(empty("A2_dashboard", C_ACT2, loc=db_pos))
    frame_m = principled("Ecran_cadre", hexc("24333a"), rough=0.4)
    scr_m, _ = flat_mat("Ecran_fond", hexc("0f2a33"))
    Wd, Hd = 40, 23
    reg(rrect_obj("A2_db_cadre", Wd + 2, Hd + 2, 1.4, frame_m, C_ACT2, parent=dbp, rot=FACE_S, thick=0.8))
    scr = reg(rrect_obj("A2_db_ecran", Wd, Hd, 0.8, scr_m, C_ACT2, parent=dbp, rot=FACE_S))
    scr.location = (0, -0.05, 0)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, 0.5, -Hd / 2 - 5)) @ Matrix.Diagonal((2, 1.2, 9, 1)))
    reg(obj_from_bm("A2_db_pied", bm, [frame_m], C_ACT2, parent=dbp))
    ui = reg(empty("A2_db_ui", C_ACT2, parent=dbp, loc=(0, -0.15, 0)))
    ui.rotation_euler = FACE_S
    hdr_m, _ = flat_mat("UI_entete", RIVER)
    bm = bmesh.new()
    rrect(bm, Wd - 1.6, 2.4, 0.6)
    reg(obj_from_bm("A2_db_entete", bm, [hdr_m], C_ACT2, parent=ui, loc=(0, Hd / 2 - 2.2, 0.02)))
    wt, _ = flat_mat("UI_txt", WHITE)
    reg(text("A2_db_entete_t", "Amont · Golfech · Garonne", 1.2, wt, C_ACT2, font=FONT_BOLD, ax="LEFT", parent=ui,
             loc=(-Wd / 2 + 1.8, Hd / 2 - 2.2, 0.05)))
    card_m, _ = flat_mat("UI_carte", hexc("173a45"))
    bm = bmesh.new()
    rrect(bm, 24.5, 17.0, 0.6)
    reg(obj_from_bm("A2_db_carte_graph", bm, [card_m], C_ACT2, parent=ui, loc=(-6.4, -1.9, 0.02)))
    cr = reg(empty("A2_db_graph", C_ACT2, parent=ui, loc=(-6.4, -1.9, 0.06)))
    for o in build_forecast_chart("A2_db", cr, C_ACT2, 21, 14.5, T["db"] - 40, with_labels=True, dark=True,
                                  wipe=False):
        reg(o)
    cards = [("Risque J+1 … J+10", HEAT), ("Échéances admises", GOOD), ("Décision humaine", hexc("e07a4a"))]
    mt, _ = flat_mat("UI_txt2", hexc("cfe3e8"))
    for i, (lbl, col) in enumerate(cards):
        cy = 4.3 - i * 6.2
        bm = bmesh.new()
        rrect(bm, 12.2, 5.2, 0.6)
        reg(obj_from_bm(f"A2_db_kpi_{i}", bm, [card_m], C_ACT2, parent=ui, loc=(12.9, cy, 0.02)))
        cm_, _ = flat_mat(f"UI_kpi_{i}", col)
        bm = bmesh.new()
        rrect(bm, 0.5, 4.0, 0.25)
        reg(obj_from_bm(f"A2_db_kpi_acc_{i}", bm, [cm_], C_ACT2, parent=ui, loc=(7.3, cy, 0.04)))
        reg(text(f"A2_db_kpi_t_{i}", lbl, 0.82, mt, C_ACT2, font=FONT_BOLD, ax="LEFT", parent=ui,
                 loc=(8.1, cy + 1.0, 0.05)))
        bm = bmesh.new()
        for k in range(3 + i):
            rrect(bm, 1.6, 1.2, 0.3, ox=8.9 + k * 2.0, oy=cy - 1.0)
        reg(obj_from_bm(f"A2_db_kpi_p_{i}", bm, [cm_], C_ACT2, parent=ui, loc=(0, 0, 0.04)))
    pop(dbp, T["db"], 16)
    # flux de données (dessinés puis parcourus par des impulsions)
    reg(stream("A2_flux_eau", [(sx, sy, 3.0), (sx, sy, 24), (sx + 8, sy + 8, 70), (-118, -20, 108),
                               (ch_pos[0] - 8.5, ch_pos[1], ch_pos[2] + 1.0)], T["sensor"] + 25, T["ch"] + 2))
    reg(stream("A2_flux_meteo", [(sat_pos.x + 1, sat_pos.y, sat_pos.z - 3), (-122, -10, 124),
                                 (ch_pos[0] - 2, ch_pos[1] + 2, ch_pos[2] + 9)], T["sat"] + 14, T["ch"] + 22,
               mat=STREAM_MAT_M, pulse_col=METEO))
    reg(stream("A2_flux_ch_ts", [(ch_pos[0] + 9, ch_pos[1], ch_pos[2] + 1.0), (-78, -20, 114),
                                 (ts_pos[0] - W / 2 - 0.5, ts_pos[1], ts_pos[2])], T["ts"] - 70, T["ts"] - 4))
    reg(stream("A2_flux_ts_ag", [(ts_pos[0] + W / 2 + 0.5, ts_pos[1], ts_pos[2]), (-5, -20, 111.5),
                                 (14 - 3.5, -20, 110.6)], T["ag"] - 60, T["ag"] - 4))
    reg(stream("A2_flux_ag_hu", [(78 + 3.5, -20, 110.6), (95, -20, 111), (hu_pos[0] - 8, hu_pos[1], hu_pos[2] + 1)],
               T["hu"] - 50, T["hu"] - 4))
    reg(stream("A2_flux_hu_db", [(hu_pos[0] + 8, hu_pos[1], hu_pos[2] + 1), (132, -20, 113),
                                 (db_pos[0] - Wd / 2 - 1, db_pos[1], db_pos[2])], T["db"] - 50, T["db"] - 4,
               pulse_col=hexc("8df5b0")))
    # visible uniquement pendant l'acte 2
    seen = set()
    for ob in ACT2_OBJS:
        if ob.name in seen:
            continue
        seen.add(ob.name)
        visible_range(ob, ACT2_F0, ACT2_F1)


# --------------------------------------------------------------------------- ACTE 3 : studio des résultats
TS_COL = RIVER
PERS_COL = hexc("6f7d83")


def build_studio():
    c = C_STUDIO
    # fond (non éclairé, dégradé doux)
    m = bpy.data.materials.new("Studio_fond")
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    mr = nt.nodes.new("ShaderNodeMapRange")
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    nt.links.new(sep.outputs["Y"], mr.inputs["Value"])
    mr.inputs["From Min"].default_value = -40
    mr.inputs["From Max"].default_value = 60
    nt.links.new(mr.outputs[0], ramp.inputs[0])
    ramp.color_ramp.elements[0].color = (*hexc("e3eef0"), 1)
    ramp.color_ramp.elements[1].color = (*hexc("f7fafa"), 1)
    nt.links.new(ramp.outputs[0], em.inputs["Color"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    bm = bmesh.new()
    rrect(bm, 900, 200, 1)
    bd = obj_from_bm("Studio_fond", bm, [m], c, loc=S(150, 60, 20), rot=FACE_S)
    bd.visible_shadow = False
    # lumière de studio (portée limitée)
    ld = bpy.data.lights.new("Studio_lumiere", "AREA")
    ld.shape = "RECTANGLE"
    ld.size, ld.size_y = 420, 120
    ld.energy = 3.5e5
    ld.use_custom_distance = True
    ld.cutoff_distance = 400
    lo = link(bpy.data.objects.new("Studio_lumiere", ld), c)
    lo.location = S(150, -70, 70)
    lo.rotation_euler = (Vector((0, 70, -60)).normalized()).to_track_quat("-Z", "Y").to_euler()
    lo.rotation_euler = (math.radians(48), 0, 0)
    ink, _ = flat_mat("St_ink", INK)
    muted, _ = flat_mat("St_muted", MUTED)
    tsm = principled("St_timestral", TS_COL, rough=0.5, emit=TS_COL, estr=0.25)
    pm = principled("St_persistance", PERS_COL, rough=0.7, emit=PERS_COL, estr=0.1, spec=0.1)
    tsf, _ = flat_mat("St_ts_flat", TS_COL)
    pf, _ = flat_mat("St_pers_flat", hexc("7d8b91"))
    f0 = F(90)

    def bar(name, x, hgt, mat, fstart, w=4.0, parent=None):
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, 0, 0.5)) @ Matrix.Diagonal((w, 2.2, 1, 1)))
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.12, segments=2, affect="EDGES")
        ob = obj_from_bm(name, bm, [mat], c, loc=S(x, 0, 0))
        kv(ob, "scale", 1, (1, 1, 0.001))
        kv(ob, "scale", fstart, (1, 1, 0.001))
        kv(ob, "scale", fstart + 22, (1, 1, hgt * 1.04))
        kv(ob, "scale", fstart + 28, (1, 1, hgt))
        return ob

    def pop_text(ob, f):
        kv(ob, "scale", 1, (0.001,) * 3)
        kv(ob, "scale", f, (0.001,) * 3)
        kv(ob, "scale", f + 8, (1.1,) * 3)
        kv(ob, "scale", f + 12, (1,) * 3)

    # sol (ligne de base)
    bm = bmesh.new()
    rrect(bm, 40, 0.18, 0.09)
    obj_from_bm("St_base_A", bm, [muted], c, loc=S(0, -1.2, 0), rot=FACE_S)
    # groupe A : MAE J+1 et Brier J+1 (valeurs réelles du README)
    ka, kb = 11.0, 120.0
    vals = [("MAE_ts", -11.5, 0.632, ka, tsm, "0,63 °C", tsf), ("MAE_p", -6.5, 0.905, ka, pm, "0,90 °C", pf),
            ("Brier_ts", 6.5, 0.0360, kb, tsm, "0,036", tsf), ("Brier_p", 11.5, 0.0820, kb, pm, "0,082", pf)]
    for i, (nm, x, v, k, mat, lbl, lm) in enumerate(vals):
        fs = f0 + 10 + (i % 2) * 8 + (i // 2) * 50
        bar("St_" + nm, x, v * k, mat, fs)
        t = text("St_val_" + nm, lbl, 1.9, lm, c, font=FONT_NUM, loc=S(x, -1.5, v * k + 1.6), rot=FACE_S)
        pop_text(t, fs + 24)
    t1 = text("St_cap_mae", "Erreur moyenne à J+1", 1.3, ink, c, font=FONT_BOLD, loc=S(-9, -1.5, -1.5), rot=FACE_S)
    t2 = text("St_cap_brier", "Score de Brier à J+1", 1.3, ink, c, font=FONT_BOLD, loc=S(9, -1.5, -1.5), rot=FACE_S)
    t3 = text("St_cap_brier2", "seuil proxy 25 °C", 1.0, muted, c, font=FONT_REG, loc=S(9, -1.5, -2.9), rot=FACE_S)
    t4 = text("St_cap_mae2", "MAE, en °C", 1.0, muted, c, font=FONT_REG, loc=S(-9, -1.5, -2.9), rot=FACE_S)
    for t in (t1, t2, t3, t4):
        pop_text(t, f0 + 4)
    # légende
    for i, (lbl, mat) in enumerate((("Timestral (+ météo GFS)", tsf), ("Persistance (dernière mesure)", pf))):
        bm = bmesh.new()
        rrect(bm, 1.3, 1.3, 0.3)
        sq = obj_from_bm(f"St_leg_sq_{i}", bm, [mat], c, loc=S(-17 + i * 17, -1.5, 15.7), rot=FACE_S)
        tl = text(f"St_leg_{i}", lbl, 1.3, ink, c, font=FONT_BOLD, ax="LEFT", loc=S(-16 + i * 17, -1.5, 15.25),
                  rot=FACE_S)
        pop_text(sq, f0 + 2)
        pop_text(tl, f0 + 2)
    tb = text("St_mieux", "plus bas = meilleur", 1.25, muted, c, font=FONT_REG, ax="LEFT", loc=S(-17, -1.5, 13.6),
              rot=FACE_S)
    pop_text(tb, f0 + 6)
    # groupe B : MAE par échéance (README, tableau du backtest)
    gx = 80
    fB = F(100)
    data = [("J+1", 0.632, 0.905), ("J+3", 0.924, 1.370), ("J+5", 1.083, 1.664), ("J+7", 1.227, 1.845),
            ("J+10", 1.495, 2.110)]
    kB = 5.2
    bm = bmesh.new()
    rrect(bm, 46, 0.18, 0.09)
    obj_from_bm("St_base_B", bm, [muted], c, loc=S(gx, -1.2, 0), rot=FACE_S)
    for i, (lbl, a, b) in enumerate(data):
        xc = gx - 18 + i * 9
        fs = fB + 14 + i * 8
        bar(f"St_B_ts_{i}", xc - 1.45, a * kB, tsm, fs, w=2.7)
        bar(f"St_B_p_{i}", xc + 1.45, b * kB, pm, fs + 3, w=2.7)
        ta = text(f"St_B_vts_{i}", f"{a:.3f}".replace(".", ","), 1.05, tsf, c, font=FONT_NUM,
                  loc=S(xc - 1.45, -1.5, a * kB + 0.9), rot=FACE_S)
        tb_ = text(f"St_B_vp_{i}", f"{b:.3f}".replace(".", ","), 1.05, pf, c, font=FONT_NUM,
                   loc=S(xc + 1.45, -1.5, b * kB + 0.9), rot=FACE_S)
        tj = text(f"St_B_j_{i}", lbl, 1.3, ink, c, font=FONT_BOLD, loc=S(xc, -1.5, -1.6), rot=FACE_S)
        for t in (ta, tb_):
            pop_text(t, fs + 24)
        pop_text(tj, fB + 8)
    tt = text("St_B_titre", "Erreur moyenne (°C) par échéance · n = 244 à chaque échéance", 1.45, ink, c,
              font=FONT_BOLD, loc=S(gx, -1.5, 15.3), rot=FACE_S)
    pop_text(tt, fB + 6)
    for i, (lbl, mat) in enumerate((("Timestral", tsf), ("Persistance", pf))):
        bm = bmesh.new()
        rrect(bm, 1.0, 1.0, 0.25)
        sq = obj_from_bm(f"St_B_leg_sq_{i}", bm, [mat], c, loc=S(gx - 8 + i * 10, -1.5, 13.4), rot=FACE_S)
        tl = text(f"St_B_leg_{i}", lbl, 1.25, ink, c, font=FONT_BOLD, ax="LEFT",
                  loc=S(gx - 7.1 + i * 10, -1.5, 13.07), rot=FACE_S)
        pop_text(sq, fB + 10)
        pop_text(tl, fB + 10)
    # groupe C : limites assumées
    gx = 160
    fC = F(108)
    th = text("St_C_titre", "Limites assumées", 2.2, ink, c, font=FONT_BOLD, ax="LEFT", loc=S(gx - 20, -1.5, 13),
              rot=FACE_S)
    pop_text(th, fC + 6)
    lines = ["Mesuré sur une station proxy amont (St-Aignan) :",
             "le seuil de 28 °C n'y a jamais été atteint en 2022–2023.",
             "Le début de l'épisode d'août 2023 n'a pas été anticipé.",
             "Les euros ne sont pas calculés : la valeur client reste un scénario."]
    zs = [9.0, 7.3, 4.6, 1.9]
    for i, (ln, z) in enumerate(zip(lines, zs)):
        tl = text(f"St_C_l{i}", ln, 1.15, ink if i != 1 else muted, c, font=FONT_REG if i == 1 else FONT_BOLD,
                  ax="LEFT", loc=S(gx - 18.5, -1.5, z), rot=FACE_S)
        pop_text(tl, fC + 14 + i * 10)
        if i != 1:
            bm = bmesh.new()
            bmesh.ops.create_circle(bm, cap_ends=True, segments=16, radius=0.35)
            dot = obj_from_bm(f"St_C_dot{i}", bm, [principled(f"St_dot{i}", HEAT, emit=HEAT, estr=0.6)], c,
                              loc=S(gx - 19.4, -1.5, z + 0.4), rot=FACE_S)
            pop_text(dot, fC + 14 + i * 10)
    # groupe D : carte titre + fin sobre
    gx = 260
    fD = F(138)
    fE = F(144)
    # logo de l'intro : anneau de 8 petits carrés (grille 4×4), puis « AMONT » en capitales espacées
    ring = [(1, 0), (2, 0), (0, 1), (3, 1), (0, 2), (3, 2), (1, 3), (2, 3)]
    pitch, sq = 1.05, 0.66
    order = [0, 1, 3, 5, 7, 6, 4, 2]  # apparition en tournant
    for k, idx in enumerate(order):
        gx_, gy_ = ring[idx]
        qm, qv = flat_mat(f"St_logo_{k}", INK)
        bm = bmesh.new()
        rrect(bm, sq, sq, 0.02)
        obj_from_bm(f"St_D_logo_{k}", bm, [qm], c,
                    loc=S(gx + (gx_ - 1.5) * pitch, -1.5, 11.2 - (gy_ - 1.5) * pitch), rot=FACE_S)
        fade(qv, fD + 2 + k * 3, fE + 18, 1.0, dur=4)
    tm, tv = flat_mat("St_titre_m", INK)
    ttl = text("St_D_titre", "AMONT", 4.0, tm, c, font=FONT_BOLD, loc=S(gx, -1.5, 4.6), rot=FACE_S)
    ttl.data.space_character = 1.55
    sm, sv = flat_mat("St_sous_m", RIVER)
    sub = text("St_D_sous", "ANTICIPER L'ÉLECTRICITÉ, EN AMONT.", 1.15, sm, c, font=FONT_BOLD,
               loc=S(gx, -1.5, 1.4), rot=FACE_S)
    sub.data.space_character = 1.5
    fade(tv, fD + 22, fE + 18, 1.0, dur=14)
    fade(sv, fD + 34, fE + 18, 1.0, dur=14)
    # fin : fond sobre, mention de la démo live (tenue ~4 s)
    lm, lv = flat_mat("St_E_m", MUTED)
    live = text("St_E_live", "Place à la démo : le tableau de bord en direct", 1.5, lm, c, font=FONT_BOLD,
                loc=S(gx, -1.5, 6.0), rot=FACE_S)
    fade(lv, fE + 24, TOTAL, 1.0, dur=14)
    km, kv_ = flat_mat("St_E_marque", hexc("9fb2b8"))
    mark = text("St_E_marque", "Amont · hackathon Mistral · 5 déc. 2026", 0.9, km, c, font=FONT_REG,
                loc=S(gx, -1.5, -4.2), rot=FACE_S)
    fade(kv_, fE + 30, TOTAL, 1.0, dur=14)
    # le studio n'est visible que pendant l'acte 3
    for ob in list(c.all_objects):
        if ob.type in ("MESH", "FONT", "CURVE"):
            ob.visible_shadow = False


# --------------------------------------------------------------------------- ACTE 3 : valeur pour le datacenter
RISK_ILL = [0.10, 0.12, 0.16, 0.24, 0.40, 0.66, 0.86, 0.78, 0.48, 0.28]
LOAD_NAIVE = [0.70] * 10
LOAD_SMART = [0.90, 0.94, 0.94, 0.88, 0.66, 0.38, 0.32, 0.38, 0.62, 0.80]


def build_value():
    c = C_VALUE
    f0, f1 = F(114), F(132) - 1
    pos = (190, 60, 40)
    root = empty("V_panneau", c, loc=pos)
    root.rotation_euler = face_rot(pos, (169, -38, 37))
    root.rotation_euler.x = math.pi / 2
    W, H = 50, 28
    panel_m = principled("V_fond", hexc("ffffff"), rough=0.7, emit=hexc("ffffff"), estr=0.6)
    rrect_obj("V_fond", W, H, 1.6, panel_m, c, parent=root, thick=0.6)
    gr = empty("V_graph", c, parent=root, loc=(0, 0, 0.05))
    cw, chh = W * 0.86, H * 0.52
    xs = [-cw / 2 + cw * (i + 0.5) / 10 for i in range(10)]
    yb = -H / 2 + H * 0.24
    def Y(v):
        return yb + chh * v
    ink, _ = flat_mat("V_ink", INK)
    muted, _ = flat_mat("V_muted", MUTED)
    bm = bmesh.new()
    rrect(bm, cw + 2, 0.16, 0.08, oy=yb - 0.3)
    obj_from_bm("V_axe", bm, [muted], c, parent=gr)
    for i, x in enumerate(xs):
        text(f"V_J{i+1}", f"J+{i+1}", 1.9, muted, c, font=FONT_BOLD, parent=gr, loc=(x, yb - 2.1, 0.05))
    # zone de risque (orange) — illustrative
    risk_m, _ = flat_mat("V_risque_m", HEAT)
    fill_m = wipe_mat("V_risque_fill", HEAT, 0.3, [(1, -cw), (f0 + 10, -cw / 2 - 1), (f0 + 60, cw / 2 + 1)])
    bm = bmesh.new()
    tops = [bm.verts.new((x, Y(v), 0.02)) for x, v in zip(xs, RISK_ILL)]
    bots = [bm.verts.new((x, yb - 0.2, 0.02)) for x in xs]
    for i in range(9):
        bm.faces.new((bots[i], bots[i + 1], tops[i + 1], tops[i]))
    obj_from_bm("V_risque_aire", bm, [fill_m], c, parent=gr)
    chart_curve("V_risque", [(x, Y(v), 0.1) for x, v in zip(xs, RISK_ILL)], risk_m, c, gr, r=0.28,
                f0=f0 + 10, f1=f0 + 60)
    # courbe de charge (bleue) : plate puis déplacée (pousser avant, réduire pendant le pic)
    load_m, load_v = flat_mat("V_charge_m", hexc("2f6db5"))
    fade(load_v, f0 + 40, f1, 1.0, dur=12)
    cu = bpy.data.curves.new("V_charge", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.34
    cu.bevel_resolution = 2
    cu.use_fill_caps = True
    sp = cu.splines.new("POLY")
    sp.points.add(9)
    fa, fb = F(118.2), F(121.5)
    fc_, fd = F(122.4), F(126.0)
    for i, p in enumerate(sp.points):
        p.co = (xs[i], Y(LOAD_NAIVE[i]), 0.14, 1)
        p.keyframe_insert("co", frame=fa)
        # 1) pousser quand c'est calme (J+1…J+4)
        v = LOAD_SMART[i] if i < 4 else LOAD_NAIVE[i]
        p.co = (xs[i], Y(v), 0.14, 1)
        p.keyframe_insert("co", frame=fb)
        p.keyframe_insert("co", frame=fc_)
        # 2) réduire pendant le pic prévu
        p.co = (xs[i], Y(LOAD_SMART[i]), 0.14, 1)
        p.keyframe_insert("co", frame=fd)
    cu.materials.append(load_m)
    lo = link(bpy.data.objects.new("V_charge", cu), c)
    lo.parent = gr
    lo.visible_shadow = False
    # repère "achat anticipé" (J+3…J+5)
    buy_m, buy_v = flat_mat("V_achat", GOOD, alpha=0.0)
    bm = bmesh.new()
    rrect(bm, xs[4] - xs[2] + 3.6, chh + 0.6, 0.6, ox=(xs[2] + xs[4]) / 2, oy=yb + chh / 2 + 0.1)
    obj_from_bm("V_achat_zone", bm, [buy_m], c, parent=gr, loc=(0, 0, 0.01))
    fade(buy_v, fc_ + 4, f1, 0.3, dur=12)
    bt_m, bt_v = flat_mat("V_achat_txt", GOOD, alpha=0.0)
    text("V_achat_t", "acheter en avance", 1.9, bt_m, c, font=FONT_BOLD, parent=gr,
         loc=((xs[2] + xs[4]) / 2, yb + 1.4, 0.08))
    fade(bt_v, fc_ + 8, f1, 1.0, dur=12)
    # légende + mention illustrative
    for i, (lbl, m_) in enumerate((("risque de pic (prévu par Amont)", risk_m), ("charge du datacenter", load_m))):
        bm = bmesh.new()
        rrect(bm, 2.6, 0.7, 0.35)
        obj_from_bm(f"V_leg_sq_{i}", bm, [m_], c, parent=gr, loc=(-cw / 2 + 1.3 + i * 25, H / 2 - 2.4, 0.05))
        text(f"V_leg_{i}", lbl, 2.0, ink, c, font=FONT_BOLD, ax="LEFT", parent=gr,
             loc=(-cw / 2 + 3.2 + i * 25, H / 2 - 2.95, 0.05))
    ill_m, _ = flat_mat("V_ill", BAD)
    text("V_ill_t", "scénario illustratif · aucun prix calculé", 1.8, ill_m, c, font=FONT_BOLD, ax="RIGHT",
         parent=gr, loc=(cw / 2 + 1, -H / 2 + 1.1, 0.05))
    pop(root, f0, 16)
    for ob in [root] + list(root.children_recursive):
        ob.visible_shadow = False
        visible_range(ob, f0, f1)
    # luminosité du datacenter : suit la charge (acte 3)
    b = bsdf(DC_LIGHT)
    st = b.inputs["Emission Strength"]
    ksock(st, f0, 2.5)
    ksock(st, fa, 2.5)
    ksock(st, fb, 4.5)
    ksock(st, fc_, 4.5)
    ksock(st, fd, 1.0)
    ksock(st, f1, 1.0)
    ksock(st, f1 + 1, 2.5)


# --------------------------------------------------------------------------- titres à l'écran (tous actes)
def build_titles():
    A1, A2, A3 = HEAT, RIVER, hexc("2f6db5")
    hud_tag("Tag_acte1", "1 · LE PROBLÈME", 1, F(30) - 1, A1)
    hud_tag("Tag_acte2", "2 · COMMENT ÇA MARCHE", F(30), F(90) - 1, A2)
    hud_tag("Tag_acte3", "3 · RÉSULTATS ET VALEUR", F(90), F(138) - 1, A3)
    T = [
        # acte 1
        ("T1", "Le fleuve refroidit la centrale", "Golfech, sur la Garonne", 0.4, 5.9, A1),
        ("T2", "Le soleil cogne, le fleuve chauffe", "Au-delà du seuil, la centrale doit réduire sa production",
         6.4, 14.3, A1),
        ("T3", "La centrale ralentit", "Le panache faiblit, l'offre d'électricité baisse", 14.6, 18.3, A1),
        ("T4", "… et le prix de l'électricité flambe", "Moins d'offre au moment où tout le monde climatise",
         18.6, 21.9, A1),
        ("T5", "Le datacenter tourne à fond, au mauvais moment",
         "Les gros consommateurs le découvrent trop tard", 22.2, 25.5, A1),
        ("T6", "Notre pari : l'eau comme signal avancé", "Trois sources publiques, collectées et figées",
         25.8, 29.9, A1),
        # acte 2
        ("U1", "1. Mesurer le fleuve", "Température de la Garonne · Hub'Eau, station St-Aignan", 30.3, 35.9, A2),
        ("U2", "2. Ajouter la météo prévue", "Prévisions de température de l'air GFS · Open-Meteo", 36.3, 43.9, A2),
        ("U3", "3. Tout stocker dans ClickHouse", "Données figées, provenance, chaque prévision datée",
         44.3, 51.9, A2),
        ("U4", "4. Timestral prévoit J+1 … J+10", "Fourchette q10–q90 et probabilité de dépasser le seuil",
         52.3, 63.9, A2),
        ("U5", "5. Cinq agents Mistral, dans un ordre imposé", "Les nombres viennent du SQL, jamais du LLM",
         64.3, 69.6, A2),
        ("U6", "La Critique bloque l'incertain", "Échéances trop incertaines : refusées, pas maquillées",
         69.9, 75.9, A2),
        ("U7", "6. Un humain valide", "Aucune action sans « amont approve »", 76.3, 83.9, A2),
        ("U8", "7. Le tableau de bord", "Prévision, décision, trace complète", 84.3, 89.9, A2),
        # acte 3
        ("V1", "Testé sur les étés 2022 et 2023", "Backtest Golfech · 244 émissions par échéance", 90.3, 99.9, A3),
        ("V2", "Meilleur que la persistance, de J+1 à J+10", "Erreur moyenne plus basse à chaque échéance",
         100.3, 107.9, A3),
        ("V3", "Et ce qu'on ne sait pas encore", "Dit à l'écran, pas caché", 108.3, 113.9, A3),
        ("V4", "Amont voit venir le pic de risque", "Probabilité de dépassement, jour par jour", 114.3, 118.0, A3),
        ("V5", "Pousser la charge quand c'est calme", "Entraînements lancés avant la vague de chaleur",
         118.3, 122.2, A3),
        ("V6", "Réduire ou acheter en avance avant le pic", "Proposition validée par un humain", 122.5, 131.9, A3),
        ("V7", "Décider à l'avance, pas dans l'urgence", "Électricité, fleuve, centrale : tout est lié",
         132.3, 137.9, A3),
    ]
    for name, t, s, a, b, acc in T:
        v = -0.42
        if name in ("V1", "V2", "V3"):
            v = -0.475
        hud_block(name, t, s, F(a), F(b), acc, v=v)
    # cartes "sources" (acte 1, fin)
    src = [("Hub'Eau", "température de la Garonne", WATER_COOL),
           ("Météo GFS", "prévisions d'air · Open-Meteo", hexc("e0a82e")),
           ("Seuils des centrales", "Golfech : 28 °C (arrêté de 2006)", BAD)]
    for i, (t, s, col) in enumerate(src):
        hud_block(f"Src{i}", t, s, F(26.4 + i * 0.5), F(29.9), col, u=-0.455 + i * 0.31, v=0.17,
                  ts=0.048, ss=0.032)
    hud_thermometer(F(6.4), F(14.3))


# =========================================================================== CONSTRUCTION
build_trees()
build_plant()
build_grid()
build_datacenter()
build_sky()
build_price_arrow()
build_act2()
build_studio()
build_value()
build_titles()

# Étiquettes de l'acte 1 (plan large)
for nm, body, loc, f_in, f_out in (("L_golfech", "Centrale de Golfech", (32, 60, 64), F(0.6), F(5.9)),
                                   ("L_garonne", "Garonne", (100, ry(100) - 6, 7), F(0.9), F(5.9)),
                                   ("L_dc", "Datacenter", (212, 82, 27), F(1.2), F(5.9))):
    l, vals = label3d(nm, body, loc, 7.5, C_LAND, (-60, -208, 50))
    for v in vals:
        fade(v, f_in, f_out, 1.0)
    for ch in l.children:
        ch.visible_shadow = False
        visible_range(ch, f_in, f_out)

# Paramètres de rendu par défaut (final) ; render.py les ajuste (preview, stills).
SC.frame_set(1)
SC.render.image_settings.file_format = "PNG"
bpy.ops.wm.save_as_mainfile(filepath=BLEND_OUT)
n_obj = len(bpy.data.objects)
n_tri = 0
for ob in bpy.data.objects:
    if ob.type == "MESH":
        n_tri += sum(len(p.vertices) - 2 for p in ob.data.polygons)
print(f"@@BUILD ok objects={n_obj} mesh_tris~{n_tri} saved={BLEND_OUT}")
