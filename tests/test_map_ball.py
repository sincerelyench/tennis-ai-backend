import unittest

import cv2 as cv
import numpy as np

from pipeline.map_ball import BallTracker


class BallTrackerTest(unittest.TestCase):
    def feed(self, x, mask=False):
        tracker = BallTracker(320, 180, 30)
        for t, u in enumerate(x):
            frame = np.full((180, 320, 3), (122, 76, 11), dtype=np.uint8)
            cv.line(frame, (1, 142), (318, 142), (255, 255, 255), 2)
            cv.circle(frame, (96, 95), 3, (31, 233, 241), -1)
            boxes = []
            if u:
                v = 42 + (t % 18 - 8)**2 // 4
                cv.circle(frame, (u, v), 3, (39, 219, 255), -1)
                if mask:
                    boxes.append([u - 12, v - 12, u + 12, v + 12])
            tracker.add(frame, boxes)
        return tracker.finish()

    def test_motion_and_missing_frame(self):
        arc = self.feed([24 + i * 10 if i != 8 else None for i in range(18)])
        self.assertEqual(len(arc), 1)
        self.assertLessEqual(arc[0][0][0], 3)
        self.assertGreaterEqual(arc[0][-1][0], 14)
        self.assertIn(8, [t for t, _, _ in arc[0]])
        for t, x, y in arc[0]:
            self.assertAlmostEqual(x, 24 + t * 10, delta=2)
            self.assertAlmostEqual(y, 42 + (t - 8)**2 // 4, delta=2)

    def test_direction_change_splits_flights(self):
        xs = [24 + 10*i for i in range(18)]
        flights = self.feed(xs + xs[::-1])
        self.assertEqual(len(flights), 2)
        self.assertLess(flights[0][-1][0], flights[1][0][0])
        self.assertGreater(flights[1][0][1], flights[1][-1][1])

    def test_no_motion_and_masked_movement(self):
        self.assertEqual(self.feed([None] * 20), [])
        self.assertEqual(self.feed([15 + i * 11 for i in range(20)], mask=True), [])

    def test_do_not_bridge_long_gap(self):
        xs = [16 + 6*i for i in range(16)]
        flights = self.feed(xs + 20*[None] + [v + 168 for v in xs])
        self.assertEqual(len(flights), 2)
        self.assertTrue(all(t < 16 or t >= 36 for seq in flights for t, _, _ in seq))

    def test_baseline_view(self):
        tracker = BallTracker(720, 404, 30)
        for t in range(32):
            frame = np.zeros((404, 720, 3), dtype=np.uint8)
            cv.circle(frame, (355, 80 + 3*t), 1, (43, 232, 243), -1)
            tracker.add(frame, [])
        self.assertEqual(len(tracker.finish()), 1)
