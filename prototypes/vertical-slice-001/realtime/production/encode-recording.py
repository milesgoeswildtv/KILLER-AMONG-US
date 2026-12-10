"""Assemble a mobile-friendly trailer from real Chromium footage and runtime stills."""
import bisect
import json
from pathlib import Path
import subprocess
import sys
from PIL import Image, ImageDraw, ImageFont

manifest = json.loads(Path(sys.argv[1]).read_text())
output = Path(sys.argv[2])
width, height, fps = 1024, 576, 30
font_path = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
title_font = ImageFont.truetype(font_path, 22)
sub_font = ImageFont.truetype(font_path, 13)
draft = output.with_suffix(".draft.mp4")
command = ["ffmpeg","-hide_banner","-loglevel","error","-y","-f","rawvideo","-pix_fmt","rgb24","-video_size",
           f"{width}x{height}","-framerate",str(fps),"-i","-","-c:v","libx264","-threads","3","-pix_fmt","yuv420p",
           "-preset","fast","-crf","21","-movflags","+faststart",str(draft)]

def prepared(source):
    photo = Image.open(source).convert("RGB")
    photo.thumbnail((width, height), Image.Resampling.LANCZOS)
    if photo.size != (width, height):
        page = Image.new("RGB", (width,height), "#111818")
        page.paste(photo, ((width-photo.width)//2,(height-photo.height)//2))
        return page
    return photo

def caption(photo, title, first):
    drawing = ImageDraw.Draw(photo, "RGBA")
    y = 438
    drawing.rounded_rectangle((28,y,width-28,y+59), radius=4, fill=(15,21,22,225))
    drawing.rectangle((28,y,30,y+59), fill=(197,158,106,240))
    drawing.text((46,y+7),title,font=title_font,fill=(240,232,218))
    drawing.text((47,y+36),"FULL TILT HQ   /   LIVE GAMEPLAY   /   V0.3–V0.4" if first else
                 "ACCELERATED SIX-SEAT DEVELOPMENT PLAYTEST",font=sub_font,fill=(203,167,120))
    return photo

with subprocess.Popen(command, stdin=subprocess.PIPE) as writer:
    for index,take in enumerate(manifest):
        frames = []
        if "recording" in take:
            root = Path(take["recording"])
            capture = json.loads((root/"capture.json").read_text())
            frames = [f for f in capture["frames"] if f["clip"]==take["clip"]]
        hold = take.get("seconds",3.0)
        if frames:
            frames.sort(key=lambda frame:frame["time"])
            timestamps = [f["time"] for f in frames]
            duration = min(hold,timestamps[-1]-timestamps[0]+.1)
            if duration < .9 and "still" in take:
                frames = []
                duration = hold
            elif duration < .9:
                duration = 1.5
        else:
            duration = hold
        if not frames and "still" not in take:
            continue
        previous = None
        clean, labeled = b"", b""
        for n in range(round(fps*duration)):
            tick = n / fps
            if frames:
                picked = max(0, bisect.bisect_right(timestamps, timestamps[0]+tick)-1)
                source = root/"frames"/frames[picked]["name"]
            else:
                source = Path(take["still"])
            if source != previous:
                photo = prepared(source)
                clean = photo.tobytes()
                labeled = caption(photo,take["title"],index==0).tobytes()
                previous = source
            writer.stdin.write(labeled if tick<1.6 else clean)
    writer.stdin.close()
    if writer.wait():
        raise SystemExit("Trailer encoding failed")
draft.replace(output)
