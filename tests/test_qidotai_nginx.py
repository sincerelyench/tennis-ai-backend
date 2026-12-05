"""The ipitch.conf include is inserted once per server location / and stays idempotent."""
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATCHER = ROOT / "deploy" / "qidotai" / "patch-ipitch.py"


SAMPLE = textwrap.dedent(
    """\
    server {
        listen 443 ssl;
        server_name yqchen.blog;
        location ^~ /tennis/ {
            proxy_pass http://127.0.0.1:43127;
        }
        location / {
            proxy_pass http://127.0.0.1:8080;
        }
    }
    server {
        listen 80;
        server_name yqchen.blog;
        location / {
            return 301 https://$host$request_uri;
        }
    }
    """
)


class QidotaiNginxTest(unittest.TestCase):
    def test_inserts_before_every_root_location(self) -> None:
        with tempfile.TemporaryDirectory() as raw:
            path = Path(raw) / "ipitch.conf"
            path.write_text(SAMPLE, encoding="utf-8")
            subprocess.check_call(["python3", str(PATCHER), str(path)])
            subprocess.check_call(["python3", str(PATCHER), str(path)])
            text = path.read_text(encoding="utf-8")
            self.assertEqual(text.count("snippets/qidotai.locations"), 2)
            self.assertIn("location ^~ /tennis/", text)
            self.assertGreater(text.find("qidotai.locations"), 0)
            self.assertLess(
                text.find("qidotai.locations"),
                text.find("proxy_pass http://127.0.0.1:8080"),
            )


if __name__ == "__main__":
    unittest.main()
