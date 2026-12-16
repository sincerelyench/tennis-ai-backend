"""QIDO TENNIS AI: technique assessments and single-camera tennis minimaps."""

from __future__ import annotations

import json
import os
import queue
import re
import shutil
import sys
import threading
import time
import traceback
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from pipeline import brand as brands  # noqa: E402
from pipeline import cursor_client, oss  # noqa: E402
from pipeline.env import env  # noqa: E402
from pipeline.job import Job, get_model  # noqa: E402
from pipeline.profile import Profile, options  # noqa: E402

VERSION = "3.0"
JOBS_DIR = ROOT / "outputs" / "jobs"
MAP_JOBS_DIR = Path(env("MINIMAP_JOBS_DIR") or ROOT / "outputs" / "minimap")
STATIC = Path(__file__).resolve().parent / "static"
SAMPLE = ROOT / "samples" / "demo.mp4"
VIDEO_EXT = {".mp4", ".mov", ".m4v", ".webm", ".avi", ".mkv"}
MAX_UPLOAD = 500 * 1024 * 1024
_ID = re.compile(r"^[0-9a-f]{12}$")
_MAP_ID = re.compile(r"^[0-9a-f]{24}$")
_MAP_FILES = ("map.mp4", "cover.jpg")

JOBS_DIR.mkdir(parents=True, exist_ok=True)
MAP_JOBS_DIR.mkdir(parents=True, exist_ok=True)

_jobs: dict[str, dict] = {}
_order: list[str] = []
_lock = threading.Lock()
_q: queue.Queue[str] = queue.Queue()


def _now() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def _check_id(job_id: str) -> Path:
    if _MAP_ID.fullmatch(job_id):
        return MAP_JOBS_DIR / job_id
    if _ID.fullmatch(job_id):
        return JOBS_DIR / job_id
    raise HTTPException(404, "报告不存在")


def _write_status(job_id: str) -> None:
    job = _jobs[job_id]
    path = _check_id(job_id) / "status.json"
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps({k: v for k, v in job.items() if k != "videos"}, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _set(job_id: str, **kw) -> None:
    with _lock:
        job = _jobs.get(job_id)
        if job is None:
            return
        job.update(kw)
        job["updated_at"] = _now()
        _write_status(job_id)


def _render_map(job_id: str, source: Path, job_dir: Path) -> bool:
    from pipeline.minimap import MapInputError, run_map

    def update(data: dict) -> None:
        _set(job_id, **{k: data[k] for k in ("stage", "progress", "message") if k in data})

    try:
        report = run_map(source, job_dir, update)
    except MapInputError as exc:
        _set(job_id, status="error", message=str(exc))
        return False
    if not (job_dir / "map.mp4").stat().st_size:
        raise RuntimeError("empty minimap output")
    tmp = job_dir / "report.tmp"
    tmp.write_text(json.dumps({**report, "kind": "minimap", "id": job_id}, ensure_ascii=False), encoding="utf-8")
    tmp.replace(job_dir / "report.json")
    return True


def _clean_map(job_dir: Path, done: bool) -> None:
    # Delete only the pipeline's own files, including partial output from a restart.
    remove = {f"source{ext}" for ext in VIDEO_EXT}
    remove.update(("report.tmp", "rendering.mp4"))
    if not done:
        remove.update((*_MAP_FILES, "report.json"))
    for name in remove:
        (job_dir / name).unlink(missing_ok=True)


def _run(job_id: str) -> None:
    job = _jobs[job_id]
    job_dir = _check_id(job_id)
    is_map = job.get("kind") == "minimap"
    try:
        _set(job_id, status="running", stage="court" if is_map else "pose", progress=2,
             message="开始定位球场…" if is_map else "开始识别骨骼…", started=time.time())
        videos = [(Path(p), v) for p, v in job["videos"]]
        if is_map:
            if not _render_map(job_id, videos[0][0], job_dir):
                return
        else:
            prof = Profile.from_dict(job.get("profile") or {"technique": job.get("technique")})
            Job(job_dir, videos, prof, job.get("player") or "", lambda p: _set(job_id, **p),
                brand=job.get("brand") or brands.DEFAULT).run()
        _set(job_id, status="done", stage="done", progress=100, message="完成",
             elapsed_s=round(time.time() - job["started"], 1))
    except Exception as exc:  # noqa: BLE001
        if is_map:
            print(f"[minimap] {job_id} failed: {type(exc).__name__}", flush=True)
            msg = "小地图生成失败，请稍后重试或更换录像。"
        else:
            traceback.print_exc()
            msg = str(exc) if isinstance(exc, RuntimeError) else "分析失败，请换一段录像再试"
        _set(job_id, status="error", message=msg)
    finally:
        if is_map:
            _clean_map(job_dir, job["status"] == "done")
        elif not job.get("keep_source"):
            for p, _ in job["videos"]:
                if Path(p).parent == job_dir:
                    Path(p).unlink(missing_ok=True)


def _worker() -> None:
    try:
        get_model()
    except Exception:  # noqa: BLE001
        traceback.print_exc()
    while True:
        job_id = _q.get()
        try:
            _run(job_id)
        except OSError as exc:
            # A filesystem failure in status persistence or cleanup must not stop the queue.
            print(f"[worker] {job_id} storage error: {type(exc).__name__}", flush=True)
        finally:
            _q.task_done()


def _recover() -> None:
    dirs = (d for root, pattern in ((JOBS_DIR, _ID), (MAP_JOBS_DIR, _MAP_ID))
            for d in root.iterdir() if pattern.fullmatch(d.name) and not d.is_symlink() and d.is_dir())
    for d in sorted(dirs, key=lambda p: p.stat().st_mtime):
        st = d / "status.json"
        if not st.is_file():
            if _MAP_ID.fullmatch(d.name):
                # Shutdown midway through a multipart upload, before _enqueue.
                for ext in VIDEO_EXT:
                    (d / f"source{ext}").unlink(missing_ok=True)
            continue
        try:
            job = json.loads(st.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            continue
        if not isinstance(job, dict) or not job.get("status"):
            continue
        if job["status"] in ("queued", "running"):
            job.update(status="error", message="服务重启，任务中断，请重新上传")
        if _MAP_ID.fullmatch(d.name):
            job["kind"] = "minimap"
            _clean_map(d, job["status"] == "done")
        _jobs[d.name] = job
        _order.append(d.name)
        _write_status(d.name)


def _queue_position(job_id: str) -> int:
    with _lock:
        waiting = [j for j in _order if _jobs[j].get("status") == "queued"]
    return waiting.index(job_id) + 1 if job_id in waiting else 0


def _enqueue(job_id: str, videos: list[tuple[str, str | None]], **fields) -> dict:
    with _lock:
        _jobs[job_id] = {
            "id": job_id,
            "status": "queued",
            "stage": "queued",
            "progress": 0,
            "message": "排队中…",
            "videos": videos,
            "created_at": _now(),
            **fields,
        }
        try:
            _write_status(job_id)
        except OSError:
            _jobs.pop(job_id, None)
            raise
        _order.append(job_id)
        _q.put(job_id)
    return {"job_id": job_id}


def _submit(videos: list[tuple[str, str | None]], prof: Profile, player: str, job_id: str, keep: bool = False,
            brand: str = brands.DEFAULT) -> dict:
    return _enqueue(job_id, videos, technique=prof.technique, profile=prof.public(), player=player,
                    brand=brand, keep_source=keep)


app = FastAPI(title="QIDO TENNIS AI")
# Browser clients on other sites (e.g. the 涨球乐 web app). WeChat mini programs do not need CORS.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in env("CORS_ORIGINS", "https://yqchen.blog").split(",") if o.strip()],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)

if os.environ.get("TENNIS_AI_NO_WORKER") != "1":
    _recover()
    threading.Thread(target=_worker, name="pose-worker", daemon=True).start()
    threading.Thread(target=cursor_client.warm, name="cursor-warm", daemon=True).start()


@app.get("/api/health")
def health():
    with _lock:
        busy = sum(1 for j in _jobs.values() if j.get("status") in ("queued", "running"))
    return {"ok": True, "version": VERSION, "sample": SAMPLE.is_file(), "jobs_in_queue": busy,
            "minimap": bool(env("DASHSCOPE_API_KEY")),
            "ai": cursor_client.available(), "options": options(), "brands": list(brands.BRANDS)}


async def _save_upload(up: UploadFile, dst: Path) -> None:
    size = 0
    with dst.open("wb") as f:
        while True:
            chunk = await up.read(4 * 1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > MAX_UPLOAD:
                raise HTTPException(400, "单个视频不能超过 500MB")
            f.write(chunk)
    if size < 1000:
        raise HTTPException(400, f"{up.filename} 文件太小或已损坏")


@app.post("/api/analyze")
async def analyze(
    side: UploadFile | None = File(default=None),
    back: UploadFile | None = File(default=None),
    technique: str = Form(default="forehand"),
    handed: str = Form(default="auto"),
    backhand: str = Form(default="two"),
    level: str = Form(default=""),
    age: str = Form(default="adult"),
    player: str = Form(default=""),
    sample: str = Form(default="0"),
    brand: str = Form(default=brands.DEFAULT),
):
    prof = Profile.parse(technique, backhand, handed, level, age)
    brand = brands.get(brand).key
    player = player.strip()[:30]
    job_id = uuid.uuid4().hex[:12]
    job_dir = JOBS_DIR / job_id

    if sample in ("1", "true"):
        if not SAMPLE.is_file():
            raise HTTPException(400, "服务器上没有样例视频")
        job_dir.mkdir(parents=True)
        return _submit([(str(SAMPLE), "side")], prof, player or "样例学员", job_id, keep=True, brand=brand)

    uploads = [(u, v) for u, v in ((side, "side"), (back, "back")) if u is not None and u.filename]
    if not uploads:
        raise HTTPException(400, "请至少上传一段录像（侧面或背面）")
    job_dir.mkdir(parents=True)
    videos: list[tuple[str, str | None]] = []
    try:
        for up, view in uploads:
            ext = Path(up.filename).suffix.lower()
            if ext not in VIDEO_EXT:
                raise HTTPException(400, "请上传 mp4 / mov / webm 视频")
            dst = job_dir / f"src_{view}{ext}"
            await _save_upload(up, dst)
            videos.append((str(dst), view))
    except HTTPException:
        shutil.rmtree(job_dir, ignore_errors=True)
        raise
    return _submit(videos, prof, player, job_id, brand=brand)


@app.post("/api/minimap")
async def minimap(video: UploadFile):
    ext = Path(video.filename or "").suffix.lower()
    if ext not in VIDEO_EXT:
        raise HTTPException(400, "请上传 MP4、MOV、M4V、WebM、AVI 或 MKV 视频")
    job_id = uuid.uuid4().hex[:24]
    job_dir = MAP_JOBS_DIR / job_id
    source = job_dir / f"source{ext}"
    job_dir.mkdir(parents=True)
    queued = False
    try:
        await _save_upload(video, source)
        task = _enqueue(job_id, [(str(source), None)], kind="minimap")
        queued = True
        return task
    except OSError:
        raise HTTPException(503, "视频保存失败，请稍后重试") from None
    finally:
        if not queued:
            shutil.rmtree(job_dir, ignore_errors=True)


@app.get("/api/jobs")
def recent(limit: int = 12):
    out = []
    with _lock:
        ids = [j for j in reversed(_order)
               if _ID.fullmatch(j) and _jobs[j].get("status") == "done"][: max(1, min(limit, 50))]
    for j in ids:
        rp = JOBS_DIR / j / "report.json"
        try:
            r = json.loads(rp.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        ai = r.get("ai") or {}
        out.append({"id": j, "created_at": r.get("created_at"), "player": r.get("player"),
                    "technique_label": r.get("technique_label"), "n_swings": r.get("n_swings"),
                    "score": r.get("score"), "ntrp": ai.get("ntrp")})
    return {"items": out}


@app.get("/api/jobs/{job_id}")
def job_status(job_id: str):
    _check_id(job_id)
    with _lock:
        job = dict(_jobs.get(job_id) or {})
    if not job:
        raise HTTPException(404, "报告不存在")
    job.pop("videos", None)
    job["queue_position"] = _queue_position(job_id)
    return job


def _public_report(job_id: str, r: dict, base: str) -> dict:
    """Absolute URLs so the website and the mini program can use the same response."""
    files = f"{base}jobs/{job_id}/"
    root = _check_id(job_id)
    if _MAP_ID.fullmatch(job_id):
        return {**r, "video_url": files + "map.mp4", "download_url": files + "map.mp4?download=1",
                "cover_url": files + "cover.jpg" if (root / "cover.jpg").is_file() else None}
    for v in r.get("views") or []:
        if v.get("video"):
            v["video_url"] = files + v["video"]
            if v.get("video_oss_key") and oss.configured():
                try:
                    v["video_url"] = oss.sign_url(v["video_oss_key"])
                except Exception:  # noqa: BLE001
                    pass
            for s in v["data"].get("swings") or []:
                for phase in ("takeback", "contact", "follow"):
                    name = f"{v['tag']}_s{int(s['index']):02d}_{phase}.jpg"
                    if (root / name).is_file():
                        s[f"{phase}_image_url"] = files + name
        if v.get("cover"):
            v["cover_url"] = files + v["cover"]
    return r


def _base(request: Request) -> str:
    return env("PUBLIC_BASE_URL").rstrip("/") + "/" if env("PUBLIC_BASE_URL") else str(request.base_url)


@app.get("/api/jobs/{job_id}/report")
def job_report(job_id: str, request: Request):
    path = _check_id(job_id) / "report.json"
    if not path.is_file():
        raise HTTPException(404, "报告还没生成")
    r = json.loads(path.read_text(encoding="utf-8"))
    return JSONResponse(_public_report(job_id, r, _base(request)), headers={"Cache-Control": "no-store"})


@app.post("/api/jobs/{job_id}/ai")
def regenerate(job_id: str):
    if _MAP_ID.fullmatch(job_id):
        raise HTTPException(404, "该任务不支持重新生成教练点评")
    job_dir = _check_id(job_id)
    if not (job_dir / "report.json").is_file():
        raise HTTPException(404, "报告还没生成")
    job = Job.load(job_dir)
    if (job.report.get("ai") or {}).get("status") == "pending":
        return {"ok": True}
    threading.Thread(target=job.regenerate_ai, daemon=True).start()
    return {"ok": True}


@app.get("/jobs/{job_id}/{name}")
def job_file(job_id: str, name: str, download: bool = False):
    root = _check_id(job_id).resolve()
    is_map = bool(_MAP_ID.fullmatch(job_id))
    if is_map and (name not in _MAP_FILES or not (root / "report.json").is_file()):
        raise HTTPException(404, "文件不存在")
    target = (root / name).resolve()
    if (target.parent != root or target.name != name or name.startswith("src_")
            or not target.is_file() or target.suffix not in (".mp4", ".jpg")):
        raise HTTPException(404, "文件不存在")
    if is_map:
        return FileResponse(target, headers={"Cache-Control": "private, max-age=86400"},
                            filename=f"QIDO-{job_id}{target.suffix}",
                            content_disposition_type="attachment" if download else "inline")
    return FileResponse(target, headers={"Cache-Control": "public, max-age=86400"})


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html", headers={"Cache-Control": "no-cache"})
