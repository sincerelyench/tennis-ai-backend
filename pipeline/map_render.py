"""Small synchronized tennis courts and a closing caption for the video export.

Coordinates are metres relative to the net centre. Player A starts at negative x.
The actual camera trail is supplied in output pixels, independently of the 3D fit.
"""

from __future__ import annotations

import re
from collections import deque
from functools import lru_cache
from math import cos, sin
from pathlib import Path

import cv2 as cv
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from pipeline.brand import get as get_brand
from pipeline.render import _blit, _font, _icon

# BGR. Render at a fixed internal resolution so even small exports have antialiased lines.
_W, _H, _SPLIT = 890, 370, 662
_INK = (27, 16, 2)
_WHITE = (251, 247, 235)
_MUTED = (210, 192, 154)
_LIME = (56, 254, 221)
_COLORS = ((255, 232, 59), (103, 167, 255))
_AA = cv.LINE_AA


def _point(p):
    return round(p[0]), round(p[1])


def _path(img, points, color, width=1, closed=False):
    if len(points) > 1:
        cv.polylines(img, [np.rint(np.asarray(points) * 8).astype(np.int32)], closed,
                     color, width, _AA, shift=3)


@lru_cache(maxsize=12)
def _latin(size):
    # Some Linux CJK fallback fonts have no Latin glyphs.
    for path in ("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
                 "/usr/share/fonts/dejavu-sans-fonts/DejaVuSans-Bold.ttf",
                 "/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf",
                 "/System/Library/Fonts/Avenir Next.ttc"):
        if Path(path).exists():
            try:
                return ImageFont.truetype(path, size)
            except OSError:
                continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:  # Pillow 10.0
        return ImageFont.load_default()


def _label(img, x, y, label, size, color=_WHITE, center=False):
    if not label.isascii() and any(ch.isascii() for ch in label):
        # Keep names such as A/B and distances legible with DroidSansFallback.
        for segment in re.findall(r"[\x00-\x7f]+|[^\x00-\x7f]+", label):
            _label(img, x, y, segment, size, color)
            x += round((_latin(size) if segment.isascii() else _font(size)).getlength(segment))
        return
    font = _latin(size) if label.isascii() else _font(size)
    a, b, w, h = font.getbbox(label)
    box = Image.new("RGBA", (max(1, w - a + 2), max(1, h - b + 2)))
    ImageDraw.Draw(box).text((1 - a, 1 - b), label, font=font, fill=color[::-1])
    _blit(img, np.asarray(box), x - (box.width // 2 if center else 0), y - box.height // 2)


def _project(x, y, z=0.0, *, top=False):
    """Fixed virtual camera with perspective division, or the end-on plan view."""
    if top:
        return 776 - y * 9.15, 198 - x * 9.15
    a, e = 0.315, 0.60
    depth = x * sin(a) + y * cos(a)
    k = 18.9 / (1 + (depth * cos(e) - z * sin(e)) / 72)
    return 345 + (x * cos(a) - y * sin(a)) * k, 186 - (depth * sin(e) + z * cos(e)) * k


def _court(img, top):
    def p(x, y, z=0):
        return _point(_project(x, y, z, top=top))

    def rect(length, width, color, z=0):
        corners = np.array([p(x, y, z) for x, y in (
            (-length, -width), (length, -width), (length, width), (-length, width))], np.int32)
        cv.fillConvexPoly(img, corners, color, _AA)
        return corners

    if not top:
        for i in range(-18, 19, 2):
            cv.line(img, p(i, -10), p(i, 10), (72, 53, 19), 1, _AA)
        for i in range(-8, 9, 2):
            cv.line(img, p(-18, i), p(18, i), (72, 53, 19), 1, _AA)
        rect(13.45, 6.75, (27, 20, 7), -.60)
        rect(13.45, 6.75, (110, 82, 26), -.38)
        rect(13.45, 6.75, (56, 42, 8), -.26)
    rim = rect(13.45, 6.75, (90, 75, 12))
    _path(img, rim, (152, 140, 50), 1, True)
    outer = rect(11.885, 5.485, (115, 69, 25))
    rect(11.885, 4.115, (153, 94, 31))
    rect(6.4, 4.115, (173, 107, 40))
    if not top:
        for i in range(-6, 7):
            cv.line(img, p(i, -4.1), p(i, 4.1), (181, 115, 46), 1, _AA)
        for i in range(-4, 5):
            cv.line(img, p(-6.4, i), p(6.4, i), (181, 115, 46), 1, _AA)
    _path(img, outer, _WHITE, 2, True)
    for sign in (-1, 1):
        cv.line(img, p(-11.885, sign * 4.115), p(11.885, sign * 4.115), _WHITE, 1, _AA)
        cv.line(img, p(sign * 6.4, -4.115), p(sign * 6.4, 4.115), _WHITE, 1, _AA)
        cv.line(img, p(sign * 11.885, 0), p(sign * 11.55, 0), _WHITE, 2, _AA)
    cv.line(img, p(-6.4, 0), p(6.4, 0), _WHITE, 1, _AA)
    if top:
        cv.line(img, p(0, -6.2), p(0, 6.2), _WHITE, 3, _AA)
    else:
        span = np.linspace(-6.38, 6.38, 35)
        net = np.array([p(0, v, .914 + .156 * (v / 6.38) ** 2) for v in span])
        foot = np.array([p(0, v) for v in span])
        cv.fillConvexPoly(img, np.int32([net[0], net[-1], foot[-1], foot[0]]), _INK, _AA)
        for u, v in zip(foot, net):
            cv.line(img, tuple(u), tuple(v), (95, 61, 26), 1, _AA)
        for k in (.25, .5, .75):
            _path(img, net * k + foot * (1 - k), (95, 61, 26))
        for idx in (0, -1):
            cv.line(img, tuple(foot[idx]), tuple(net[idx]), _INK, 6, _AA)
        _path(img, net, _INK, 5)
        _path(img, net, _WHITE, 2)


def _background(tracking, brand):
    im = np.empty((_H, _W, 3), np.uint8)
    im[:] = np.linspace((33, 22, 6), (56, 38, 11), _H)[:, None, :]
    _court(im[:, :_SPLIT], top=False)
    im[:, _SPLIT:] = (42, 29, 8)
    _court(im, top=True)
    cv.line(im, (_SPLIT, 0), (_SPLIT, _H), (92, 75, 34), 2)
    cv.rectangle(im, (22, 18), (28, 44), _LIME, -1)
    _label(im, 41, 31, "3D", 28)
    _label(im, 92, 31, "球路" if tracking else "走位", 27)
    _label(im, 170, 31, "单机位估算", 22, _MUTED)
    for idx, c in enumerate(_COLORS):
        x = 515 + idx * 78
        cv.circle(im, (x, 30), 8, c, -1, _AA)
        _label(im, x + 17, 31, "AB"[idx], 24)
    _label(im, 776, 31, "俯视落点" if tracking else "俯视走位", 24, center=True)
    b = get_brand(brand)
    icon = _icon(b.icon, 28)
    if icon is not None:
        _blit(im, icon, 23, 329)
    _label(im, 23 if icon is None else 58, 344, b.name, 21, b.title_color)
    return im


@lru_cache(maxsize=32)
def _light(radius, color):
    x = np.arange(-radius, radius + 1, dtype=np.float32) / radius
    return np.uint8(np.exp(-4 * (x[:, None] ** 2 + x ** 2))[:, :, None] * np.array(color) * .48)


def _glow(img, p, radius, color):
    x, y = p
    h, w = img.shape[:2]
    x0, x1 = max(0, x - radius), min(w, x + radius + 1)
    y0, y1 = max(0, y - radius), min(h, y + radius + 1)
    if x0 < x1 and y0 < y1:
        patch = _light(radius, color)[y0 - y + radius:y1 - y + radius, x0 - x + radius:x1 - x + radius]
        roi = img[y0:y1, x0:x1]
        cv.add(roi, patch, dst=roi)


def _ball(img, p, r):
    p = _point(p)
    _glow(img, p, r * 4, _LIME)
    cv.circle(img, p, r + 1, _INK, -1, _AA)
    cv.circle(img, p, r, _LIME, -1, _AA)
    cv.circle(img, p, max(1, r // 2), _WHITE, -1, _AA)


def _marker(img, path, color, top):
    if not path:
        return
    points = [_project(*p, top=top) for p in path]
    _path(img, points, tuple(c // 2 for c in color), 4)
    _path(img, points[-10:], color, 3)
    x, y = _point(points[-1])
    if not top:
        _glow(img, (x, y), 24, color)
        cv.ellipse(img, (x, y), (15, 8), -11, 0, 360, _INK, -1, _AA)
        cv.ellipse(img, (x, y), (15, 8), -11, 0, 360, color, 3, _AA)
        cv.line(img, (x, y), (x, y - 10), color, 5, _AA)
        y -= 11
    cv.circle(img, (x, y), 10, _INK, -1, _AA)
    cv.circle(img, (x, y), 7, color, -1, _AA)
    cv.circle(img, (x - 1, y - 1), 3, _WHITE, -1, _AA)


def _flight(img, path, top):
    points = [_project(*p, top=top) for p in path]
    if not top:
        ground = [_project(x, y) for x, y, _ in path]
        for a, b in zip(ground[::4], ground[2::4]):
            cv.line(img, _point(a), _point(b), _MUTED, 1, _AA)
        cv.line(img, _point(ground[-1]), _point(points[-1]), _MUTED, 1, _AA)
        cv.ellipse(img, _point(ground[-1]), (6, 3), 0, 0, 360, _INK, -1, _AA)
    _path(img, points, _INK, 6)
    _path(img, points, (50, 180, 160), 3)
    _path(img, points[-12:], _LIME, 3 if top else 4)
    _ball(img, points[-1], 6 if top else 8)


def _trace(img, trail, size):
    """A tapered ribbon on the recording, ending at the observed centre of the ball."""
    if trail is None or len(trail) == 0:
        return
    pts = np.asarray(trail, dtype=np.float32).reshape(-1, 2)
    if not np.isfinite(pts).all() or np.max(np.abs(pts)) > max(img.shape) * 2:
        return
    if len(pts) >= 2:
        tangent = np.gradient(pts, axis=0)
        normal = np.stack((-tangent[:, 1], tangent[:, 0]), axis=-1)
        normal /= np.maximum(.01, np.linalg.norm(normal, axis=-1, keepdims=True))
        width = np.linspace(.1, 1, len(pts))[:, None] * size
        for radius, color in ((1.05, _INK), (.68, _LIME), (.22, _WHITE)):
            edge = radius * width * normal
            ribbon = np.vstack((pts + edge, (pts - edge)[::-1]))
            cv.fillPoly(img, [np.int32(ribbon * 8)], color, _AA, shift=3)
    _ball(img, pts[-1], size + 1)


def _card(img, card, x, y, opacity=1.0):
    """Blend an inset with clipped corners and optional fade-in."""
    h, w = card.shape[:2]
    dst = img[y:y + h, x:x + w]
    r = min(12, h // 18, w // 18)
    if r:
        for side in (slice(0, r), slice(-r, None)):
            for edge in (slice(0, r), slice(-r, None)):
                u = np.arange(r)
                mask = (u[:, None] ** 2 + u ** 2) >= r * r
                if side.start == 0:
                    mask = mask[::-1]
                if edge.start == 0:
                    mask = mask[:, ::-1]
                card[side, edge][mask] = dst[side, edge][mask]
    if opacity == 1.0:
        dst[:] = card
    else:
        cv.addWeighted(card, opacity, dst, 1 - opacity, 0, dst=dst)


def _caption_lines(text, width=899):
    """Balance two rows, preferring a nearby clause boundary over a mid-word split."""
    font = _font(32)
    offsets = [0.0]
    for ch in text:
        offsets.append(offsets[-1] + (_latin(32) if ch.isascii() else font).getlength(ch))
    if offsets[-1] <= width:
        return [text]
    closing = "，。！？、：；）》」”…,.:;!?)]"
    ellipsis = font.getlength("…")
    for end in range(len(text), 0, -1):
        suffix = "" if end == len(text) else "…"
        length = offsets[end] + (ellipsis if suffix else 0)
        if length > width * 2:
            continue
        choices = []
        for i in range(1, end):
            if max(offsets[i], length - offsets[i]) > width or text[i] in closing + " ":
                continue
            penalty = 0 if text[i - 1] in closing + " " else width * .35
            choices.append((abs(length - 2 * offsets[i]) + penalty, i))
        if choices:
            _, mid = min(choices)
            return [text[:mid].rstrip(), text[mid:end].rstrip() + suffix]
    return ["…"]


def _caption(summary, ai):
    text = " ".join(summary.split())
    if not text:
        return None
    rows = _caption_lines(text[:100])
    height = 80 if len(rows) == 1 else 118
    img = np.full((height, 1100, 3), _INK, np.uint8)
    cv.rectangle(img, (0, 0), (7, height), _LIME, -1)
    _label(img, 89, height // 2, "AI" if ai else "数据", 28, _LIME, center=True)
    cv.line(img, (159, 16), (159, height - 16), (94, 80, 46), 2)
    for n, line in enumerate(rows):
        _label(img, 181, 40 + n * 38, line, 32)
    return img


def _valid(p, size):
    return p is not None and len(p) == size and all(-30 <= v <= 30 for v in p)


class MapRenderer:
    """One renderer per video. Pass frames in presentation order for continuous trails."""

    def __init__(self, width: int, height: int, fps: float, summary: str, ai_source: str,
                 tracking: str, brand: str = "qido", total_frames: int | None = None):
        self.size = width, height
        self.fps = fps
        self.total_frames = total_frames
        self.track_ball = tracking == "ball"
        self.background = _background(self.track_ball, brand)
        self.pad = max(0, round(min(height, width) * .025))
        self.map_w = max(1, min(round(width * .91), round(height * .70)))
        self.map_h = max(1, round(self.map_w * _H / _W))
        self.caption = _caption(summary or "", ai_source == "qwen4-max")
        self.paths = [deque(maxlen=max(2, round(.9 * fps))) for _ in range(2)]
        self.flight = deque(maxlen=max(2, round(1.75 * fps)))
        self.last = -1
        self.shot = 0
        self.marks = ()
        self.layer = self.background
        self.pulse = -1

    def _landings(self, marks, shot):
        # Landing markers and the numeric label change only on shot boundaries.
        layer = self.background.copy()
        for top in (False, True):
            img = layer if top else layer[:, :_SPLIT]
            for x, y, side in marks:
                z = _point(_project(x, y, top=top))
                color = _COLORS[int(side)] if side in (0, 1) else _WHITE
                radius = (5, 5) if top else (7, 4)
                cv.ellipse(img, z, radius, 0, 0, 360, _INK, 3, _AA)
                cv.ellipse(img, z, radius, 0, 0, 360, color, -1, _AA)
        if self.track_ball and shot:
            _label(layer, 540, 343, "轨迹", 22, _MUTED)
            _label(layer, 598, 342, f"{shot:02d}", 25, _LIME)
        return layer

    def draw(self, frame, i, players, ball, shot, bounces, trail):
        width, height = self.size
        if frame.shape[:2] != (height, width):
            frame = cv.resize(frame, self.size, interpolation=cv.INTER_AREA)
        continuous = i == self.last + 1
        self.last = i
        for path, pos in zip(self.paths, players):
            valid = _valid(pos, 2)
            if not continuous or not valid:
                path.clear()
            if valid:
                path.append(tuple(pos))
        if not continuous or shot != self.shot or not _valid(ball, 3):
            self.flight.clear()
        if self.track_ball and _valid(ball, 3):
            self.flight.append(tuple(ball))
            _trace(frame, trail, max(2, round(min(height, width) / 217)))
        marks = ()
        if self.track_ball and bounces is not None:
            marks = tuple((x, y, side) for x, y, side in bounces[-24:] if _valid((x, y), 2))
        if marks != self.marks or shot != self.shot:
            if marks != self.marks:
                self.pulse = i
            self.marks, self.shot = marks, shot
            self.layer = self._landings(marks, shot)
        im = self.layer.copy()
        for top in (False, True):
            layer = im if top else im[:, :_SPLIT]
            age = (i - self.pulse) / (.50 * self.fps)
            if marks and 0 <= age < 1:
                z = _point(_project(*marks[-1][:2], top=top))
                rw = round(8 + (14 if top else 25) * age)
                cv.ellipse(layer, z, (rw, rw if top else rw // 2), 0, 0, 360, _LIME, 2, _AA)
            if self.flight:
                _flight(layer, self.flight, top)
            for path, color in zip(self.paths, _COLORS):
                _marker(layer, path, color, top)
        card = cv.resize(im, (self.map_w, self.map_h), interpolation=cv.INTER_LINEAR)
        _card(frame, card, width - self.pad - self.map_w, self.pad)
        if self.caption is not None and self.total_frames:
            left = (self.total_frames - i) / self.fps
            length = min(4.5, .55 * self.total_frames / self.fps)
            if 0 < left <= length:
                w = max(1, min(round(width * .94), round(height * 1.17)))
                h = max(1, round(w * self.caption.shape[0] / self.caption.shape[1]))
                c = cv.resize(self.caption, (w, h), interpolation=cv.INTER_AREA)
                _card(frame, c, (width - w) // 2, height - self.pad - h, min(.94, (length - left) * 5))
        return frame
