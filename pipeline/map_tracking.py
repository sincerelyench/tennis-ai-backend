"""Track the reference court and project observed players and ball flights in metres."""

from __future__ import annotations

import cv2 as cv
import numpy as np

from pipeline.map_court import Court, project


class Motion:
    """Track against the original background to avoid accumulating pan drift."""

    def __init__(self, frame):
        self.scale = max(frame.shape[:2]) / 640
        self.ref = self._gray(frame)
        self.points = cv.goodFeaturesToTrack(self.ref, 250, 0.01, 9, blockSize=7)
        self.current = np.eye(3)
        self.lost = 0

    def _gray(self, img):
        return cv.cvtColor(cv.resize(img, None, fx=1 / self.scale, fy=1 / self.scale), cv.COLOR_BGR2GRAY)

    def update(self, frame):
        if self.points is None or len(self.points) < 12:
            raise RuntimeError("画面特征不足，请上传场地线清晰的录像")
        guess = cv.perspectiveTransform(self.points, self.current)
        nxt, ok, err = cv.calcOpticalFlowPyrLK(
            self.ref,
            self._gray(frame),
            self.points,
            guess,
            winSize=(19, 19),
            maxLevel=3,
            flags=cv.OPTFLOW_USE_INITIAL_FLOW,
        )
        valid = ((ok == 1) & (err < 28)).ravel()
        mat = None
        if valid.sum() >= 12:
            mat, inliers = cv.findHomography(self.points[valid], nxt[valid], cv.RANSAC, 1.8)
        if (
            mat is None
            or inliers.sum() < max(12, 0.18 * len(valid))
            or not np.isfinite(mat).all()
            or not 0.48 < np.linalg.det(mat[:2, :2]) < 2.1
            or np.linalg.norm(mat[2, :2]) > 0.001
        ):
            self.lost += 1
        else:
            self.lost = 0
            self.current = mat
        resize = np.diag([self.scale, self.scale, 1.0])
        return resize @ self.current @ np.diag([1 / self.scale, 1 / self.scale, 1.0])


def _windows(camera, w, h):
    """Tiny distant players otherwise lose to courtside spectators."""
    out = []
    for side in (-1, 1):
        p = project(camera, [[side * 11, 0, 0], [side * 11, 0, 1.8], [side * 11, -4, 0], [side * 11, 4, 0]])
        height = np.linalg.norm(p[0] - p[1])
        if not (8 < height < max(w, h) * 0.42):
            continue
        # On a low baseline camera, the distant player can be only 25–40 px.
        # A tighter crop keeps it large enough for the existing pose network.
        distant = height < 0.04 * max(w, h) and abs(p[2, 0] - p[3, 0]) > 3 * height
        width = min(w, max(132, round(height * 4.5))) if distant else min(w, max(192, round(height * 6)))
        hh = min(h, max(168, round(height * 4.6)))
        if distant:
            hh = min(h, round(width * 0.70))
        y = int(np.clip(np.mean(p[:2, 1]) - hh / 2, 0, h - hh))
        span = abs(p[2, 0] - p[3, 0])
        offsets = [-0.30, 0.30] if span > width * 0.68 else [0]
        if distant:
            offsets = [-0.52, 0, 0.52]
        for offset in offsets:
            x = int(np.clip(p[0, 0] + offset * width - width / 2, 0, w - width))
            if (x, y, width, hh) not in out:
                out.append((x, y, width, hh))
    return out


def people_batch(model, images, cameras):
    """Infer whole frames and court crops in one pose batch."""
    h, w = images[0].shape[:2]
    rois, meta = [], []
    for idx, (img, cam) in enumerate(zip(images, cameras)):
        for x, y, rw, rh in [(0, 0, w, h)] + _windows(cam, w, h):
            patch = img[y : y + rh, x : x + rw]
            if rw < 0.2 * max(w, h) and np.median(patch[::8, ::8]) < 95:
                patch = cv.convertScaleAbs(patch, alpha=2.1, beta=-12)
            rois.append(cv.resize(patch, (640, 448), interpolation=cv.INTER_LINEAR))
            meta.append((idx, np.array([rw / 640, rh / 448] * 2), np.array([x, y] * 2)))
    boxes = [[] for _ in images]
    for arr, (idx, factor, offset) in zip(model.infer(rois), meta):
        for row in arr:
            box = row[:4] * factor + offset
            if (box[3] - box[1]) < 0.9 * (box[2] - box[0]) or box[3] > h - 2:
                continue
            boxes[idx].append((*box, float(row[4])))
    return boxes


def player_tracks(n, fps, cameras, detections):
    """Select a player per half, using projected height, ground position and continuity."""
    samples = [[], []]
    for i, boxes in detections.items():
        camera = cameras[i]
        if not boxes:
            continue
        boxes = np.asarray(boxes)
        feet = np.c_[(boxes[:, 0] + boxes[:, 2]) / 2, boxes[:, 3] - 1]
        xy = project(np.linalg.inv(camera[:, [0, 1, 3]]), feet)
        head = project(camera, np.column_stack([xy, np.full(len(xy), 1.75)]))
        expected = np.linalg.norm(head - feet, axis=1)
        ratio = (boxes[:, 3] - boxes[:, 1]) / np.maximum(1, expected)
        for side, track in enumerate(samples):
            x = xy[:, 0] * (2 * side - 1)
            y = abs(xy[:, 1])
            ok = (x > 0.45) & (x < 18.5) & (y < 7.9) & (ratio > 0.47) & (ratio < 1.6)
            score = (
                1.65 * boxes[:, 4] - 1.2 * abs(ratio - 1) - 0.055 * abs(x - 11.3) - 0.27 * np.maximum(y - 4.1, 0)
            )
            if track and (dt := (i - track[-1][0]) / fps) < 1.25:
                delta = np.linalg.norm(xy - track[-1][1], axis=1)
                score -= np.minimum(delta, 8) * (0.30 / (1 + dt))
                ok &= delta < 3.5 + dt * 10
            if not np.any(ok):
                continue
            pick = np.argmax(np.where(ok, score, -np.inf))
            if score[pick] > -0.38:
                track.append((i, xy[pick]))
    result = [[None, None] for _ in range(n)]
    for side, track in enumerate(samples):
        if len(track) < 3:
            continue
        times = np.array([a for a, _ in track])
        coords = np.array([p for _, p in track])
        smoothed = np.vstack([np.median(coords[max(0, j - 2) : j + 3], axis=0) for j in range(len(track))])
        xy = np.column_stack([np.interp(np.arange(n), times, col) for col in smoothed.T])
        for j in range(n):
            pos = np.searchsorted(times, j)
            if min(abs(times[min(pos, len(times) - 1)] - j), abs(times[max(0, pos - 1)] - j)) <= 0.55 * fps:
                result[j][side] = tuple(xy[j])
    return result


def _fit_arc(camera, uv, t, bounce):
    # Fit motion along an approximately straight line in plan view. Minimise
    # camera ray error with a gravity prior, and a velocity change after impact.
    delta = np.maximum(0, t - t[bounce]) if bounce is not None else np.zeros(len(t))
    travel = np.log1p(0.43 * (t - 0.28 * delta)) / 0.43
    design = np.zeros((len(t), 3, 7))
    design[:, 0, 0] = design[:, 1, 2] = design[:, 2, 4] = 1
    design[:, 0, 1] = design[:, 1, 3] = travel
    design[:, 2, 5] = t
    design[:, 2, 6] = delta
    gravity = np.zeros((len(t), 3))
    gravity[:, 2] = -4.905 * t * t
    rays = camera[:2] - uv[:, :, None] * camera[2]
    A = (rays[:, :, :3] @ design).reshape(-1, 7)
    B = -(np.einsum("ijk,ik->ij", rays[:, :, :3], gravity) + rays[:, :, 3]).ravel()
    f = max(1, np.linalg.norm(camera[0, :3])) * 0.22
    # Depth is weakly observed for short fragments. Keep fits centred, above court.
    prior = np.diag([0.035, 0.016, 0.12, 0.055, 0.22, 0.038, 0.024])
    targets = np.array([0, 0, 0, 0, 1.25, 0, 0.0])
    A = np.vstack([A, prior * f])
    B = np.r_[B, prior @ targets * f]
    if bounce is not None:
        A = np.vstack([A, design[bounce, 2] * f * 6])
        B = np.r_[B, (0.035 - gravity[bounce, 2]) * f * 6]
    coeff = np.linalg.lstsq(A, B, rcond=None)[0]
    return design @ coeff + gravity


def reconstruct(court: Court, homographies, flights, fps):
    """Keep only plausible observed portions. No extrapolation across missing hits."""
    paths, landings = {}, {}
    n = 0
    for flight in flights:
        if len(flight) < 5:
            continue
        frames = np.asarray([i for i, _, _ in flight], int)
        uv = np.array([project(np.linalg.inv(homographies[i]), [u, v]) for i, u, v in flight])
        if not np.isfinite(uv).all():
            continue
        t = (frames - frames[0]) / fps
        if t[-1] < 0.12:
            continue
        # A visible descending-to-rising turn is evidence for a bounce only
        # when its court-plane intersection is also plausible.
        heights = uv[:, 1]
        r = 2 if len(t) < 15 else 3
        k = int(np.argmax(heights))
        hit = None
        if r <= k < len(t) - r and heights[k] - max(heights[k - r], heights[k + r]) > 1.8:
            xy = court.ground(uv[k])
            if abs(xy[0]) <= 14 and abs(xy[1]) < 7:
                hit = k
        xyz = _fit_arc(court.camera, uv, t, hit)
        error = np.median(np.linalg.norm(project(court.camera, xyz) - uv, axis=1))
        travel = abs(xyz[-1, 0] - xyz[0, 0])
        if (
            not np.isfinite(xyz).all()
            or error > 18
            or not 1.6 < travel < 35
            or not 3 < travel / t[-1] < 73
            or abs(xyz[:, 0]).max() > 19
            or abs(xyz[:, 1]).max() > 8.2
            or xyz[:, 2].min() < -0.45
            or xyz[:, 2].max() > 12
        ):
            continue
        n += 1
        xyz[:, 2] = np.maximum(0.035, xyz[:, 2])
        for (i, u, v), pos in zip(flight, xyz):
            paths[i] = n, (u, v), tuple(pos)
        if hit is not None and xyz[hit, 2] < 0.26:
            side = int(xyz[-1, 0] < xyz[0, 0])
            landings[int(frames[hit])] = (*xyz[hit, :2], side)
    return paths, landings, n
