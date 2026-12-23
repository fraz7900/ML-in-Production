import concurrent.futures as cf
import pathlib
import urllib.request

ROOT = pathlib.Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra/data/s4-4d1-opus-r1/android")
FILES = [
    "services/core/java/com/android/server/audio/AudioService.java",
    "services/core/java/com/android/server/audio/AudioDeviceBroker.java",
    "services/core/java/com/android/server/audio/RecordingActivityMonitor.java",
    "media/java/android/media/AudioRecordingConfiguration.java",
    "media/java/android/media/AudioDeviceAttributes.java",
    "media/java/android/media/AudioSystem.java",
]


def get(job):
    version, name = job
    url = f"https://raw.githubusercontent.com/aosp-mirror/platform_frameworks_base/android{version}-release/{name}"
    target = ROOT / str(version) / name.split("/")[-1]
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        with urllib.request.urlopen(url, timeout=40) as answer:
            data = answer.read()
        target.write_bytes(data)
        return f"{version} {target.name} {len(data)}"
    except Exception as error:
        return f"{version} {target.name} {type(error).__name__} {error}"


with cf.ThreadPoolExecutor(2) as pool:
    for line in pool.map(get, [(v, f) for v in (12, 13, 14, 15, 16) for f in FILES]):
        print(line)
