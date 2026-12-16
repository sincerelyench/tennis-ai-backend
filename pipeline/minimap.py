"""Generate a playable single-camera tennis map without sending video to the model."""

from __future__ import annotations

import logging
import subprocess
from collections import deque
from contextlib import contextmanager
from pathlib import Path

import cv2 as cv
import numpy as np

from pipeline.job import _probe, get_model
from pipeline.map_ball import BallTracker
from pipeline.map_court import ask, calibrate
from pipeline.map_render import MapRenderer
from pipeline.map_tracking import Motion, people_batch, player_tracks, reconstruct
from pipeline.render import output_size

LOG = logging.getLogger(__name__)
MAX_SECONDS = 120


class MapInputError(RuntimeError):
    """Only these messages are safe for the user."""


@contextmanager
def _decode(path, size, fps):
    # Both passes use the same presentation timestamps, including phone VFR movies.
    w, h = size
    proc = subprocess.Popen(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-threads",
            "3",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
            str(path),
            "-map",
            "0:v:0",
            "-an",
            "-t",
            str(MAX_SECONDS + 1),
            "-filter_threads",
            "2",
            "-vf",
            f"fps={fps},scale={w}:{h},setsar=1",
            "-pix_fmt",
            "bgr24",
            "-f",
            "rawvideo",
            "-",
        ],
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )

    def frames():
        while True:
            data = proc.stdout.read(w * h * 3)
            if not data:
                if proc.wait() != 0:
                    raise MapInputError("视频解码失败，请转为普通 MP4 后再试")
                return
            if len(data) != w * h * 3:
                raise MapInputError("视频内容不完整，请重新上传")
            yield np.frombuffer(bytearray(data), np.uint8).reshape(h, w, 3)

    try:
        yield frames()
    finally:
        proc.stdout.close()
        if proc.poll() is None:
            proc.kill()
        proc.wait()


def _analyse(source, size, fps, expected, progress):
    model = get_model()
    step = max(1, round(fps / 7.5))
    tracker = BallTracker(*size, fps)
    transforms, detections, pending = [], {}, []

    def flush():
        if not pending:
            return
        selected = [(i, f) for i, f in pending if i % step == 0]
        cams = [transforms[i] @ court.camera for i, _ in selected]
        boxes = people_batch(model, [img for _, img in selected], cams)
        for (i, _), people in zip(selected, boxes):
            detections[i] = people
        for i, img in pending:
            tracker.add(img, [b[:4] for b in detections[i - i % step]])
        pending.clear()

    with _decode(source, size, fps) as stream:
        for i, img in enumerate(stream):
            if i >= fps * MAX_SECONDS:
                raise MapInputError("请上传不超过 2 分钟的单打片段")
            if i == 0:
                try:
                    court = calibrate(img)
                except RuntimeError as exc:
                    raise MapInputError(str(exc)) from exc
                motion = Motion(img)
                LOG.info("minimap court score %.3f", court.quality)
            if i % 2 == 0:
                try:
                    trans = motion.update(img)
                except RuntimeError as exc:
                    raise MapInputError(str(exc)) from exc
                if motion.lost > fps:
                    raise MapInputError("镜头移动过大或出现切镜，请选用固定机位的连续片段")
                if i:
                    transforms[-1] = (transforms[-1] + trans) * 0.5
            transforms.append(trans)
            pending.append((i, img))
            if len(pending) >= step * 4:
                flush()
            if i % max(1, fps) == 0:
                progress(
                    {
                        "stage": "tracking",
                        "progress": int(10 + min(45, 45 * i / expected)),
                        "message": "正在追踪球员和网球…",
                    }
                )
        flush()
    n = len(transforms)
    if n < fps * 2:
        raise MapInputError("录像太短，请上传至少 2 秒的连续片段")
    progress({"stage": "model", "progress": 56, "message": "正在拟合三维球路和落点…"})
    cameras = np.asarray(transforms) @ court.camera
    players = player_tracks(n, fps, cameras, detections)
    flights = tracker.finish()
    paths, bounces, count = reconstruct(court, transforms, flights, fps)
    visible = [sum(pair[k] is not None for pair in players) for k in range(2)]
    LOG.info(
        "minimap coverage %s/%d frames, %d/%d flights, %d ball frames, %d bounces",
        visible,
        n,
        count,
        len(flights),
        len(paths),
        len(bounces),
    )
    if max(visible) < min(0.25 * n, fps * 2) or (not count and max(visible) < 0.45 * n and min(visible) < 0.1 * n):
        raise MapInputError("没有持续识别到场上球员，请选用人物清晰、能看到球场两端的单打录像")
    return players, paths, bounces, count


def _recap(players, bounces):
    # No raw user captions, names, detected text, or precise per-frame positions.
    observations = []
    for k, name in enumerate(("甲", "乙")):
        points = np.array([pair[k] for pair in players if pair[k] is not None])
        if len(points) < len(players) * 0.22:
            continue
        longitudinal = abs(points[:, 0])
        zone = "底线附近" if np.median(longitudinal) > 9 else "场内"
        front = (
            "，前后移动范围较大" if np.percentile(longitudinal, 90) - np.percentile(longitudinal, 10) > 4 else ""
        )
        lateral = np.percentile(points[:, 1], 90) - np.percentile(points[:, 1], 10)
        observations.append(f"{name}方主要在{zone}，横向活动{'较多' if lateral > 3 else '较少'}{front}")
    if len(bounces) >= 2:
        ys = [y for _, y, _ in bounces.values()]
        observations.append("可见落点横向较分散" if np.ptp(ys) > 4 else "可见落点横向较集中")
    fallback = "注意观察击球后的回位，下一拍前保持小步调整。"
    if not observations:
        return fallback, "local"
    prompt = (
        "你是网球教练。以下是单机位估算的部分走位与落点。只据此用一句中文给出有针对性的训练建议，"
        "最多38字。不能推断正反手、比分、速度、胜负或精确拍数。用甲方和乙方称呼，禁止英文及数字。"
        '只返回JSON {"summary":"…"}。' + "；".join(observations)
    )
    text = ask(prompt).get("summary")
    if (
        isinstance(text, str)
        and 7 <= len(text) <= 44
        and all("\u4e00" <= s <= "\u9fff" or s in "！。，、；：‘’“”" for s in text)
        and not any(x in text for x in ("正手", "反手", "赢", "比分", "得分", "失分", "制胜"))
    ):
        return text.replace("甲", "A").replace("乙", "B"), "qwen4-max"
    return fallback, "local"


def _render(source, job_dir, size, fps, players, paths, bounces, renderer, progress):
    w, h = size
    out = job_dir / "rendering.mp4"
    proc = subprocess.Popen(
        [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-nostdin",
            "-y",
            "-f",
            "rawvideo",
            "-pix_fmt",
            "bgr24",
            "-s",
            f"{w}x{h}",
            "-r",
            str(fps),
            "-i",
            "-",
            "-protocol_whitelist",
            "file,pipe",
            "-i",
            str(source),
            "-map",
            "0:v:0",
            "-map",
            "1:a:0?",
            "-map_metadata",
            "-1",
            "-map_chapters",
            "-1",
            "-threads",
            "3",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "112k",
            "-af",
            "apad",
            "-shortest",
            "-movflags",
            "+faststart",
            str(out),
        ],
        stdin=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
    )
    shot = 0
    marks = []
    trail = deque(maxlen=max(3, round(fps * 0.38)))
    cover = list(paths)[len(paths) // 2] if paths else len(players) // 2
    try:
        with _decode(source, size, fps) as frames:
            for i, pair in enumerate(players):
                img = next(frames, None)
                if img is None:
                    raise MapInputError("视频帧不完整，请换一段录像")
                ball = None
                if i in paths:
                    group, uv, ball = paths[i]
                    if group != shot:
                        trail.clear()
                    shot = group
                    trail.append(uv)
                else:
                    trail.clear()
                if i in bounces:
                    marks.append(bounces[i])
                img = renderer.draw(img, i, pair, ball, shot, marks, list(trail))
                if i == cover:
                    cv.imwrite(str(job_dir / "cover.jpg"), img, [cv.IMWRITE_JPEG_QUALITY, 88])
                proc.stdin.write(memoryview(img))
                if i % fps == 0:
                    progress(
                        {
                            "stage": "render",
                            "progress": int(64 + 34 * i / len(players)),
                            "message": "正在合成带小地图的视频…",
                        }
                    )
        proc.stdin.close()
        if proc.wait(timeout=45) != 0 or not out.is_file() or out.stat().st_size < 1000:
            raise RuntimeError("video encoder failed")
        out.replace(job_dir / "map.mp4")
    finally:
        if proc.poll() is None:
            proc.kill()
        proc.wait()
        proc.stdin.close()
        out.unlink(missing_ok=True)


def run_map(source: Path, job_dir: Path, progress):
    progress({"stage": "court", "progress": 3, "message": "Qwen4-Max 正在定位主球场…"})
    try:
        srcfps, n, w, h = _probe(source)
    except (ValueError, RuntimeError, OverflowError, cv.error) as exc:
        raise MapInputError("无法读取视频，请尝试转为 MP4 格式") from exc
    if 0 < n / srcfps < 1.95:
        raise MapInputError("录像太短，请上传至少 2 秒的连续片段")
    if n > 0 and n / srcfps > MAX_SECONDS + 0.1:
        raise MapInputError("请上传不超过 2 分钟的单打片段")
    if min(w, h) < 200 or w * h > 34_000_000 or max(w, h) > 5 * min(w, h):
        raise MapInputError("请使用画面清晰、常规比例的横屏或竖屏视频")
    fps = max(5, min(30, round(srcfps)))
    size = output_size(w, h)
    expected = max(1, round(n * fps / srcfps)) if n else MAX_SECONDS * fps
    players, paths, bounces, count = _analyse(source, size, fps, expected, progress)
    progress({"stage": "ai", "progress": 60, "message": "正在生成回合建议…"})
    summary, ai = _recap(players, bounces)
    mode = "ball" if count else "players"
    renderer = MapRenderer(*size, fps, summary, ai, mode, total_frames=len(players))
    _render(source, job_dir, size, fps, players, paths, bounces, renderer, progress)
    note = (
        "单机位估算。只展示识别到的轨迹片段，段数不等于击球次数。"
        if count
        else "网球太小或遮挡较多，本次仅展示可识别的球员走位。"
    )
    if any(sum(pair[k] is not None for pair in players) < len(players) * 0.22 for k in (0, 1)):
        note += "有一方识别不足，走位可能不完整。"
    return {
        "kind": "minimap",
        "tracking": mode,
        "summary": summary,
        "ai_source": ai,
        "duration_s": round(len(players) / fps, 2),
        "shots": count,
        "note": note,
    }
