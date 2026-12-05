# -*- coding: utf-8 -*-
"""Rendu d'amont_pitch.blend (EEVEE). Usage :

    Blender -b amont_pitch.blend --python render.py -- stills  OUT_DIR  PCT SAMPLES  f1,f2,...
    Blender -b amont_pitch.blend --python render.py -- anim    OUT_DIR  PCT SAMPLES  START END [jpg|png] [STEP]

Les images d'animation sont écrites OUT_DIR/f_####.jpg (puis assemblées avec ffmpeg).
"""
import os
import sys
import time

import bpy

argv = sys.argv[sys.argv.index("--") + 1:]
mode, out, pct, samples = argv[0], argv[1], int(argv[2]), int(argv[3])
sc = bpy.context.scene
sc.render.resolution_percentage = pct
sc.eevee.taa_render_samples = samples
sc.render.use_motion_blur = False
os.makedirs(out, exist_ok=True)

if mode == "stills":
    sc.render.image_settings.file_format = "PNG"
    for f in [int(x) for x in argv[4].split(",")]:
        t = time.time()
        sc.frame_set(f)
        sc.render.filepath = os.path.join(out, f"still_{f:04d}.png")
        bpy.ops.render.render(write_still=True)
        print(f"@@FRAME {f} {time.time() - t:.2f}s", flush=True)
else:
    start, end = int(argv[4]), int(argv[5])
    fmt = argv[6] if len(argv) > 6 else "jpg"
    sc.frame_step = int(argv[7]) if len(argv) > 7 else 1
    if fmt == "jpg":
        sc.render.image_settings.file_format = "JPEG"
        sc.render.image_settings.quality = 93
    else:
        sc.render.image_settings.file_format = "PNG"
    sc.frame_start, sc.frame_end = start, end
    sc.render.filepath = os.path.join(out, "f_####")
    sc.render.use_overwrite = False  # reprise possible après interruption
    sc.render.use_placeholder = True
    t = time.time()
    bpy.ops.render.render(animation=True)
    print(f"@@ANIM {start}-{end} {time.time() - t:.1f}s", flush=True)
