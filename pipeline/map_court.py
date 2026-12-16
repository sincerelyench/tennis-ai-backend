"""One-view tennis calibration. Qwen supplies hypotheses, court paint scores the camera."""

from __future__ import annotations

import base64
import json
import logging
import urllib.request
from dataclasses import dataclass

import cv2 as cv
import numpy as np

from pipeline.env import env

LOG = logging.getLogger(__name__)
# x is the long axis, from A to B; negative y is the right side when looking from A.
L, D, S, B = 11.885, 5.485, 4.115, 6.40
MARKS = np.array([[-L, -D], [-L, D], [L, -D], [L, D], [0, -6.40], [0, 6.40]])
LINES = (
    [((-L, y), (L, y)) for y in (-D, -S, S, D)]
    + [((x, -half), (x, half)) for x, half in [(-L, D), (L, D), (-B, S), (B, S)]]
    + [((-B, 0), (B, 0))]
)
SAMPLES = np.array([np.linspace(a, b, 42) for a, b in LINES]).reshape(-1, 2)
PROMPT = """定位前景主网球场，忽略相邻场地和观众。找两条双打底线的四个外角（双打边线与底线的地面交点），和球网两根柱子的地面端点。沿白线延长估算被遮挡的点。坐标[x,y]，左上[0,0]右下[1000,1000]。若侧视，a是左侧球员底线，b是右侧球员底线，端点均先下后上；若背视，a是下方底线，b是上方底线，均先右后左。仅返回JSON {"court":true,"side_view":true,"a":[[x,y],[x,y]],"b":[[x,y],[x,y]],"net":[[x,y],[x,y]],"players":[[x,y],[x,y]]}。players是两名球员脚下，按a,b顺序。无法辨认网球场则返回{"court":false}。"""


def ask(prompt, frame=None):
    """Fixed Beijing endpoint. Never send original video, filenames or user text."""
    key = env("DASHSCOPE_API_KEY")
    if not key:
        return {}
    content = []
    if frame is not None:
        jpg = cv.imencode(".jpg", frame, [cv.IMWRITE_JPEG_QUALITY, 90])[1]
        url = "data:image/jpeg;base64," + base64.b64encode(jpg).decode()
        content.append({"type": "image_url", "image_url": {"url": url}})
    content.append({"type": "text", "text": prompt})
    body = {
        "model": "qwen4-max",
        "messages": [{"role": "user", "content": content}],
        "max_tokens": 300 if frame is not None else 96,
        "temperature": 0.1,
        "presence_penalty": 0,
        "enable_thinking": False,
        "response_format": {"type": "json_object"},
    }
    req = urllib.request.Request(
        "https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions",
        json.dumps(body, ensure_ascii=False).encode(),
        {"Content-Type": "application/json", "Authorization": "Bearer " + key},
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as response:
            doc = json.load(response)
        usage = doc.get("usage", {})
        LOG.info(
            "minimap Qwen4-Max %s tokens in=%s out=%s",
            "court" if frame is not None else "recap",
            usage.get("prompt_tokens"),
            usage.get("completion_tokens"),
        )
        result = json.loads(doc["choices"][0]["message"]["content"])
        return result if isinstance(result, dict) else {}
    except (OSError, ValueError, TypeError, IndexError, KeyError, AttributeError) as exc:
        LOG.warning("minimap Qwen4-Max unavailable (%s)", type(exc).__name__)
        return {}


def project(m, xy):
    p = np.asarray(xy) @ m[:, :-1].T + m[:, -1]
    with np.errstate(divide="ignore", invalid="ignore"):
        return p[..., :2] / p[..., 2:]


@dataclass
class Court:
    camera: np.ndarray
    side_view: bool
    quality: float

    def floor(self):
        return self.camera[:, [0, 1, 3]]

    def ground(self, uv):
        return project(np.linalg.inv(self.floor()), uv)


def _paint(frame):
    gray = cv.cvtColor(frame, cv.COLOR_BGR2GRAY)
    # Narrow bright paint on a darker surface, tolerant of blue tinted shadows.
    r = max(5, round(max(gray.shape) * 0.006))
    white = cv.morphologyEx(
        gray, cv.MORPH_TOPHAT, cv.getStructuringElement(cv.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))
    )
    mask = (white > 17) & (gray > 81)
    mask[: gray.shape[0] // 10] = False
    return mask.astype("uint8"), white


def court_view(frame, white):
    """Give the model more pixels for ground lines when the sky dominates the shot."""
    h, w = frame.shape[:2]
    segs = cv.createLineSegmentDetector(0, 0.95).detect(white)[0]
    top = 0
    if segs is not None:
        lines = segs.reshape(-1, 4)
        x, y, u, v = lines.T
        good = (abs(u - x) > 0.24 * w) & (abs(y - v) < 0.4 * abs(u - x)) & (np.minimum(y, v) > 0.18 * h)
        if good.any():
            top = int(np.clip(np.min(np.minimum(y, v)[good]) - 0.25 * h, 0, 0.53 * h))
    part = frame[top:]
    width = min(1152, w)
    height = min(960, round(max(0.45 * width, width * len(part) / w)))
    if height == 960:
        width = min(width, round(w * height / len(part)))
    return cv.resize(part, (width, height)), top


def _hypotheses(guess, w, h, top):
    try:
        pts = np.array([guess[k] for k in ("a", "b", "net")], float)
    except (ValueError, KeyError, TypeError, OverflowError):
        return
    if pts.shape != (3, 2, 2) or not np.isfinite(pts).all() or abs(pts).max() > 3000:
        return
    pts *= [w / 1000, (h - top) / 1000]
    pts[:, :, 1] += top
    side = bool(guess.get("side_view"))
    axis = 1 if side else 0
    pts = np.array([p if p[0, axis] >= p[1, axis] else p[::-1] for p in pts])
    yield pts.reshape(-1, 2), side


def _fit(marks, side, mask):
    """Fit multiple planar PnP cameras and rank by line support and reprojection error.

    A pair of missing far corners is common at fence height. Include hypotheses
    from just one baseline and the net, then score against all nine painted lines.
    """
    h, w = mask.shape
    scale = max(h, w)
    dist = cv.distanceTransform(1 - mask, cv.DIST_L2, 3)
    world = np.column_stack((MARKS, np.zeros(6)))
    candidates = []
    for ratio in (0.40, 0.46, 0.54, 0.67, 0.85, 1.1, 1.45, 1.9):
        f = ratio * scale
        K = np.array([[f, 0, w / 2], [0, f, h / 2], [0, 0, 1.0]])
        for indices in (
            [0, 1, 2, 3],
            [0, 1, 4, 5],
            [2, 3, 4, 5],
            [0, 1, 2, 3, 4, 5],
            [0, 1, 2, 4, 5],
            [0, 1, 3, 4, 5],
            [0, 2, 3, 4, 5],
            [1, 2, 3, 4, 5],
        ):
            try:
                ok, rot, pos = cv.solvePnP(world[indices], marks[indices], K, None, flags=cv.SOLVEPNP_ITERATIVE)
            except cv.error:
                continue
            if not ok:
                continue
            R = cv.Rodrigues(rot)[0]
            eye = -R.T @ pos.ravel()
            if not (0.45 < eye[2] < 55) or (world @ R[2] + pos[2]).min() < 1:
                continue
            mat = K @ np.c_[R, pos]
            floor = mat[:, [0, 1, 3]]
            proj = project(floor, MARKS)
            if cv.contourArea(proj[[0, 1, 3, 2]].astype("float32")) < 0.038 * w * h:
                continue
            err = np.linalg.norm(proj - marks, axis=1) / scale
            if np.median(err) > 0.105:
                continue
            px = np.rint(project(floor, SAMPLES)).astype(int)
            x, y = px.T
            on = (x > 1) & (x < w - 1) & (y > 1) & (y < h - 1)
            if on.sum() < 125:
                continue
            dd = np.full(len(px), 1000.0)
            dd[on] = dist[y[on], x[on]]
            support = float(np.mean(np.exp(-dd / (scale * 0.003))))
            score = support - np.mean(np.minimum(err, 0.07)) * 1.6
            candidates.append((score, mat, support))
    if candidates:
        _, m, s = max(candidates, key=lambda it: it[0])
        if s > 0.17:
            return Court(m, side, s)
    return None


def calibrate(frame):
    mask, white = _paint(frame)
    view, top = court_view(frame, white)
    if mask.mean() < 0.0006:
        raise RuntimeError("场地白线不清晰，请上传能看到球网和两侧底线的单打录像")
    h, w = mask.shape
    guess = ask(PROMPT, view)
    for marks, side in _hypotheses(guess, w, h, top):
        court = _fit(marks, side, mask)
        if court:
            return court
    if not guess:
        raise RuntimeError("暂时无法连接球场定位服务，请稍后重试")
    raise RuntimeError("未能定位主球场，请选取镜头稳定、两端底线和球网清晰的单打片段")
