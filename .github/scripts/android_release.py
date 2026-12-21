"""Keep the Android app in step with every update (owner rule, Dec 22 2026).

pr:    a change that reaches the Android app needs a version newer than the one on Google Play,
       and a native Apple change must say what it means for Android.
drift: keeps one open issue while main holds an Android version that Google Play does not serve yet.
"""
import json
import os
import re
import subprocess
import sys
import urllib.request
from pathlib import Path, PurePosixPath

DOCS = {".md", ".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp", ".pdf", ".txt"}
FLUTTER = not Path("google/android/app/build.gradle").exists()
ANDROID = ("android/", "lib/", "assets/", "pubspec.yaml") if FLUTTER else ("google/", "apple/www/")
APPLE = ("ios/",) if FLUTTER else ("apple/ios/", "apple/capacitor.config.json", "apple/app.config.json")
ISSUE = "تحديث أندرويد غير منشور"


def app():
    if FLUTTER:
        gradle = Path("android/app/build.gradle.kts").read_text()
        version = re.search(r"(?m)^version:\s*([\d.]+)\+(\d+)", Path("pubspec.yaml").read_text())
        return re.search(r'applicationId\s*=\s*"([^"]+)"', gradle).group(1), version.group(1)
    gradle = Path("google/android/app/build.gradle").read_text()
    return (re.search(r'applicationId\s+"([^"]+)"', gradle).group(1),
            re.search(r'versionName\s+"([\d.]+)"', gradle).group(1))


def store_version(package):
    """The version Google Play serves now, or None when the page cannot be read."""
    try:
        url = "https://play.google.com/store/apps/details?id=" + package + "&hl=en&gl=KW"
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as page:
            found = re.search(r'\[\[\["(\d+(?:\.\d+)+)"\]\]', page.read().decode("utf-8", "replace"))
            return found.group(1) if found else None
    except Exception as error:  # an unreadable store page must not block work
        print("Google Play page not readable:", error)
        return None


def newer(a, b):
    return tuple(map(int, a.split("."))) > tuple(map(int, b.split(".")))


def problems(changed, body, version, store):
    code = [p for p in changed if PurePosixPath(p).suffix.lower() not in DOCS]
    android = [p for p in code if p.startswith(ANDROID)]
    apple = [p for p in code if p.startswith(APPLE)]
    body = re.sub(r"<!--.*?-->", "", body or "", flags=re.S)
    line = re.search(r"(?im)^\W*(?:android|أندرويد)\W*[:：]\W*(.{15,})$", body)
    out = []
    if android and store and not newer(version, store) and not line:
        out.append("هذا التغيير يمسّ تطبيق أندرويد، ورقم الإصدار " + version + " منشور في Google Play. ارفع versionCode "
                   "وversionName، أو اكتب في وصف الطلب سطر «Android: لا يحتاج إصداراً لأن ...».")
    if apple and not android and not line:
        out.append("تغيّر تطبيق Apple ولم يتغيّر أندرويد. نفّذ المقابل في أندرويد، أو اكتب في وصف الطلب سطر "
                   "«Android: لا يلزم لأن ...».")
    return out


def gh(*args):
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True).stdout


def pr():
    if os.environ.get("PR_AUTHOR", "").endswith("[bot]"):
        print("Automated dependency pull request: not checked.")
        return 0
    changed = subprocess.check_output(
        ["git", "-c", "core.quotepath=off", "diff", "--name-only", os.environ["BASE_SHA"] + "..." + os.environ["HEAD_SHA"]],
        text=True).splitlines()
    package, version = app()
    store = store_version(package)
    print("Android version here:", version, "| on Google Play:", store or "unknown")
    found = problems(changed, os.environ.get("PR_BODY"), version, store)
    for text in found:
        print("::error::" + text)
    return 1 if found else 0


def drift():
    package, version = app()
    store = store_version(package)
    print("Android version on main:", version, "| on Google Play:", store or "unknown")
    if not store:
        return 0
    issues = [i for i in json.loads(gh("issue", "list", "--state", "open", "--limit", "200", "--json", "number,title"))
              if i["title"].startswith(ISSUE)]
    if newer(version, store):
        title = ISSUE + ": " + version + " (المنشور " + store + ")"
        if not issues:
            gh("issue", "create", "--title", title, "--body",
               "في main إصدار أندرويد " + version + "، وGoogle Play يقدّم " + store + ". ابنِ الحزمة وأرسلها إلى Google Play. "
               "يُغلق هذا البلاغ وحده بعد النشر.")
        elif issues[0]["title"] != title:
            gh("issue", "edit", str(issues[0]["number"]), "--title", title)
    else:
        for issue in issues:
            gh("issue", "close", str(issue["number"]), "--comment", "Google Play يقدّم الآن " + store + ".")
    return 0


if __name__ == "__main__":
    sys.exit(pr() if sys.argv[1:] == ["pr"] else drift())
