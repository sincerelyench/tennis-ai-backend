"""Build a read-only viewer from the original 2.0 report template on the existing host."""

from pathlib import Path

SOURCE = Path("/root/workspace/tennis-ai/web/static/index.html")
DEST = Path("/data/qido-tennis/archive/index.html")


def build(html: str) -> str:
    """Keep the original report renderer and history, without the uploader or polling."""

    def between(start, end):
        first = html.index(start)
        return html[first : html.index(end, first)]

    page = (
        between("<!DOCTYPE", "        <h1>上传视频")
        + """
        <h1>历史测评报告</h1>
        <p class="sub">这里保留了 2.0 版生成的测评。新测评和 3D 小地图已统一到新版首页。</p>
      </div>
      <a class="btn" href="/">返回新版首页</a>
    </header>
    <section id="upload" class="no-print">
      <section class="hist" id="history">
        <div class="hist-grid" id="history-list"><p class="hist-empty">正在读取历史报告…</p></div>
      </section>
    </section>
    <section id="analyzing" hidden></section>
    <section id="report" class="hidden"></section>
  </div>
  <script>
    function goHome(){ location.assign("/?job=history"); }
    """
    )
    page += between("const AXES =", "    const drop =")
    page += between("    function fmtWhen(", "    drop.ondragleave")
    page += between("    function esc(s)", "    (async function boot()")
    page += """
    const id = new URLSearchParams(location.search).get("job");
    if (/^[a-f0-9]{12}$/.test(id)) {
      openHistory(id).then(found => { if (!found) loadHistory(); }).catch(loadHistory);
    } else loadHistory();
  </script>
</body>
</html>
"""
    page = page.replace('$("again").hidden = false;', "").replace(
        '<img class="thumb"', '<img loading="lazy" class="thumb"'
    )
    page = "\n".join(line.rstrip() for line in page.splitlines() if "rerunSample" not in line)
    if "api/analyze" in page or "startUpload(" in page or "function showReport(" not in page:
        raise ValueError("Unexpected legacy template")
    return page


if __name__ == "__main__":
    viewer = build(SOURCE.read_text(encoding="utf-8"))
    DEST.parent.mkdir(parents=True, exist_ok=True)
    tmp = DEST.with_suffix(".tmp")
    tmp.write_text(viewer, encoding="utf-8")
    tmp.replace(DEST)
