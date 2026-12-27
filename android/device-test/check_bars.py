#!/usr/bin/env python3
"""Phone check of the Android prototype's navigation-bar colors (USB debugging, one phone connected).

  python3 check_bars.py run --phase A [--out DIR] [--package com.myavspace.app] [--browser com.android.chrome]
  python3 check_bars.py selftest        # offline: synthetic screenshots and a fake adb, no phone needed

The app records the scheme it *asked* Chrome to use (AppearanceState "launched"); that is only an assumption about
the screen. This script checks the screen itself. For each case it sets the phone's light or dark mode and
confirms the phone reports it, then opens the app's appearance link (myavspace-app://appearance, the link the page
opens after a Settings save). It requires the browser (Chrome) to be the app in front, takes a screenshot, and
measures the navigation-bar strip away from the centre. A case passes only when the phone mode was confirmed, the
browser is in front and the bar color matches.
  fresh-*    app force-stopped first, so the link always starts the browser view (launch colors)
  reopen-*   Light, Dark, Light, System, Dark without stopping (new colors applied to the open browser view)

PHASE A = CUSTOM TAB COLOR TEST. Without assetlinks.json, Chrome opens a Custom Tab (with a URL bar), not a Trusted
Web Activity. It takes the same color-scheme parameters, so phase A shows whether Chrome paints the requested bar
colors at launch and on reopen. It does NOT test switching in MyAVSpace Settings, the page-to-app channel, the
"Apply to navigation bar" fallback or full TWA behavior; those are phase B (own key plus assetlinks) and the manual
checklist in android/README.md.

Logs are read from the test's start time (logcat -t), never cleared. The phone's original light or dark setting is
restored afterwards, also when the test fails or is interrupted, and the restore is checked. If it can't be
restored, a banner with the command to fix it is printed (also on a crash) and the exit status is 3.
Exit status: 0 every case passed and no background activity launch was blocked; 1 a case failed or a launch was
blocked; 3 the phone's appearance setting was not restored (takes precedence). Standard library only.
"""
import argparse, json, os, shlex, struct, subprocess, sys, tempfile, time, zlib

LIGHT, DARK = (0xF4, 0xF4, 0xF6), (0x0A, 0x09, 0x0F)
TOLERANCE = 10          # per channel; screenshots are exact, this only allows for display color processing
SETTLE_S = 5.0

# ---------- PNG (8-bit RGB/RGBA, non-interlaced: what `screencap -p` writes) ----------
def read_png(data):
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("not a PNG")
    pos, idat, w = 8, b"", None
    while pos < len(data):
        n, kind = struct.unpack(">I4s", data[pos:pos + 8])
        body = data[pos + 8:pos + 8 + n]
        if kind == b"IHDR":
            w, h, depth, color, _, _, interlace = struct.unpack(">IIBBBBB", body)
            if depth != 8 or color not in (2, 6) or interlace:
                raise ValueError("unsupported PNG format")
            bpp = 4 if color == 6 else 3
        elif kind == b"IDAT":
            idat += body
        pos += 12 + n
    raw, stride = zlib.decompress(idat), w * bpp
    rows, prev = [], bytearray(stride)
    for y in range(h):
        f, line = raw[y * (stride + 1)], bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        for i in range(stride):
            a = line[i - bpp] if i >= bpp else 0
            b, c = prev[i], prev[i - bpp] if i >= bpp else 0
            if f == 1: line[i] = (line[i] + a) & 255
            elif f == 2: line[i] = (line[i] + b) & 255
            elif f == 3: line[i] = (line[i] + (a + b) // 2) & 255
            elif f == 4:
                p = a + b - c; pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(bytes(line)); prev = line
    return w, h, lambda x, y: tuple(rows[y][x * bpp:x * bpp + 3])

def write_png(w, h, pixel):
    raw = b"".join(b"\x00" + bytes(v for x in range(w) for v in pixel(x, y)) for y in range(h))
    chunk = lambda k, b: struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b) & 0xFFFFFFFF)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")

def nav_bar_color(png):
    """Median color of the bottom 3 rows at 6 points left and right of centre (skipping handle/buttons)."""
    w, h, px = read_png(png)
    xs = [int(w * f) for f in (0.04, 0.08, 0.12, 0.88, 0.92, 0.96)]
    samples = sorted((px(x, y) for x in xs for y in (h - 4, h - 3, h - 2)), key=sum)
    return samples[len(samples) // 2]

def close(a, b):
    return all(abs(x - y) <= TOLERANCE for x, y in zip(a, b))

hexc = lambda c: "#%02x%02x%02x" % c

# ---------- adb ----------
def adb(*args, binary=False):
    out = subprocess.run(["adb", *args], capture_output=True, timeout=60)
    if out.returncode != 0:
        raise RuntimeError("adb %s failed: %s" % (" ".join(args), out.stderr.decode(errors="replace").strip()))
    return out.stdout if binary else out.stdout.decode(errors="replace")

def shell(*argv):
    """Runs one command on the phone. `adb shell` hands its arguments to the phone's own shell as one command line,
    so every argument is quoted for that shell (a URL's "&" would otherwise end the command there)."""
    return adb("shell", " ".join(shlex.quote(a) for a in argv))

def appearance_url(mode):
    return "myavspace-app://appearance?mode=%s&path=%%2F" % mode

def night_mode():
    """The phone's light/dark setting as `cmd uimode night` reports it: yes, no, auto, custom, ..."""
    out = shell("cmd", "uimode", "night").strip()
    return out.split(":", 1)[1].strip().lower() if ":" in out else out.lower()

def set_night(value):
    shell("cmd", "uimode", "night", value)

def front_component():
    """Package/activity of the activity in front (topResumedActivity, or mResumedActivity on older Android)."""
    for line in shell("dumpsys", "activity", "activities").splitlines():
        if "topResumedActivity" in line or "mResumedActivity" in line:
            for word in line.split():
                if "/" in word and "{" not in word:
                    return word.rstrip("}")
    return ""

def device_epoch():
    return int(shell("date", "+%s").strip())

def logs_since(start):
    """Log lines from `start` (device epoch seconds) on, without clearing anything."""
    try:
        text = adb("logcat", "-d", "-v", "epoch", "-t", "%d.000" % start)
    except RuntimeError:  # older logcat: dump all and filter below
        text = adb("logcat", "-d", "-v", "epoch")
    keep = []
    for line in text.splitlines():
        head = line.strip().split(" ", 1)[0]
        try:
            if float(head) >= start:
                keep.append(line)
        except ValueError:
            pass
    return keep

def run(args):
    os.makedirs(args.out, exist_ok=True)
    pkg, browser = args.package, args.browser
    devices = [l for l in adb("devices").splitlines()[1:] if l.strip().endswith("device")]
    if len(devices) != 1:
        sys.exit("Connect exactly one phone with USB debugging (found %d)." % len(devices))
    label = "Custom Tab color test (phase A)" if args.phase == "A" else "Trusted Web Activity color test (phase B)"
    browser_info = shell("dumpsys", "package", browser)
    report = {"test": label, "phase": args.phase, "device": shell("getprop", "ro.product.model").strip(),
              "android": shell("getprop", "ro.build.version.release").strip(),
              "browser": browser, "browser_version": next((l.split("=", 1)[1].strip() for l in browser_info.splitlines() if "versionName=" in l), "not installed"),
              "not_covered": "MyAVSpace Settings switching, the page-to-app channel and the Apply fallback (phase B manual checklist)"
                             if args.phase == "A" else "Settings switching and the Apply fallback (manual checklist in android/README.md)",
              "cases": []}
    original = night_mode()
    report["original_night_mode"] = original
    start = device_epoch()
    cases = [("fresh-%s-phone-%s" % (mode, phone), phone, mode, True) for phone in ("light", "dark") for mode in ("light", "dark", "system")]
    cases += [("reopen-%d-%s-phone-light" % (i + 1, mode), "light", mode, i == 0) for i, mode in enumerate(("light", "dark", "light", "system", "dark"))]
    try:
        for name, phone, mode, fresh in cases:
            want_night = "yes" if phone == "dark" else "no"
            set_night(want_night)
            got_night = night_mode()
            if fresh:
                shell("am", "force-stop", pkg)
            shell("am", "start", "-W", "-a", "android.intent.action.VIEW", "-p", pkg, "-d", appearance_url(mode))
            time.sleep(args.settle)
            front = front_component()
            png = adb("exec-out", "screencap", "-p", binary=True)
            with open(os.path.join(args.out, name + ".png"), "wb") as f:
                f.write(png)
            want = DARK if mode == "dark" or (mode == "system" and phone == "dark") else LIGHT
            got = nav_bar_color(png)
            checks = {"phone_mode": got_night == want_night, "browser_in_front": front.split("/", 1)[0] == browser, "bar_color": close(got, want)}
            case = {"case": name, "phone": phone, "mode": mode, "phone_mode_reported": got_night, "front": front or "unknown",
                    "expected": hexc(want), "measured": hexc(got), "checks": checks, "result": "PASS" if all(checks.values()) else "FAIL"}
            report["cases"].append(case)
            why = ", ".join(k for k, v in checks.items() if not v)
            print("%-4s %-28s expected %s measured %s%s" % (case["result"], name, case["expected"], case["measured"], "  (failed: %s)" % why if why else ""))
    finally:
        report["restore"] = restore_phone_mode(original)
        report["restored_night_mode"] = report["restore"]["now"]
        try:
            lines = logs_since(start)
            report["background_launch_blocked"] = [l for l in lines if "Background activity launch blocked" in l or "Abort background activity start" in l]
            report["nav_bar_appearance_dump"] = [l.strip() for l in shell("dumpsys", "window").splitlines() if "LIGHT_NAVIGATION_BARS" in l][:20]
        except Exception as e:
            report["background_launch_blocked"] = ["(could not read logs: %s)" % e]
        with open(os.path.join(args.out, "report.json"), "w") as f:
            json.dump(report, f, indent=2)
        if not report["restore"]["ok"]:
            print_restore_problem(report["restore"])   # printed even when the run itself failed
    bad = [c for c in report["cases"] if c["result"] != "PASS"]
    print("\n%s: %s %s on %s (Android %s). %d of %d cases passed; %d background-launch blocks; phone mode restored to %s."
          % (label, browser, report["browser_version"], report["device"], report["android"], len(report["cases"]) - len(bad),
             len(report["cases"]), len(report["background_launch_blocked"]), report["restored_night_mode"]))
    print("Not covered here: %s." % report["not_covered"])
    print("Also look at the screenshots: button/handle contrast, brand header and menu, safe areas.")
    if not report["restore"]["ok"]:
        return 3
    return 0 if not bad and not report["background_launch_blocked"] else 1

SETTABLE = ("yes", "no", "auto")

def restore_phone_mode(original):
    """Puts the phone's light/dark setting back and checks that it took. Never raises."""
    target = original if original in SETTABLE else "auto"
    r = {"original": original, "target": target, "now": None, "ok": False, "problem": None}
    try:
        set_night(target)
        r["now"] = night_mode()
    except Exception as e:
        r["problem"] = "could not set or read the phone's appearance: %s" % e
        return r
    if original not in SETTABLE:
        r["problem"] = "the original setting %r can't be set from adb; it was set to 'auto' instead" % original
    elif r["now"] != target:
        r["problem"] = "the phone reports %r after restoring, not %r" % (r["now"], target)
    else:
        r["ok"] = True
    return r

def print_restore_problem(r):
    lines = ["", "!" * 72, "!! PHONE APPEARANCE NOT RESTORED: %s" % r["problem"],
             "!! It was %r before the test. Put it back yourself:" % r["original"],
             "!!   adb shell cmd uimode night %s" % (r["original"] if r["original"] in SETTABLE else "auto"),
             "!! or in the phone's Settings > Display > Dark theme (and its schedule, if you used one).",
             "!" * 72, ""]
    text = "\n".join(lines)
    print(text)
    print(text, file=sys.stderr)

# ---------- offline self-test ----------
def selftest():
    purple = (0x7A, 0x12, 0xC9)
    def shot(bar, w=120, h=200):
        # page content (purple bottom menu) above an 18 px navigation bar with a centre gesture handle
        return write_png(w, h, lambda x, y: (bar if y >= h - 18 else purple) if not (h - 10 <= y <= h - 8 and 40 <= x <= 80) else (0, 0, 0))
    assert nav_bar_color(shot(LIGHT)) == LIGHT, "light bar"
    assert nav_bar_color(shot(DARK)) == DARK, "dark bar"
    assert not close(nav_bar_color(shot(purple)), LIGHT), "a purple bar is not light"
    assert not close(LIGHT, DARK)
    # RGBA screenshots with every PNG filter type round-trip too.
    for f in range(5):
        w, h = 7, 5
        rows = [bytes((x * 30 + y * 7 + c * 50) % 256 for x in range(w) for c in range(4)) for y in range(h)]
        raw = b"".join(bytes([f]) + encode(rows[y], rows[y - 1] if y else bytes(len(rows[y])), f, 4) for y in range(h))
        chunk = lambda k, b: struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b) & 0xFFFFFFFF)
        png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")
        _, _, px = read_png(png)
        for y in range(h):
            for x in range(w):
                assert px(x, y) == tuple(rows[y][x * 4:x * 4 + 3]), "filter %d" % f
    # The fake adb joins shell arguments into one command line and splits it like the phone's shell, so quoting
    # mistakes show up exactly as on a real phone.
    d = tempfile.mkdtemp()
    fake = os.path.join(d, "adb")
    with open(fake, "w") as f:
        f.write("#!/usr/bin/env python3\n" + FAKE_ADB % {"here": os.path.abspath(__file__)})
    os.chmod(fake, 0o755)

    def scenario(**phone):
        state = os.path.join(d, "state-%d.json" % len(os.listdir(d)))
        base = {"night": "auto", "mode": None, "honest": True, "front": "com.android.chrome/org.chromium.chrome.browser.customtabs.CustomTabActivity",
                "stuck_night": False, "crash_at": None, "blocked_after_start": False, "now": 1000, "shots": 0, "log": [], "urls": [], "cleared": False}
        base.update(phone)
        json.dump(base, open(state, "w"))
        out = os.path.join(d, "out-%d" % len(os.listdir(d)))
        env = dict(os.environ, PATH=d + os.pathsep + os.environ["PATH"], FAKE_ADB_STATE=state)
        r = subprocess.run([sys.executable, os.path.abspath(__file__), "run", "--phase", "A", "--settle", "0", "--out", out], env=env, capture_output=True, text=True)
        rep = json.load(open(os.path.join(out, "report.json"))) if os.path.exists(os.path.join(out, "report.json")) else None
        return r, rep, json.load(open(state))

    # Quoting: the old call style (URL as a separate argument) loses "&path=..." on the phone; shell() keeps it.
    state = os.path.join(d, "state-q.json")
    json.dump({"night": "no", "log": [], "urls": []}, open(state, "w"))
    env = dict(os.environ, FAKE_ADB_STATE=state)
    subprocess.run([fake, "shell", "am", "start", "-d", appearance_url("dark")], env=env, check=True)
    subprocess.run([fake, "shell", " ".join(shlex.quote(a) for a in ["am", "start", "-d", appearance_url("dark")])], env=env, check=True)
    urls = json.load(open(state))["urls"]
    assert urls == ["myavspace-app://appearance?mode=dark", appearance_url("dark")], urls

    r, rep, st = scenario()
    assert r.returncode == 0, r.stdout + r.stderr
    assert len(rep["cases"]) == 11 and all(c["result"] == "PASS" for c in rep["cases"])
    assert rep["test"].startswith("Custom Tab color test") and "Settings switching" in rep["not_covered"]
    assert not st["cleared"], "logs are never cleared"
    assert all(u.endswith("&path=%2F") for u in st["urls"]) and len(st["urls"]) == 11, "every link reached the phone whole"
    assert rep["background_launch_blocked"] == [], "a blocked line from before the test start is ignored"
    assert st["night"] == "auto" and rep["restored_night_mode"] == "auto", "original phone setting restored"

    r, rep, st = scenario(honest=False)            # Chrome keeps a light bar
    assert r.returncode == 1 and any(not c["checks"]["bar_color"] and c["mode"] == "dark" for c in rep["cases"])
    r, rep, st = scenario(front="com.myavspace.app/.LauncherActivity")   # a light screen that isn't the browser view
    assert r.returncode == 1 and all(not c["checks"]["browser_in_front"] for c in rep["cases"]), "the browser must be in front"
    r, rep, st = scenario(stuck_night=True)        # the phone ignores the light/dark switch
    assert r.returncode == 1 and any(not c["checks"]["phone_mode"] for c in rep["cases"]), "phone mode is verified"
    r, rep, st = scenario(blocked_after_start=True)
    assert r.returncode == 1 and len(rep["background_launch_blocked"]) == 1, "a block during the test fails it"
    r, rep, st = scenario(crash_at=3, night="yes")  # adb fails mid-run, while the test has the phone in light mode
    assert r.returncode != 0 and st["night"] == "yes", "phone setting restored after a failure"
    assert rep is not None and rep["restore"]["ok"] and rep["restored_night_mode"] == "yes" and len(rep["cases"]) == 2
    assert "PHONE APPEARANCE NOT RESTORED" not in r.stdout
    r, rep, st = scenario(restore_ignored=True)       # the phone stops accepting the switch at the end
    assert r.returncode == 3, (r.returncode, r.stdout[-400:])
    assert "PHONE APPEARANCE NOT RESTORED" in r.stdout and "PHONE APPEARANCE NOT RESTORED" in r.stderr
    assert "adb shell cmd uimode night auto" in r.stdout and rep["restore"]["ok"] is False
    assert all(c["result"] == "PASS" for c in rep["cases"]), "a passing run still exits 3 when the phone isn't restored"
    r, rep, st = scenario(night="custom")             # a schedule adb can't reproduce
    assert r.returncode == 3 and "can't be set from adb" in r.stdout and st["night"] == "auto"
    r, rep, st = scenario(crash_at=3, night="yes", restore_ignored=True)   # crash and failed restore together
    assert r.returncode != 0 and st["night"] == "no", "the phone really was left in light mode"
    assert "PHONE APPEARANCE NOT RESTORED" in r.stdout and "adb shell cmd uimode night yes" in r.stdout
    assert "device offline" in r.stderr, "the original error is still shown"
    assert rep["restore"]["ok"] is False
    print("SELFTEST OK: restore problems are reported (banner, exit 3, also after a crash); PNG decoding (all filters) and bar sampling; remote-shell quoting; device run against a fake adb:"
          " pass, wrong bar color, browser not in front, phone mode not applied, background-launch block, failure mid-run"
          " (phone setting restored, logs never cleared)")
    return 0

def encode(row, prev, f, bpp):
    out = bytearray(len(row))
    for i in range(len(row)):
        a = row[i - bpp] if i >= bpp else 0
        b, c = prev[i], prev[i - bpp] if i >= bpp else 0
        if f == 0: p = 0
        elif f == 1: p = a
        elif f == 2: p = b
        elif f == 3: p = (a + b) // 2
        else:
            q = a + b - c; pa, pb, pc = abs(q - a), abs(q - b), abs(q - c)
            p = a if pa <= pb and pa <= pc else b if pb <= pc else c
        out[i] = (row[i] - p) & 255
    return bytes(out)

FAKE_ADB = r'''
import json, os, shlex, sys, importlib.util
spec = importlib.util.spec_from_file_location("cb", %(here)r); cb = importlib.util.module_from_spec(spec); spec.loader.exec_module(cb)
path = os.environ["FAKE_ADB_STATE"]; s = json.load(open(path)); a = sys.argv[1:]
def save(): json.dump(s, open(path, "w"))
def fail(msg): save(); sys.stderr.write(msg + "\n"); sys.exit(1)
if a[:1] == ["shell"]:
    # Like adb: one command line for the phone's shell; "&", ";" and "|" end the command there.
    lex = shlex.shlex(" ".join(a[1:]), posix=True, punctuation_chars=True); lex.whitespace_split = True
    words = []
    for t in lex:
        if t in ("&", "&&", ";", "|", "||"): break
        words.append(t)
    s["log"].append(words)
    if words[:3] == ["cmd", "uimode", "night"]:
        if len(words) == 3: print("Night mode: " + s["night"])
        elif s.get("stuck_night"): pass
        elif s.get("restore_ignored") and (s["shots"] >= 11 or (s.get("crash_at") and s["shots"] >= s["crash_at"])): pass
        else: s["night"] = words[3]
    elif words[:2] == ["am", "start"]:
        url = words[words.index("-d") + 1]; s["urls"].append(url)
        s["mode"] = url.split("mode=")[1].split("&")[0]
    elif words[:2] == ["am", "force-stop"]: pass
    elif words[:3] == ["dumpsys", "activity", "activities"]: print("  topResumedActivity=ActivityRecord{9 u0 %%s t7}" %% s["front"])
    elif words[:2] == ["dumpsys", "package"]: print("    versionName=131.0.6778.39")
    elif words[:2] == ["dumpsys", "window"]: pass
    elif words[:1] == ["getprop"]: print("Pixel 8" if "model" in words[1] else "15")
    elif words[:1] == ["date"]: print(s["now"])
    save()
elif a[:1] == ["devices"]: print("List of devices attached\nFAKE123\tdevice")
elif a[:1] == ["logcat"]:
    if "-c" in a: s["cleared"] = True; save()
    else:
        print("990.100  1000  1000 W ActivityTaskManager: Background activity launch blocked (before the test)")
        print("1003.200  1000  1000 I ActivityTaskManager: START u0 {act=android.intent.action.VIEW}")
        if s.get("blocked_after_start"): print("1005.300  1000  1000 W ActivityTaskManager: Background activity launch blocked")
elif a[:2] == ["exec-out", "screencap"]:
    s["shots"] += 1
    if s.get("crash_at") and s["shots"] >= s["crash_at"]: fail("device offline")
    save()
    dark = s["mode"] == "dark" or (s["mode"] == "system" and s["night"] == "yes")
    bar = (cb.DARK if dark else cb.LIGHT) if s["honest"] else cb.LIGHT
    sys.stdout.buffer.write(cb.write_png(60, 100, lambda x, y: bar if y >= 90 else (0x7A, 0x12, 0xC9)))
'''

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run"); r.add_argument("--out", default="bar-check"); r.add_argument("--package", default="com.myavspace.app")
    r.add_argument("--browser", default="com.android.chrome")
    r.add_argument("--settle", type=float, default=SETTLE_S, help="seconds to wait after each link before the screenshot")
    r.add_argument("--phase", choices=["A", "B"], required=True, help="A: Custom Tab color test (no assetlinks); B: TWA color test")
    sub.add_parser("selftest")
    a = p.parse_args()
    sys.exit(run(a) if a.cmd == "run" else selftest())
