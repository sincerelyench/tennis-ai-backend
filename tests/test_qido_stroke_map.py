"""Pure mapping checks for QIDO hexagon → 涨球乐 four axes (no Next runtime)."""
from __future__ import annotations

import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MAP = ROOT / "deploy" / "qido-stroke-ui" / "opt-patch" / "lib" / "qido-stroke-map.ts"
UPLOAD = ROOT / "deploy" / "qido-stroke-ui" / "opt-patch" / "components" / "coach-video-upload.tsx"
ANALYZE = ROOT / "deploy" / "qido-stroke-ui" / "opt-patch" / "app" / "api" / "swing" / "analyze" / "route.ts"


class QidoStrokeKitTest(unittest.TestCase):
    def test_map_file_has_four_axis_keys(self) -> None:
        text = MAP.read_text(encoding="utf-8")
        for key in ("balance", "contact", "chain", "effect"):
            self.assertIn(f'key: "{key}"', text)
        self.assertIn("重心控制", text)
        self.assertIn("击球时机", text)
        self.assertIn("球速/旋转", text)

    def test_upload_uses_swing_api_not_tai(self) -> None:
        text = UPLOAD.read_text(encoding="utf-8")
        self.assertIn("/tennis/api/swing/analyze", text)
        self.assertIn('data-analyzer="qido"', text)
        self.assertNotIn("pingTai", text)
        self.assertNotIn("taiUpload", text)
        self.assertNotIn("yqchen.blog/tai", text)
        self.assertIn("四维评分", text)

    def test_analyze_forwards_to_qido_brand(self) -> None:
        text = ANALYZE.read_text(encoding="utf-8")
        self.assertIn('outbound.append("brand", "zhangqiu")', text)
        self.assertIn('qidoFetch("/api/analyze"', text)
        self.assertTrue(re.search(r"QIDO_BASE|qidoFetch", text))


if __name__ == "__main__":
    unittest.main()
