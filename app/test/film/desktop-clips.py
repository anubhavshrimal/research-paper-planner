"""Export the model, draft, PDF and review clips from a film capture."""

import argparse
import json
import subprocess
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

FPS = 24
# Cuts pair playback seconds with source frame numbers. Camera positions use CSS pixels.
CLIPS = {
    "04-model": {
        "size": (1056, 640),
        "duration": 8,
        "description": ("Switch agents and continue the same conversation.",),
        "poster": 3.1,
        "cut": [
            (0, 24),
            (0.85, 24),
            (1.5, 37),
            (2.25, 47),
            (3.7, 75),
            (4.22, 84),
            (7.45, 143),
        ],
        "camera": [(0, 420, 402, 820)],
    },
    "05-draft": {
        "size": (1056, 640),
        "duration": 6,
        "description": ("The writer drafts LaTeX from your approved answers.",),
        "poster": 4.2,
        "cut": [(0, 43), (0.75, 43), (1.38, 56), (1.75, 66), (2.5, 84), (5.55, 155)],
        "camera": [
            (0, 804, 514, 636),
            (1.36, 804, 514, 636),
            (2.25, 804, 178, 636),
            (2.5, 804, 178, 636),
            (3.05, 804, 0, 636),
        ],
    },
    "06-pdf": {
        "size": (1056, 640),
        "duration": 8,
        "description": (
            "Build the PDF and read it beside your files.",
            "Check the results in the table and figure.",
        ),
        "poster": 6.25,
        "cut": [
            (0, 24),
            (0.8, 24),
            (1.25, 32),
            (1.7, 43),
            (3.6, 118),
            (5.25, 187),
            (5.98, 201),
            (7.48, 299),
        ],
        "camera": [(0, 408, 0, 1032), (3.7, 408, 0, 1032), (5.3, 538, 110, 902)],
    },
    "07-review": {
        "size": (1056, 640),
        "duration": 7,
        "description": ("Fresh reviewers read the paper without your chats.",),
        "poster": 4.7,
        "cut": [
            (0, 24),
            (0.75, 24),
            (1.12, 33),
            (1.6, 39),
            (1.82, 41),
            (2.43, 63),
            (2.55, 65),
            (3.22, 80),
            (6.5, 167),
        ],
        "camera": [
            (0, 396, 325, 824),
            (1.58, 396, 325, 824),
            (2.14, 420, 400, 824),
            (2.55, 420, 400, 824),
            (3.22, 432, 0, 824),
        ],
    },
}


def ease(x):
    return x * x * (3 - 2 * x)


def interpolate(keys, time, smooth=False):
    for (at, *a), (end, *b) in pairwise(keys):
        if time <= end:
            fraction = max(0, (time - at) / (end - at))
            weight = ease(fraction) if smooth else fraction
            return tuple(x + (y - x) * weight for x, y in zip(a, b))
    return keys[-1][1:]


@lru_cache(maxsize=4)
def source(path):
    with Image.open(path) as image:
        return image.convert("RGB")


def export(root, output, shot, theme):
    clip = CLIPS[shot]
    manifest = json.loads((root / f"geometry-{theme}.json").read_text())
    frames = [f for f in manifest["frames"] if f["shot"] == shot]
    if manifest["fps"] != FPS or len(frames) != round(clip["cut"][-1][1] + 1):
        raise ValueError(f"{shot}: expected the caption production cut")
    width, height = clip["size"]
    folder = root / "capture" / theme
    pointer = Image.open(folder / f"pointer-{theme}.png").convert("RGBA")
    ring = Image.open(folder / f"press-{theme}.png").convert("RGBA")

    # Map the pointer from the source camera to the clip.
    def paint(time):
        (index,) = interpolate(clip["cut"], time)
        frame = frames[round(index)]
        x, y, w = interpolate(clip["camera"], time, True)
        h = w * height / width
        page = source(folder / Path(frame["source"]).name)
        rect = tuple(round(v * 2) for v in (x, y, x + w, y + h))
        crop = page.crop(rect)
        old = frame["crop"]
        px = old["x"] + frame["pointer"]["x"] * old["width"] / manifest["width"]
        py = old["y"] + frame["pointer"]["y"] * old["height"] / manifest["height"]
        at = (round((px - x) * 2), round((py - y) * 2))
        if frame["pressed"]:
            crop.paste(ring, (at[0] - 48, at[1] - 48), ring)
        crop.paste(pointer, at, pointer)
        return crop.resize((width, height), Image.Resampling.LANCZOS)

    stem = f"{shot}-{theme}"
    with TemporaryDirectory(dir=output, prefix=".clip-") as scratch:
        video = Path(scratch) / f"{stem}.mp4"
        poster = Path(scratch) / f"{stem}.webp"
        with subprocess.Popen(
            [
                "ffmpeg",
                "-hide_banner",
                "-loglevel",
                "error",
                "-y",
                "-f",
                "rawvideo",
                "-pixel_format",
                "rgb24",
                "-video_size",
                f"{width}x{height}",
                "-framerate",
                str(FPS),
                "-i",
                "-",
                "-an",
                "-c:v",
                "libx264",
                "-threads",
                "2",
                "-preset",
                "fast",
                "-crf",
                "21",
                "-maxrate",
                "256k",
                "-bufsize",
                "392k",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                str(video),
            ],
            stdin=subprocess.PIPE,
        ) as encoder:
            start = paint(0)
            final_time = clip["cut"][-1][0]
            last = paint(final_time)
            count = round(clip["duration"] * FPS)
            for i in range(count):
                time = i / FPS
                if time <= final_time:
                    image = paint(time)
                else:
                    weight = (time - final_time) / ((count - 1) / FPS - final_time)
                    image = Image.blend(last, start, ease(weight))
                encoder.stdin.write(image.tobytes())
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError(f"Could not encode {stem}")
        paint(clip["poster"]).save(poster, "WEBP", quality=87, method=6)
        if video.stat().st_size > 300_000:
            raise ValueError(f"{video.name} exceeds 300 KB")
        print(
            f"{stem} {clip['duration']} s, {video.stat().st_size} bytes; poster {poster.stat().st_size}",
            flush=True,
        )
        video.replace(output / video.name)
        poster.replace(output / poster.name)
        if theme == "light":
            track = Path(scratch) / f"{shot}.vtt"
            track.write_text(describe(clip))
            track.replace(output / track.name)


def describe(clip):
    texts = clip["description"]
    cues = ["WEBVTT"]
    for i, text in enumerate(texts):
        start = i * clip["duration"] / len(texts)
        end = (i + 1) * clip["duration"] / len(texts)
        cues.append(f"00:00:{start:06.3f} --> 00:00:{end:06.3f}\n{text}")
    return "\n\n".join(cues) + "\n"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--shot", choices=CLIPS)
    parser.add_argument("--theme", choices=["light", "dark"])
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for name in [args.shot] if args.shot else CLIPS:
        for theme in [args.theme] if args.theme else ("light", "dark"):
            export(args.capture, args.output, name, theme)
