"""Asks Metro for every asset the fetched bundle registers. Usage: python3 -I fetch_assets.py <bundle name>"""
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def field(block: str, name: str) -> str:
    found = re.search(rf'"?{name}"?\s*:\s*"([^"]*)"', block)
    return found.group(1) if found else ""


def main(bundle: str) -> None:
    text = (HERE / "metro" / f"{bundle}.js").read_text(encoding="utf-8", errors="replace")
    for match in re.finditer(r"registerAsset\)?\(\{(.{0,900}?)\}\)", text, re.S):
        block = match.group(1)
        name, kind, where = field(block, "name"), field(block, "type"), field(block, "httpServerLocation")
        url = f"http://127.0.0.1:8081{where}/{name}.{kind}" if where.startswith("/assets") else ""
        if not url:
            print(f"{name}.{kind}: location not understood")
            continue
        url += "&platform=android" if "?" in url else ""
        try:
            with OPENER.open(url if "?" in url else f"{url}?platform=android", timeout=60) as answer:
                print(f"{name}.{kind}: {answer.status}, {len(answer.read())} bytes")
        except urllib.error.HTTPError as error:
            print(f"{name}.{kind}: {error.code}")


if __name__ == "__main__":
    main(sys.argv[1])
