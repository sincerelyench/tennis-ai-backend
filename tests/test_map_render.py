"""Frame-level tests for the map overlay. They do not download models or run ffmpeg."""

import unittest
from unittest.mock import patch

import numpy as np

from pipeline.map_render import MapRenderer, _caption_lines, _project


class MapRenderTest(unittest.TestCase):
    @patch("pipeline.map_render._font")
    def test_caption_balances_trailing_stop(self, font):
        font.return_value.getlength.return_value = 32
        text = "双方底线横向跑动多，建议加强左右快速回位与宽落点防守练习。"
        self.assertEqual(_caption_lines(text), ["双方底线横向跑动多，", "建议加强左右快速回位与宽落点防守练习。"])
        self.assertEqual(_caption_lines("回位及时。"), ["回位及时。"])

    def test_virtual_cameras(self):
        # Elevation changes the perspective view, never the projected landing point.
        self.assertLess(_project(1, 0, 3)[1], _project(1, 0, 0)[1])
        self.assertEqual(_project(1, 0, 3, top=True), _project(1, 0, 0, top=True))
        self.assertLess(_project(-11, 0)[0], _project(11, 0)[0])
        self.assertGreater(_project(-11, 0, top=True)[1], _project(11, 0, top=True)[1])

    def test_ball_trail_and_discontinuity(self):
        r = MapRenderer(640, 360, 30, "", "local", "ball")
        frame = np.zeros((360, 640, 3), np.uint8)
        players = ((-10, 2), (11, 0))
        bounces = [(-6, -2, 1)]
        out = r.draw(frame.copy(), 0, players, (3, 0, 1), 1, bounces, [(100, 201), (150, 191)])
        self.assertTrue(out[191, 150].any())
        self.assertTrue(out[:120, 420:].any())
        self.assertFalse(out[260:, :].any())
        r.draw(frame.copy(), 1, players, (4, 0, 1), 1, bounces, [])
        self.assertEqual(len(r.flight), 2)
        r.draw(frame.copy(), 2, players, (6, 0, 1), 2, bounces, [])
        self.assertEqual(len(r.flight), 1)
        out = r.draw(frame.copy(), 3, (None, None), None, 2, bounces, [(160, 192)])
        self.assertFalse(out[192, 160].any())
        self.assertFalse(r.flight)
        self.assertFalse(any(r.paths))

    def test_player_only_portrait(self):
        r = MapRenderer(360, 640, 24, "球员 A 和球员 B 交替移动。", "qwen4-max",
                        "players", brand="zhangqiu", total_frames=240)
        frame = np.zeros((640, 360, 3), np.uint8)
        out = r.draw(frame.copy(), 0, (None, (10, -3)), (0, 0, 4), 1, [(3, 0, 1)], [(190, 350)])
        self.assertTrue(out[:160].any())
        self.assertFalse(out[160:].any())
        self.assertFalse(r.flight)
        self.assertFalse(r.marks)
        out = r.draw(frame.copy(), 230, ((np.nan, 0), None), None, 0, [], [])
        self.assertTrue(out[580:].any())
        self.assertFalse(out[200:560].any())
