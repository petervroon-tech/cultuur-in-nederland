#!/usr/bin/env python3
import os, sys, json, argparse, subprocess
from datetime import datetime, timezone

APP_NAME = "Cultuur in Nederland"
DEFAULT_VERSION = "1.0.0"

def get_git_hash() -> str:
    try:
        res = subprocess.run(["git", "rev-parse", "--short", "HEAD"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, check=True)
        return res.stdout.strip()
    except Exception:
        return "online"

def update_version(ci_mode=False, sha="", build_num=""):
    version_path = os.path.join(os.path.dirname(__file__), "version.json")
    data = {}
    if os.path.exists(version_path):
        try:
            with open(version_path, "r", encoding="utf-8") as f:
                data = json.load(f)
        except Exception:
            pass

    data["app_name"] = APP_NAME
    data["version"] = data.get("version", DEFAULT_VERSION)
    cur = int(data.get("build", 1))
    if build_num:
        try:
            data["build"] = int(build_num)
        except ValueError:
            data["build"] = cur + 1
    elif ci_mode:
        data["build"] = cur + 1
    else:
        data["build"] = cur

    data["git_hash"] = (sha[:7] if sha else get_git_hash())
    data["timestamp"] = datetime.now(timezone.utc).isoformat()

    with open(version_path, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    return data

def verify_assets():
    required = ["index.html", "app.js", "style.css", "version.json"]
    base = os.path.dirname(__file__)
    for req in required:
        p = os.path.join(base, req)
        if not os.path.exists(p):
            print(f"⚠️ Bestand ontbreekt nog: {req}")
        else:
            print(f"  ✓ {req:<14} ({os.path.getsize(p)/1024:.1f} KB)")

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--ci", action="store_true")
    parser.add_argument("--sha", default="")
    parser.add_argument("--build", dest="build_num", default="")
    args = parser.parse_args()

    v = update_version(ci_mode=args.ci, sha=args.sha, build_num=args.build_num)
    print(f"✅ version.json bijgewerkt: v{v['version']} Build {v['build']} ({v['git_hash']})")
    verify_assets()
