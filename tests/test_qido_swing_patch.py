"""The swing entry patch is idempotent and keeps the full-match route."""
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATCHER = ROOT / "deploy" / "qido-swing-analysis" / "scripts" / "patch-entry.py"
FALLBACK = ROOT / "deploy" / "qido-swing-analysis" / "opt-patch" / "app" / "(main)" / "analysis" / "layout.tsx"


def write_fixture(tmp: Path) -> None:
    coach = tmp / "components" / "coach-view.tsx"
    coach.parent.mkdir(parents=True)
    coach.write_text(
        textwrap.dedent(
            """\
            export function View() {
              return (
                <section>
                  <div
                    className="flex gap-2"
                    data-coach-video-subtabs="true"
                  />
                  <Link href="/analysis/match" data-coach-fullmatch-entry="true" />
                </section>
              );
            }
            """
        ),
        encoding="utf-8",
    )
    layout = tmp / "app" / "(main)" / "analysis" / "layout.tsx"
    layout.parent.mkdir(parents=True)
    layout.write_text(
        textwrap.dedent(
            """\
            const allowMatch =
              pathname === "/analysis/match" || pathname.startsWith("/analysis/match/");
            useEffect(() => {
              if (SHOW_ANALYSIS_TAB) return;
              if (allowMatch) return;
              router.replace(PLAYER_DEFAULT_TAB);
            }, [SHOW_ANALYSIS_TAB, allowMatch, router]);
            if (SHOW_ANALYSIS_TAB || allowMatch) {
              return children;
            }
            """
        ),
        encoding="utf-8",
    )


class PatchEntryTest(unittest.TestCase):
    def test_patch_is_idempotent(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            tmp_path = Path(raw)
            write_fixture(tmp_path)
            for _ in range(2):
                subprocess.check_call(["python3", str(PATCHER), str(tmp_path), str(FALLBACK)])
            coach = (tmp_path / "components" / "coach-view.tsx").read_text(encoding="utf-8")
            layout = (tmp_path / "app" / "(main)" / "analysis" / "layout.tsx").read_text(encoding="utf-8")
            self.assertEqual(coach.count('data-coach-swing-entry="true"'), 1)
            self.assertIn('href="/analysis/match"', coach)
            self.assertIn('pathname.startsWith("/analysis/swing/")', layout)
            self.assertIn("allowMatch || allowSwing", layout)
            self.assertEqual(layout.count("const allowSwing"), 1)


if __name__ == "__main__":
    unittest.main()
