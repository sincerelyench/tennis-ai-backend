"""Minimap API and worker integration without loading a detector or calling Qwen."""
from __future__ import annotations

import io
import json
import os
import queue
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi import HTTPException, Request, UploadFile

from pipeline.minimap import MapInputError

with patch.dict(os.environ, {"TENNIS_AI_NO_WORKER": "1"}):
    from web import app as api


class MinimapTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        base = Path(temp.name)
        jobs, maps = base / "jobs", base / "maps"
        jobs.mkdir()
        maps.mkdir()
        patches = patch.multiple(api, JOBS_DIR=jobs, MAP_JOBS_DIR=maps, _jobs={}, _order=[], _q=queue.Queue())
        patches.start()
        self.addCleanup(patches.stop)
        self.request = Request({"type": "http", "path": "/", "headers": [(b"host", b"testserver")]})

    @staticmethod
    def video(name="rally.MOV", size=2048):
        return UploadFile(filename=name, file=io.BytesIO(b"x" * size))

    async def enqueue_map(self):
        result = await api.minimap(self.video())
        job_id = result["job_id"]
        self.assertRegex(job_id, r"^[0-9a-f]{24}$")
        self.assertEqual(api._q.get_nowait(), job_id)
        return job_id, api.MAP_JOBS_DIR / job_id

    @staticmethod
    def fake_map(source, folder, progress):
        assert source.read_bytes() == b"x" * 2048
        progress({"stage": "tracking", "progress": 35, "message": "定位中"})
        assert api.job_status(folder.name)["progress"] == 35
        (folder / "map.mp4").write_bytes(b"mp4")
        (folder / "cover.jpg").write_bytes(b"jpeg")
        return {"summary": "注意回位", "shots": 3, "tracking": "ball", "duration_s": 9.5,
                "ai_source": "qwen4-max", "note": "示例"}

    async def test_complete_recover_and_download(self):
        job_id, folder = await self.enqueue_map()
        status = api.job_status(job_id)
        self.assertEqual((status["kind"], status["status"], status["queue_position"]), ("minimap", "queued", 1))
        self.assertNotIn("videos", status)
        self.assertNotIn("source.mov", (folder / "status.json").read_text())
        self.assertTrue((folder / "source.mov").is_file())
        with self.assertRaises(HTTPException):
            api.job_file(job_id, "source.mov")
        with self.assertRaises(HTTPException):
            api.job_report(job_id, self.request)
        with patch("pipeline.minimap.run_map", self.fake_map):
            api._run(job_id)
        self.assertEqual(api.job_status(job_id)["status"], "done")
        self.assertFalse((folder / "source.mov").exists())
        self.assertNotIn("video_url", json.loads((folder / "report.json").read_text()))
        with patch.dict(os.environ, {"PUBLIC_BASE_URL": "https://example.test/tennis"}):
            result = json.loads(api.job_report(job_id, self.request).body)
        self.assertEqual(result["kind"], "minimap")
        self.assertEqual(result["shots"], 3)
        base = f"https://example.test/tennis/jobs/{job_id}/"
        self.assertEqual(result["video_url"], base + "map.mp4")
        self.assertEqual(result["download_url"], base + "map.mp4?download=1")
        self.assertEqual(result["cover_url"], base + "cover.jpg")
        self.assertIn("inline", api.job_file(job_id, "map.mp4").headers["content-disposition"])
        download = api.job_file(job_id, "map.mp4", download=True)
        self.assertEqual(download.media_type, "video/mp4")
        self.assertIn("attachment", download.headers["content-disposition"])
        self.assertEqual(api.job_file(job_id, "cover.jpg").media_type, "image/jpeg")
        (folder / "scratch.mp4").write_bytes(b"not public")
        for name in ("scratch.mp4", "status.json", "report.json", "../map.mp4"):
            with self.assertRaises(HTTPException):
                api.job_file(job_id, name)
        with self.assertRaises(HTTPException):
            api.regenerate(job_id)
        api._jobs.clear()
        api._order.clear()
        api._recover()
        self.assertEqual(api.job_status(job_id)["status"], "done")
        self.assertTrue((folder / "map.mp4").exists())
        self.assertEqual(api.recent()["items"], [])

    async def test_reject_bad_uploads_and_clean_partial_files(self):
        with patch.object(api, "MAX_UPLOAD", 1024):
            for upload in (self.video("test.pdf"), self.video(size=2), self.video(size=1025)):
                with self.assertRaises(HTTPException) as error:
                    await api.minimap(upload)
                self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(list(api.MAP_JOBS_DIR.iterdir()), [])
        self.assertTrue(api._q.empty())

    async def test_user_errors_and_private_internal_failures(self):
        for exc in (MapInputError("录像超过两分钟"), RuntimeError("internal detail")):
            job_id, folder = await self.enqueue_map()
            (folder / "rendering.mp4").touch()
            (folder / "cover.jpg").touch()
            with patch("pipeline.minimap.run_map", side_effect=exc):
                api._run(job_id)
            status = api.job_status(job_id)
            self.assertEqual(status["status"], "error")
            if isinstance(exc, MapInputError):
                self.assertEqual(status["message"], str(exc))
            self.assertNotIn("internal detail", status["message"])
            self.assertEqual([p.name for p in folder.iterdir()], ["status.json"])

    async def test_shared_queue_and_restart(self):
        classic_id = "a" * 12
        classic = api.JOBS_DIR / classic_id
        classic.mkdir()
        api._submit([("demo.mp4", "side")], api.Profile.parse(), "球员甲", classic_id, keep=True)
        self.assertEqual(api._q.get_nowait(), classic_id)
        job_id, folder = await self.enqueue_map()
        self.assertEqual(api.job_status(job_id)["queue_position"], 2)
        with patch.dict(os.environ, {"DASHSCOPE_API_KEY": "configured"}):
            status = api.health()
            self.assertEqual(status["jobs_in_queue"], 2)
            self.assertTrue(status["minimap"])
        (classic / "report.json").write_text('{"n_swings":5}')
        api._set(classic_id, status="done")
        api._set(job_id, status="running")
        api._jobs.clear()
        api._order.clear()
        api._recover()
        self.assertEqual(api.job_status(job_id)["status"], "error")
        self.assertFalse((folder / "source.mov").exists())
        self.assertEqual([r["id"] for r in api.recent()["items"]], [classic_id])


if __name__ == "__main__":
    unittest.main()
