"""Makes the looping pictures of the README from the two films. GitHub does not play the MP4 files there."""

import subprocess
from pathlib import Path

from PIL import Image, ImageChops

MEDIA = Path(__file__).resolve().parents[3] / "site/media"
SIZE = (1200, 750)
FPS = 8


def is_same(a, b):
    difference = ImageChops.difference(a, b).convert("L")
    return difference.point(lambda value: 255 if value > 8 else 0).getbbox() is None


for theme in ("light", "dark"):
    film = ["-i", MEDIA / f"film-{theme}.mp4"]
    scale = ["-vf", f"fps={FPS},scale={SIZE[0]}:{SIZE[1]}:flags=lanczos"]
    raw = ["-f", "rawvideo", "-pix_fmt", "rgb24", "-"]
    reader = subprocess.Popen(["ffmpeg", "-v", "error", *film, *scale, *raw], stdout=subprocess.PIPE)
    frames, durations = [], []
    while data := reader.stdout.read(SIZE[0] * SIZE[1] * 3):
        frame = Image.frombytes("RGB", SIZE, data)
        if frames and is_same(frame, frames[-1]):
            durations[-1] += 1000 // FPS
        else:
            frames.append(frame)
            durations.append(1000 // FPS)
    if reader.wait():
        raise SystemExit("FFmpeg failed.")
    # A full frame at least every six frames keeps traces of earlier ones out.
    frames[0].save(
        MEDIA / f"film-loop-{theme}.webp",
        save_all=True,
        append_images=frames[1:],
        duration=durations,
        loop=0,
        quality=72,
        method=2,
        kmin=1,
        kmax=6,
    )
