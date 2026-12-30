"""Draw the caption and return the exact pixel regions touched by the treatment."""

from functools import lru_cache
from io import BytesIO
from pathlib import Path

import numpy as np
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from PIL import Image, ImageDraw, ImageFilter, ImageFont


def ease(value):
    value = min(1, max(0, value))
    return value**3 * (value * (6 * value - 15) + 10)


@lru_cache(maxsize=1)
def inter():
    path = Path(__file__).resolve().parents[3] / "site/fonts/inter.woff2"
    font = instantiateVariableFont(TTFont(path), {"wght": 600, "opsz": 14})
    font.flavor = None
    buffer = BytesIO()
    font.save(buffer)
    return buffer.getvalue()


@lru_cache(maxsize=16)
def face(size):
    return ImageFont.truetype(BytesIO(inter()), size)


class Caption:
    def __init__(self, size, edge, span, lines):
        self.width, self.height = size
        self.edge = edge
        self.lines = lines
        self.word_masks = {}
        self.scale = self.width / 1440
        self.face = face(round(48 * self.scale))
        while max(self.face.getlength(line) for line in lines) > self.width * 0.93:
            self.face = face(self.face.size - 1)
        self.rows = max(1, round(self.height * span))
        self.y = self.height - self.rows if edge == "bottom" else 0
        self.masks = [
            (3, self.mask(lambda x: ease((x - 0.10) / 0.25))),
            (8, self.mask(lambda x: ease((x - 0.25) / 0.30))),
            (18, self.mask(lambda x: ease((x - 0.42) / 0.33))),
        ]
        self.shade = self.mask(lambda x: 0.86 * ease(x))
        self.ink = Image.new("RGB", (self.width, self.rows), (8, 8, 7))

    def mask(self, opacity):
        values = [round(255 * opacity((y + 0.5) / self.rows)) for y in range(self.rows)]
        if self.edge == "top":
            values.reverse()
        line = Image.new("L", (1, self.rows))
        line.putdata(values)
        return line.resize((self.width, self.rows))

    def protected_band(self):
        """The union of actual nonzero blur pixels and pixels with shade above 15%."""
        blur_box = self.masks[0][1].getbbox()
        shade_box = self.shade.point(
            lambda alpha: 255 if alpha > 0.15 * 255 else 0
        ).getbbox()
        top = self.y + min(blur_box[1], shade_box[1])
        bottom = self.y + max(blur_box[3], shade_box[3])
        return 0, top, self.width, bottom

    def treatment(self, image):
        region = (0, self.y, self.width, self.y + self.rows)
        stripe = image.crop(region)
        for radius, mask in self.masks:
            blurred = stripe.filter(
                ImageFilter.GaussianBlur(radius * self.width / 1440)
            )
            stripe = Image.composite(blurred, stripe, mask)
        stripe = Image.composite(self.ink, stripe, self.shade)
        return stripe

    def lettering(self, amount):
        if amount in self.word_masks:
            return self.word_masks[amount]
        mask = Image.new("L", (self.width, self.rows))
        canvas = ImageDraw.Draw(mask)
        line_height = self.face.size * 1.10
        inset = 73 * self.scale
        center = inset if self.edge == "top" else self.rows - inset
        center += (1 - amount) * 15 * self.scale
        for i, line in enumerate(self.lines):
            canvas.text(
                (self.width / 2, center + i * line_height),
                line,
                font=self.face,
                anchor="mm",
                fill=round(255 * amount),
            )
        self.word_masks[amount] = mask
        return mask

    def check_fade(self, strengths):
        # Measure the lettering against the shaded background on each fade frame.
        base = Image.new("RGB", (self.width, self.height), (200, 200, 200))
        stripe = self.treatment(base)
        box = (0, self.y, self.width, self.y + self.rows)
        full = 200 - np.asarray(stripe.convert("L"), dtype=np.int16)
        for shade, words in strengths:
            bare = self.draw(base, stripe, (shade, 0)).crop(box).convert("L")
            text = self.draw(base, stripe, (shade, words)).crop(box).convert("L")
            background = np.asarray(bare, dtype=np.int16)
            glyphs = np.asarray(text, dtype=np.int16) - background
            half_visible = glyphs > (255 - background) * 0.5 + 1
            if np.any(half_visible & (200 - background + 1 < full * 0.8)):
                raise ValueError(
                    "Painted lettering appeared before the shade reached 80%"
                )
            solid = self.lettering(words).getextrema()[1] / 255
            if abs(solid - words) > 0.01:
                raise ValueError("Painted lettering opacity differs from its fade")

    def draw(self, image, stripe, strength):
        shade, words = strength
        if words > 0.5 and shade < 0.80:
            raise ValueError(
                "Caption exceeds half visibility before its background reaches 80%."
            )
        if shade <= 0:
            return image
        if shade < 1:
            original = image.crop((0, self.y, self.width, self.y + self.rows))
            stripe = Image.blend(original, stripe, shade)
        frame = image.copy()
        frame.paste(stripe, (0, self.y))
        if words > 0:
            # The mask fades both the interiors and the edges of the letters.
            frame.paste(
                (255, 255, 255),
                (0, self.y, self.width, self.y + self.rows),
                self.lettering(words),
            )
        return frame
