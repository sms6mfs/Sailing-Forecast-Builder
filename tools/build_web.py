"""Embed the sounding engine in app.js for deployment without an extra script.

Run after editing web/sounding.js. --check verifies the embedded copy is current.
The rest of app.js remains directly editable.
"""
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[1]
START = "// BEGIN GENERATED SOUNDING ENGINE\n"
END = "// END GENERATED SOUNDING ENGINE\n"


def main():
    source = "\n\n".join((ROOT / name).read_text(encoding="utf-8").rstrip() for name in ("web/sounding.js", "web/synoptic.js", "web/geography.js", "web/forecast_story.js", "web/reasoning.js"))
    app_path = ROOT / "web/app.js"
    app = app_path.read_text(encoding="utf-8")
    if app.startswith(START):
        app_body = app.split(END, 1)[1].lstrip("\n")
    else:
        app_body = app
    # An IIFE avoids collisions with an old cached index that also loads the
    # standalone module. Always publish the engine bundled with this app version.
    result = START + "(function () {\n" + source + "\n})();\n" + END + "\n" + app_body
    if "--check" in sys.argv:
        if result != app:
            raise SystemExit("Embedded sounding engine is stale; run python tools/build_web.py")
        print("Embedded sounding engine is current")
    else:
        app_path.write_text(result, encoding="utf-8", newline="\n")
        print("Embedded sounding engine in web/app.js")


if __name__ == "__main__":
    main()
