"""Small moving ball detection using temporal contrast and smooth tracklets."""
from __future__ import annotations

import math
from collections import deque

import cv2 as cv
import numpy as np


class BallTracker:
    """Input coordinates and returned sample indices both refer to the analysis stream."""

    def __init__(self, width: int, height: int, fps: float):
        self.scale = max(width, height) / 1280
        self.fps = fps
        self.height = height
        self._window = deque(maxlen=3)
        self.frames = []
        self._kernel = cv.getStructuringElement(cv.MORPH_ELLIPSE, (5, 5))
        self._maxima = np.ones((7, 9), np.uint8)

    def add(self, frame, boxes):
        gray = cv.cvtColor(frame, cv.COLOR_BGR2GRAY)
        self._window.append((gray, frame, boxes))
        if len(self._window) < 3:
            self.frames.append([])
            return
        (past, _, _), (now, img, masked), (future, _, _) = self._window
        self.frames[-1] = self._candidates(past, now, future, img, masked)
        self.frames.append([])

    def _candidates(self, past, now, future, img, boxes):
        # A bright dot seen only in this frame. Dilate each static edge to
        # tolerate small shifts of the handheld camera and compression noise.
        outer = cv.dilate(cv.max(past, future), self._kernel)
        sig = cv.GaussianBlur(cv.subtract(now, outer), (5, 3), .9)
        for x1, y1, x2, y2, *_ in boxes:
            sig[max(int(y1), 0):max(int(y2), 0), max(int(x1), 0):max(int(x2), 0)] = 0
        mask = cv.bitwise_and(cv.compare(sig, 6, cv.CMP_GT),
                              cv.compare(sig, cv.dilate(sig, self._maxima), cv.CMP_EQ))
        pts = cv.findNonZero(mask)
        if pts is None:
            return []
        x, y = pts.reshape(-1, 2).T
        b, g, r = img[y, x].astype(np.int16).T
        strength = sig[y, x].astype(np.float32)
        good = (g >= 62) & (r >= 41) & ((g >= r - 12) | ((g >= r - 40) & (g > b + 75))) & (g >= b - 53)
        q = strength + np.clip((g - b) * .32, -4, 28)
        picks = np.flatnonzero(good)
        if len(picks) > 24:
            picks = picks[np.argpartition(-q[picks], 24)[:24]]
        return [(int(x[i]), int(y[i]), int(q[i])) for i in picks]

    def finish(self):
        """Return non-overlapping flights of (sample index, u, v) tuples."""
        tracks = self._join(self._tracklets())
        # Very short isolated sweeps are often racket flashes. Compare their
        # extent with the rest of the rally *after* joining bounce fragments.
        widths = [math.hypot(t[-1][1] - t[0][1], t[-1][2] - t[0][2]) for t in tracks]
        cutoff = min(116 * self.scale, np.median(widths) * .47) if len(widths) >= 6 else 0
        return [self._interpolate(track) for track, width in zip(tracks, widths) if width >= cutoff]

    def _tracklets(self):
        # For each point, keep a few distinct incoming velocities. Score a
        # continuation by constant-velocity innovation and skipped frames.
        s = self.scale * 30 / self.fps
        history = deque(maxlen=3)
        endings = []
        for i, row in enumerate(self.frames):
            current = []
            finished = []
            for x, y, strength in row:
                options = []
                base = 1.2 + min(.6, strength / 70)
                for gap, prev in enumerate(reversed(history), 1):
                    for px, py, states in prev:
                        dx, dy = (x - px) / gap, (y - py) / gap
                        speed = math.hypot(dx, dy)
                        if not 2.2 * s < speed < 114 * s:
                            continue
                        # Perspective expansion and ball drag have a larger
                        # effect at higher image speeds.
                        tolerance = 2.5 * s + speed * .16
                        score = base - .32 * (gap - 1)
                        track = [(i-gap, px, py)]
                        for old, vx, vy, seq in states:
                            innovation = math.hypot(dx - vx, dy - vy) / tolerance
                            if innovation < 1.35:
                                quality = old + base - .38 * (gap - 1) - innovation ** 2
                                if quality > score:
                                    score, track = quality, seq
                        options.append((score, dx, dy, track))
                options.sort(key=lambda t: -t[0])
                kept = []
                for score, vx, vy, track in options:
                    if any(abs(vx-a) + abs(vy-b) < 3*s for _, a, b, _ in kept):
                        continue
                    seq = track[-79:] + [(i, x, y)]
                    kept.append((score, vx, vy, seq))
                    if len(seq) >= 5:
                        duration = i - seq[0][0]
                        distance = math.hypot(x - seq[0][1], y - seq[0][2])
                        velocity = distance / duration
                        # Baseline cameras foreshorten a shot approaching the lens.
                        # Accept slower vertical motion only with sustained support.
                        vertical = len(seq) >= 14 and abs(y - seq[0][2]) > .7 * distance
                        floor = 4 * s if vertical else 6.7 * s
                        if distance >= 82 * self.scale and score > .57 * duration and velocity > floor:
                            quality = (score + min(distance/s, 450) * .022) * min(1, velocity / (15*s))
                            finished.append((quality, seq))
                    if len(kept) >= 3:
                        break
                current.append((x, y, kept))
            history.append(current)
            endings.extend(sorted(finished, key=lambda p: -p[0])[:7])
        # A tennis rally has only one active ball. Prefer coherent, long
        # tracks; suppress shorter overlapping flashes and duplicate paths.
        endings.sort(key=lambda p: -p[0])
        spans = []
        used = bytearray(len(self.frames))
        for _, seq in endings:
            a, b = seq[0][0], seq[-1][0]
            if used[a] and len(seq) > 5:
                seq = seq[1:]
                a = seq[0][0]
            if any(used[a:b+1]):
                continue
            if not self._plausible(seq):
                continue
            used[a:b+1] = bytes([1]) * (b-a+1)
            spans.append(seq)
        spans.sort(key=lambda t: t[0][0])
        return spans

    def _plausible(self, seq):
        # Limit ambiguous edge-driven matches during camera shakes.
        hits = sum(len(self.frames[k]) >= 21 for k, _, _ in seq)
        if hits > len(seq) * (.58 if len(seq) < 18 else .38):
            return False
        times, x, y = zip(*seq)
        if min(y) > self.height * .895:
            return False
        distance = math.hypot(x[-1]-x[0], y[-1]-y[0])
        if len(seq) < 6 and distance < 180*self.scale:
            return False
        if distance < 160*self.scale:
            # Compact arcs have to be smoother to rule out racket and shoe highlights.
            dt = np.diff(times)
            vx = np.diff(x) / dt
            vy = np.diff(y) / dt
            residual = np.mean(np.hypot(np.diff(vx), np.diff(vy)))
            if residual > 1.65 * max(.68, self.scale) * (30/self.fps)**2:
                return False
            if np.mean(vy) > 0 and vy[0] - vy[-1] > 3.5 * self.scale:
                return False
        return True

    def _join(self, spans):
        joined = []
        for nxt in spans:
            if joined and self._same_arc(joined[-1], nxt):
                joined[-1].extend(nxt)
            else:
                joined.append(nxt[:])
        return joined

    def _same_arc(self, left, right):
        i0, x0, y0 = left[-1]
        i1, x1, y1 = right[0]
        gap = i1 - i0
        if gap > round(self.fps*.48):
            return False
        # Estimate velocities on both sides, allowing a vertical sign
        # change at a bounce but not horizontal reversal at a racket.
        a, ax, ay = left[-4]
        b, bx, by = right[3]
        vx0, vy0 = (x0-ax)/(i0-a), (y0-ay)/(i0-a)
        vx1, vy1 = (bx-x1)/(b-i1), (by-y1)/(b-i1)
        if vx0*vx1 < 0:
            return False
        ux, uy = (x1-x0)/gap, (y1-y0)/gap
        s = self.scale * 30 / self.fps
        if abs(ux - (vx0 + vx1)*.5) > 4*s + .34*abs(ux):
            return False
        margin = 4*s + .15*gap*s
        return min(vy0, vy1)-margin <= uy <= max(vy0, vy1)+margin

    @staticmethod
    def _interpolate(seq):
        ts, x, y = zip(*seq)
        samples = range(ts[0], ts[-1]+1)
        vv = np.interp(samples, ts, y)
        # When both adjacent slopes clearly indicate a bounce, interpolate
        # along each limb to their intersection instead of flattening the V.
        for k in range(2, len(ts) - 3):
            gap = ts[k + 1] - ts[k]
            if gap < 3:
                continue
            down = (y[k] - y[k-2]) / (ts[k] - ts[k-2])
            up = (y[k+3] - y[k+1]) / (ts[k+3] - ts[k+1])
            if down > 1 and up < -1:
                for j in range(1, gap):
                    z = min(y[k]+j*down, y[k+1]+(j-gap)*up)
                    idx = ts[k]-ts[0]+j
                    vv[idx] = max(vv[idx], z)
        return list(zip(samples, np.interp(samples, ts, x).tolist(), vv.tolist()))
