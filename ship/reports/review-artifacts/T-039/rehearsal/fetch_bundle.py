"""Asks Metro for the app as the installed development client would: HEAD and GET of the manifest, then the bundle.

Usage: python3 -I fetch_bundle.py <name>     (answers are written into metro/, nothing from there is run)
Headers from expo-dev-launcher's DevLauncherManifestParser.kt; the bundle is asked with `Accept: multipart/mixed`,
as React Native's Android BundleDownloader asks it.
"""
import json
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urljoin

HERE = Path(__file__).resolve().parent
OUT = HERE / "metro"
LINK = "http://127.0.0.1:8081"
HEADERS = {
    "expo-platform": "android",
    "accept": "application/expo+json,application/json",
    "Expo-AppMetrics-Skip": "1",
    "forwarded": 'host="127.0.0.1:8081";proto=http',
    "x-forwarded-host": "127.0.0.1:8081",
    "x-forwarded-proto": "http",
}
OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def ask(url: str, headers: dict[str, str], method: str = "GET"):
    """(status, headers, body, seconds to the first byte, seconds in all)."""
    began = time.monotonic()
    request = urllib.request.Request(url, headers=headers, method=method)
    try:
        with OPENER.open(request, timeout=600) as answer:
            head = answer.read(1)
            first = time.monotonic() - began
            body = head + answer.read()
            return answer.status, answer.headers, body, first, time.monotonic() - began
    except urllib.error.HTTPError as error:
        body = error.read()
        return error.code, error.headers, body, 0.0, time.monotonic() - began


def last_part(content_type: str, body: bytes) -> tuple[dict[str, str], bytes, int, bool]:
    """The headers and body of the final multipart part, the number of parts, and whether it was closed."""
    boundary = re.search(r'boundary="?([^";]+)', content_type).group(1).encode()
    closed = body.rstrip().endswith(b"--" + boundary + b"--")
    parts = [part for part in body.split(b"--" + boundary)[1:] if part.strip() not in (b"", b"--")]
    head, _, payload = parts[-1].partition(b"\r\n\r\n")
    headers = dict(line.split(": ", 1) for line in head.decode("latin-1").strip().split("\r\n") if ": " in line)
    return {key.lower(): value for key, value in headers.items()}, payload.removesuffix(b"\r\n"), len(parts), closed


def fetch_bundle(url: str, name: str) -> str:
    status, headers, body, first, took = ask(url, {"Accept": "multipart/mixed"})
    kind = headers.get("Content-Type", "")
    print(f"bundle: HTTP {status}, {kind.split(';')[0]}, first byte {first:.1f} s, complete {took:.1f} s, {len(body)} bytes")
    if kind.startswith("multipart/"):
        part, body, count, closed = last_part(kind, body)
        print(f"  {count} parts, closing boundary: {closed}; final part: status {part.get('x-http-status', '(not given)')},"
              f" {part.get('content-type')}, declared {part.get('content-length')} bytes, got {len(body)}")
    (OUT / f"{name}.js").write_bytes(body)
    return body.decode("utf-8", "replace")


def main(name: str) -> None:
    OUT.mkdir(exist_ok=True)
    status, headers, _, _, took = ask(LINK, HEADERS, "HEAD")
    print(f"HEAD {LINK}: HTTP {status}, {headers.get('Content-Type')}, {took:.2f} s")
    status, headers, body, _, took = ask(LINK, HEADERS)
    print(f"GET manifest: HTTP {status}, {headers.get('Content-Type')}, {took:.2f} s, {len(body)} bytes")
    (OUT / f"{name}-manifest.json").write_bytes(body)
    manifest = json.loads(body)
    url = manifest["launchAsset"]["url"]
    print(f"launchAsset.url: {url}")
    # As the launcher's resolveUrl does it: against the link with a root path.
    url = urljoin(LINK + "/", url)
    print(f"resolved: {url.split('?')[0]}")
    print(f"assets listed: {len(manifest.get('assets', []))}; runtimeVersion: {manifest.get('runtimeVersion')}")
    text = fetch_bundle(url, name)
    modules = len(re.findall(r"^__d\(", text, re.M))
    print(f"  modules: {modules}; ends with a require call: {bool(re.search(r'__r[(][0-9]+[)];', text[-2000:]))}")
    for sentence in ["Phone test", "I hear the other side", "I am 18 or older and accept the terms",
                     "Still hearing the other side? Tap once more.", "Checking that both phones may call"]:
        print(f"  contains {sentence!r}: {sentence in text}")
    for path in ["dev/CallHarness.tsx", "dev/HarnessCall.tsx", "dev/pairing.ts", "dev/harnessReport.ts"]:
        print(f"  holds module {path}: {path in text}")
    for value in re.findall(r'"?(EXPO_PUBLIC_[A-Z_]+)"?\s*:\s*("[^"\n]*"|\{[^}\n]*\})', text):
        print(f"  env {value[0]} = {value[1][:120]}")
    lazy = sorted(set(re.findall(r'"(/[^"\n]+\.bundle\?[^"\n]+)"', text)))
    print(f"parts loaded later (lazy): {len(lazy)}")
    for path in lazy:
        print(f"  {path.split('?')[0]}")


if __name__ == "__main__":
    main(sys.argv[1])
