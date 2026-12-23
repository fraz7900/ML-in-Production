"""Calls the stand-in as the phone command does, in a state folder of its own. Starts nothing."""
import os
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ADB = str(HERE / "bin" / "adb")
ENV = {**os.environ, "REHEARSAL_STATE": str(HERE / "selftest")}
URL = "'exp+yaarian://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1'"
APP = "com.anonymous.yaarian"
APK = str(HERE.parents[1] / "projects" / "yaarian" / "data" / "yaarian-debug.apk")


def adb(*args: str) -> None:
    run = subprocess.run([ADB, *args], env=ENV, capture_output=True, text=True, timeout=30, check=False)
    shown = " ".join(args).replace(APK, "<apk>")
    print(f"[{run.returncode}] {shown}\n    {(run.stdout + run.stderr).strip()[:200]!r}")


def main() -> None:
    one = ("-s", "REHEARSALA01")
    adb("devices")
    adb(*one, "shell", "getprop", "ro.build.version.sdk")
    adb(*one, "shell", "date", "+%s")
    adb(*one, "shell", "curl", "-fsS", "http://127.0.0.1:3000/health")  # no mapping yet: 7
    adb(*one, "reverse", "--no-rebind", "tcp:3000", "tcp:1")
    adb(*one, "reverse", "--no-rebind", "tcp:3000", "tcp:1")  # refused
    adb(*one, "reverse", "--list")
    adb(*one, "shell", "curl", "-fsS", "http://127.0.0.1:3000/health")  # mapped to a dead port: 7
    adb(*one, "reverse", "--remove", "tcp:3000")
    adb(*one, "shell", "pm", "list", "packages", "--user", "current", APP)
    adb(*one, "install", APK)
    adb(*one, "shell", "am", "force-stop", APP)
    adb(*one, "shell", "am", "start", "-a", "android.intent.action.VIEW", "-d", URL, APP)


if __name__ == "__main__":
    main()
