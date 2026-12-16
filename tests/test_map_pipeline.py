"""Geometry, model I/O and media limits, without downloading a model or calling Qwen."""

from __future__ import annotations

import io
import json
import unittest
from pathlib import Path
from unittest.mock import patch

import cv2 as cv
import numpy as np

from pipeline import map_court, minimap
from pipeline.map_court import LINES, MARKS, Court, project
from pipeline.map_tracking import Motion, player_tracks, reconstruct


def side_camera():
    # Optical axis looks at centre court from (0, -23, 8).
    pitch = np.arctan2(8, 23)
    c, s = np.cos(pitch), np.sin(pitch)
    rot = np.array([[1, 0, 0], [0, -s, -c], [0, c, -s]])
    K = np.array([[864, 0, 640], [0, 864, 360], [0, 0, 1]])
    return Court(K @ np.c_[rot, -rot @ [0, -23, 8]], True, 1.0)


class CourtTests(unittest.TestCase):
    def test_solve_and_reject_missing_paint(self):
        court = side_camera()
        marks = project(court.floor(), MARKS)
        mask = np.zeros((720, 1280), np.uint8)
        for line in LINES:
            a, b = np.rint(project(court.floor(), line)).astype(np.int32)
            cv.line(mask, a, b, 1, 3)
        estimated = map_court._fit(marks, True, mask)
        self.assertIsNotNone(estimated)
        self.assertGreater(estimated.quality, 0.8)
        np.testing.assert_allclose(estimated.ground(marks), MARKS, atol=0.25)
        self.assertIsNone(map_court._fit(marks, True, mask * 0))

    def test_cropped_coordinates_and_bad_responses(self):
        guess = {
            "a": [[100, 100], [100, 900]],
            "b": [[850, 880], [850, 300]],
            "net": [[400, 400], [500, 500]],
            "side_view": True,
        }
        pts, side = next(map_court._hypotheses(guess, 1000, 700, 200))
        self.assertTrue(side)
        np.testing.assert_allclose(pts[:2], [[100, 650], [100, 250]])
        for malformed in ({}, {"court": False}, dict(guess, a=[[0, 0]]), dict(guess, b=[[0, "NaN"], [0, 0]])):
            self.assertFalse(list(map_court._hypotheses(malformed, 1000, 700, 200)))

    def test_camera_shift(self):
        rng = np.random.default_rng(42)
        image = rng.integers(10, 230, (320, 640, 3), dtype=np.uint8)
        move = np.array([[1.0, 0, 4], [0, 1, -2]])
        motion = Motion(image)
        shift = motion.update(cv.warpAffine(image, move, (640, 320)))
        np.testing.assert_allclose(project(shift, [[290, 140]]), [[294, 138]], atol=0.25)
        with self.assertRaises(RuntimeError):
            Motion(image * 0).update(image)

    def test_player_gaps_and_spectators(self):
        court = side_camera()
        boxes = []
        for x, y in [(-11, 1), (10, -2), (-10, 10)]:
            foot, head = project(court.camera, [[x, y, 0], [x, y, 1.75]])
            boxes.append([foot[0] - 10, head[1], foot[0] + 10, foot[1] + 1, 0.9])
        tracks = player_tracks(100, 30, [court.camera] * 100, {i: boxes for i in [0, 4, 8, 90, 94, 98]})
        np.testing.assert_allclose(tracks[2], [(-11, 1), (10, -2)], atol=0.05)
        self.assertEqual(tracks[50], [None, None])

    def test_observed_flight_only(self):
        court = side_camera()
        t = np.arange(24) / 30
        xyz = np.column_stack((-9 + 26 * np.log1p(0.43 * t) / 0.43, np.zeros(len(t)), 1 + 4 * t - 4.905 * t * t))
        flight = [(i + 8, *p) for i, p in enumerate(project(court.camera, xyz))]
        paths, bounces, count = reconstruct(court, [np.eye(3)] * 50, [flight, flight[:3]], 30)
        self.assertEqual(count, 1)
        self.assertEqual(set(paths), set(range(8, 32)))
        self.assertEqual(bounces, {})


class WorkflowTests(unittest.TestCase):
    def test_single_scaled_image_and_json_limit(self):
        reply = json.dumps({"choices": [{"message": {"content": '{"court":false}'}}]}).encode()
        with (
            patch.object(map_court, "env", return_value="test"),
            patch("urllib.request.urlopen", return_value=io.BytesIO(reply)) as send,
        ):
            self.assertEqual(map_court.ask("court", np.zeros((180, 320, 3), np.uint8)), {"court": False})
            body = json.loads(send.call_args.args[0].data)
            self.assertEqual(body["model"], "qwen4-max")
            self.assertFalse(body["enable_thinking"])
            self.assertLessEqual(body["max_tokens"], 300)
            self.assertEqual([x["type"] for x in body["messages"][0]["content"]], ["image_url", "text"])
        with (
            patch.object(map_court, "env", return_value="test"),
            patch("urllib.request.urlopen", side_effect=TimeoutError),
        ):
            self.assertEqual(map_court.ask("summary"), {})

    def test_recap_sends_summary_and_falls_back(self):
        players = [[(-11.23456, 1), (10, 0)]] * 50
        with patch.object(minimap, "ask", return_value={"summary": "甲方击球后应及时回位。"}) as ask:
            text, source = minimap._recap(players, {})
            self.assertEqual((text, source), ("A方击球后应及时回位。", "qwen4-max"))
            self.assertEqual(len(ask.call_args.args), 1)
            self.assertNotIn("11.23456", ask.call_args.args[0])
        for response in ({}, {"summary": "甲方正手得分，应继续保持。"}, {"summary": "一共打了30拍。"}):
            with patch.object(minimap, "ask", return_value=response):
                self.assertEqual(minimap._recap(players, {})[1], "local")

    def test_reject_oversized_or_invalid_before_inference(self):
        for info in ((30, 30, 1280, 720), (30, 3700, 1280, 720), (30, 300, 30, 10), (30, 300, 10000, 5000)):
            with patch.object(minimap, "_probe", return_value=info), patch.object(minimap, "_analyse") as analyze:
                with self.assertRaises(minimap.MapInputError):
                    minimap.run_map(Path("movie.mp4"), Path("."), lambda p: None)
                analyze.assert_not_called()


if __name__ == "__main__":
    unittest.main()
