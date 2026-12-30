"""Compose the main films from the recorder's lossless frames and measured controls."""

import argparse
import json
import subprocess
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

from caption_style import Caption, ease
from PIL import Image

HERE = Path(__file__).resolve().parent
CUES = json.loads((HERE / "cues.json").read_text())
FPS = 24
FADE = 7
DESKTOP = (1440, 900)
FULL = (0, 0, *DESKTOP)


def read(path):
    return json.loads(path.read_text())


def rectangle(x, y, w, h):
    return {"x": x, "y": y, "width": w, "height": h}


def overlaps(a, b):
    return (
        a["x"] < b["x"] + b["width"]
        and a["x"] + a["width"] > b["x"]
        and a["y"] < b["y"] + b["height"]
        and a["y"] + a["height"] > b["y"]
    )


def contains(outer, inner):
    return (
        outer["x"] <= inner["x"]
        and outer["y"] <= inner["y"]
        and inner["x"] + inner["width"] <= outer["x"] + outer["width"]
        and inner["y"] + inner["height"] <= outer["y"] + outer["height"]
    )


def mix(a, b, fraction):
    return tuple(left + (right - left) * fraction for left, right in zip(a, b))


def opacity(frame, start, end):
    distance = min(frame - start + 1, end - frame)
    # The shade arrives two frames before the words and leaves two frames later.
    return ease(distance / (FADE - 2)), ease((distance - 2) / (FADE - 2))


def subject_ids(cue, frame):
    if cue == 3 and any(s["id"] == "new-reply" for s in frame["protected"]):
        return ["moderator-composer", "moderator-model", "handoff", "new-reply"]
    return CUES[cue]["subjects"]


def treatment_band(caption, crop):
    left, top, right, bottom = caption.protected_band()
    x, y, width, height = crop
    return rectangle(
        x + left * width / caption.width,
        y + top * height / caption.height,
        (right - left) * width / caption.width,
        (bottom - top) * height / caption.height,
    )


def eligible(cue, frame, crop, band):
    if frame["shot"] != CUES[cue]["shot"] or not contains(crop, frame["cursor"]):
        return False
    if any(
        overlaps(band, subject) for subject in [frame["cursor"], *frame["protected"]]
    ):
        return False
    wanted = subject_ids(cue, frame)
    return all(
        any(
            s["id"] == key and s["complete"] and contains(crop, s)
            for s in frame["protected"]
        )
        for key in wanted
    )


def runs(indices):
    groups = []
    for i in indices:
        if groups and groups[-1][1] == i:
            groups[-1][1] += 1
        else:
            groups.append([i, i + 1])
    return groups


def paper_stops(frames):
    # The PDF stops when the table and figure stop moving.
    previous = None
    stopped = None
    for i, frame in enumerate(frames):
        if frame["shot"] == "06-pdf":
            boxes = [
                (s["id"], s["x"], s["y"], s["width"], s["height"])
                for s in frame["protected"]
                if s["id"] in ("results-table", "results-figure")
            ]
            if boxes and boxes != previous:
                stopped = i + 1
            previous = boxes
    if stopped is None:
        raise ValueError("The table and figure never appear in the PDF.")
    return stopped


def desktop_windows(both, captions):
    # Both themes share one caption track.
    count = len(both[0])
    if len(both[1]) != count:
        raise ValueError("The two themes must have identical shot lengths.")
    changes = [
        i
        for i, f in enumerate(both[0])
        if f["shot"] == "08-team" and Path(f["source"]).name.startswith("theme-")
    ]
    if not changes:
        raise ValueError("Missing theme transition.")
    switch = changes[0] - 10
    settled = max(paper_stops(frames) for frames in both)
    windows = []
    for cue, caption in enumerate(captions):
        box = CUES[cue]["camera"]
        crop = rectangle(*box)
        band = treatment_band(caption, box)
        indices = (
            i
            for i in range(count)
            if (cue != 6 or i >= settled + 15)
            and (cue != 8 or i < switch)
            and (cue != 9 or i >= switch)
            and all(eligible(cue, frames[i], crop, band) for frames in both)
        )
        windows_for_cue = runs(indices)
        if not windows_for_cue:
            raise ValueError(f"No unobscured frame for {CUES[cue]['text']}")
        start, end = max(windows_for_cue, key=lambda group: group[1] - group[0])
        if end - start < 2.5 * FPS:
            raise ValueError(
                f"Reading time is too short for {CUES[cue]['text']}: {end - start} frames"
            )
        windows.append((cue, start, end))
    return windows


def camera_positions(frames, windows):
    poses = [FULL] * len(frames)
    active = [None] * len(frames)
    for cue, start, end in windows:
        crop = tuple(CUES[cue]["camera"])
        for i in range(start, end):
            poses[i] = crop
            active[i] = (cue, opacity(i, start, end))
    settled = paper_stops(frames)
    for start, end in runs(i for i, value in enumerate(active) if value is None):
        before = start > 0 and frames[start - 1]["shot"] == frames[start]["shot"]
        after = end < len(frames) and frames[end]["shot"] == frames[end - 1]["shot"]
        distance = end - start
        for i in range(start, end):
            if before and after and active[start - 1][0] == 5 and active[end][0] == 6:
                # Hold the camera still while the document scrolls.
                fraction = ease((i - settled + 1) / max(1, end - settled))
                poses[i] = mix(poses[start - 1], poses[end], fraction)
            elif before and after and frames[start]["shot"] == frames[end - 1]["shot"]:
                poses[i] = mix(
                    poses[start - 1], poses[end], ease((i - start + 1) / (distance + 1))
                )
            elif after and i >= end - 10 and frames[i]["shot"] == frames[end]["shot"]:
                poses[i] = mix(
                    FULL,
                    poses[end],
                    ease((i - max(start, end - 10) + 1) / min(10, distance)),
                )
            elif (
                before
                and i < start + 10
                and frames[i]["shot"] == frames[start - 1]["shot"]
            ):
                poses[i] = mix(
                    poses[start - 1], FULL, ease((i - start + 1) / min(10, distance))
                )
    return poses, active


@lru_cache(maxsize=5)
def image(path):
    with Image.open(path) as source:
        return source.convert("RGB")


@lru_cache(maxsize=6)
def icon(path):
    with Image.open(path) as source:
        return source.convert("RGBA")


def screen(frame, crop):
    source = Path(frame["source"])
    raw = image(source)
    camera = frame["crop"]
    x, y, width, height = crop
    sx, sy = raw.width / DESKTOP[0], raw.height / DESKTOP[1]

    def raw_point(px, py):
        return (
            (camera["x"] + px * camera["width"] / DESKTOP[0]) * sx,
            (camera["y"] + py * camera["height"] / DESKTOP[1]) * sy,
        )

    left, top = raw_point(x, y)
    right, bottom = raw_point(x + width, y + height)
    view = raw.resize(
        DESKTOP,
        Image.Resampling.LANCZOS,
        box=(left, top, min(right, raw.width), min(bottom, raw.height)),
    ).convert("RGBA")
    px = (frame["pointer"]["x"] - x) * DESKTOP[0] / width
    py = (frame["pointer"]["y"] - y) * DESKTOP[1] / height
    scale = DESKTOP[0] ** 2 / (width * camera["width"])

    def stamp(name, inset):
        art = icon(source.parent / f"{name}-{source.parent.name}.png")
        size = tuple(max(1, round(dim * scale / 2)) for dim in art.size)
        view.alpha_composite(
            art.resize(size, Image.Resampling.LANCZOS),
            (round(px - inset * scale), round(py - inset * scale)),
        )

    if frame["pressed"]:
        stamp("press", 24)
    stamp("pointer", 0)
    return view.convert("RGB")


def encode(path, size, frame_count, frames):
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as temp:
        work = Path(temp)
        original = work / "source.mkv"
        staged = work / path.name
        ffmpeg = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
        with subprocess.Popen(
            [
                *ffmpeg,
                "-f",
                "rawvideo",
                "-pix_fmt",
                "rgb24",
                "-s",
                f"{size[0]}x{size[1]}",
                "-r",
                str(FPS),
                "-i",
                "-",
                "-an",
                "-c:v",
                "ffv1",
                "-threads",
                "2",
                str(original),
            ],
            stdin=subprocess.PIPE,
        ) as process:
            try:
                for frame in frames:
                    process.stdin.write(frame.tobytes())
            finally:
                process.stdin.close()
            if process.wait():
                raise RuntimeError(
                    f"Could not store the lossless source for {path.name}"
                )
        # Reserve space for the MP4 container inside the 5 MB limit.
        bitrate = round(4_820_000 * 8 * FPS / frame_count)
        options = [
            *ffmpeg,
            "-i",
            str(original),
            "-an",
            "-c:v",
            "libx264",
            "-threads",
            "2",
            "-preset",
            "medium",
            "-pix_fmt",
            "yuv420p",
            "-passlogfile",
            str(work / "rate"),
        ]
        subprocess.run(
            [*options, "-b:v", str(bitrate), "-pass", "1", "-f", "null", "-"],
            check=True,
        )
        for _ in range(3):
            subprocess.run(
                [
                    *options,
                    "-b:v",
                    str(bitrate),
                    "-pass",
                    "2",
                    "-movflags",
                    "+faststart",
                    str(staged),
                ],
                check=True,
            )
            actual = staged.stat().st_size
            if actual <= 5_000_000:
                break
            bitrate = round(bitrate * 4_820_000 / actual)
        else:
            raise ValueError(f"{path.name} exceeds the 5 MB budget")
        staged.replace(path)


def track(path, windows):
    def clock(n):
        ms = round(n * 1000 / FPS)
        return f"00:{ms // 60000:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"

    blocks = [
        f"{clock(start)} --> {clock(end)}\n{CUES[cue]['text']}"
        for cue, start, end in windows
    ]
    path.write_text("WEBVTT\n\n" + "\n\n".join(blocks) + "\n")


def desktop(capture, output, theme, plan_only=False):
    manifests = [
        read(capture / f"geometry-{t}.json")["frames"] for t in ["light", "dark"]
    ]
    captions = [
        Caption(DESKTOP, cue["edge"], cue["span"], [cue["text"]]) for cue in CUES
    ]
    for caption in captions:
        caption.check_fade(opacity(i, 0, 2 * FADE) for i in range(FADE))
    windows = desktop_windows(manifests, captions)
    frames = manifests[theme == "dark"]
    poses, active = camera_positions(frames, windows)
    proof = [None] * len(frames)
    for i, entry in enumerate(active):
        if entry:
            cue, _ = entry
            # Keep the full caption area clear during both fades.
            band = treatment_band(captions[cue], poses[i])
            proof[i] = {
                "crop": rectangle(*poses[i]),
                "bands": [dict(**band, alpha=0.86, blurPx=18)],
                "required": subject_ids(cue, frames[i]),
            }
    proof_path = capture / f"caption-proof-{theme}.json"
    proof_path.write_text(json.dumps(proof))
    subprocess.run(
        [
            "node",
            str(HERE / "geometry.ts"),
            str(capture / f"geometry-{theme}.json"),
            str(proof_path),
        ],
        check=True,
    )
    print(
        theme, "desktop cue frames:", [(i + 1, a, b) for i, a, b in windows], flush=True
    )
    if plan_only:
        return

    def pixels():
        last = None
        for i, frame in enumerate(frames):
            entry = active[i]
            key = (
                frame["source"],
                tuple(frame["crop"].values()),
                tuple(frame["pointer"].values()),
                frame["pressed"],
                poses[i],
                entry[0] if entry else None,
            )
            if key != last:
                base = screen(frame, poses[i])
                stripe = captions[entry[0]].treatment(base) if entry else None
                last = key
            yield captions[entry[0]].draw(base, stripe, entry[1]) if entry else base

    encode(output / f"film-{theme}.mp4", DESKTOP, len(frames), pixels())
    if theme == "light":
        track(output / "film.vtt", windows)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("theme", choices=["light", "dark"])
    parser.add_argument(
        "--check",
        action="store_true",
        help="Check all protected areas without encoding",
    )
    args = parser.parse_args()
    desktop(args.capture, args.output, args.theme, args.check)


if __name__ == "__main__":
    main()
