#!/usr/bin/env python3
"""Physical-device check: does Chrome actually paint the navigation bar the app asked for?

The app records the scheme it *asked* Chrome to use (AppearanceState "launched"). That is only an assumption about
the screen. This script checks the screen itself, on a phone connected with USB debugging:

  python3 check_bars.py run [--out DIR] [--package com.myavspace.app] [--phase A|B]
  python3 check_bars.py selftest            # offline: synthetic screenshots and a fake adb (no phone needed)

For each case it sets the phone's light/dark mode (`cmd uimode night`), opens the app's appearance link
(myavspace-app://appearance, the same link the page opens after a Settings save), takes a screenshot, and measures
the bottom navigation-bar strip away from the centre (where a gesture handle or buttons sit). Cases:
  fresh-*    app force-stopped first, so the link always starts the TWA (launch colors)
  reopen-*   Light -> Dark -> Light -> System without stopping: Chrome must apply new colors to the reused TWA
It also records which activity is in front and any "background activity launch blocked" lines in logcat.

Phase A needs no production change: without assetlinks.json Chrome opens a Custom Tab (with a URL bar) instead of a
TWA, which still takes the same color-scheme parameters. Phase B is the full TWA after assetlinks is published.
Standard library only. Exit status 0 only if every bar color matched.
"""
import argparse, json, os, struct, subprocess, sys, tempfile, time, zlib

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

def front_activity():
    for line in adb("shell", "dumpsys", "activity", "activities").splitlines():
        if "topResumedActivity" in line or "mResumedActivity" in line:
            return line.strip()
    return "unknown"

def open_link(pkg, mode):
    adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-p", pkg,
        "-d", "myavspace-app://appearance?mode=%s&path=%%2F" % mode)

def run(args):
    os.makedirs(args.out, exist_ok=True)
    pkg = args.package
    devices = [l for l in adb("devices").splitlines()[1:] if l.strip().endswith("device")]
    if len(devices) != 1:
        sys.exit("Connect exactly one phone with USB debugging (found %d)." % len(devices))
    chrome = adb("shell", "dumpsys", "package", "com.android.chrome")
    report = {"phase": args.phase, "device": adb("shell", "getprop", "ro.product.model").strip(),
              "android": adb("shell", "getprop", "ro.build.version.release").strip(),
              "chrome": next((l.split("=", 1)[1].strip() for l in chrome.splitlines() if "versionName=" in l), "not installed"),
              "cases": []}
    adb("logcat", "-c")
    cases = []
    for phone in ("light", "dark"):
        for mode in ("light", "dark", "system"):
            cases.append(("fresh-%s-phone-%s" % (mode, phone), phone, mode, True))
    for i, mode in enumerate(("light", "dark", "light", "system", "dark")):
        cases.append(("reopen-%d-%s-phone-light" % (i + 1, mode), "light", mode, i == 0))
    for name, phone, mode, fresh in cases:
        adb("shell", "cmd", "uimode", "night", "yes" if phone == "dark" else "no")
        if fresh:
            adb("shell", "am", "force-stop", pkg)
        open_link(pkg, mode)
        time.sleep(SETTLE_S)
        png = adb("exec-out", "screencap", "-p", binary=True)
        with open(os.path.join(args.out, name + ".png"), "wb") as f:
            f.write(png)
        want = DARK if mode == "dark" or (mode == "system" and phone == "dark") else LIGHT
        got = nav_bar_color(png)
        case = {"case": name, "phone": phone, "mode": mode, "expected": hexc(want), "measured": hexc(got),
                "result": "PASS" if close(got, want) else "FAIL", "front": front_activity()}
        report["cases"].append(case)
        print("%-4s %-28s expected %s measured %s" % (case["result"], name, case["expected"], case["measured"]))
    log = adb("logcat", "-d")
    report["background_launch_blocked"] = [l for l in log.splitlines()
        if "Background activity launch blocked" in l or "Abort background activity start" in l]
    report["nav_bar_appearance_dump"] = [l.strip() for l in adb("shell", "dumpsys", "window").splitlines()
        if "LIGHT_NAVIGATION_BARS" in l][:20]
    adb("shell", "cmd", "uimode", "night", "auto")
    with open(os.path.join(args.out, "report.json"), "w") as f:
        json.dump(report, f, indent=2)
    bad = [c for c in report["cases"] if c["result"] != "PASS"]
    print("\nChrome %s on %s (Android %s), phase %s: %d of %d bar colors matched; %d background-launch blocks."
          % (report["chrome"], report["device"], report["android"], args.phase, len(report["cases"]) - len(bad),
             len(report["cases"]), len(report["background_launch_blocked"])))
    print("Also look at the screenshots: button/handle contrast, URL bar (phase A only), brand header and menu, safe areas.")
    return 0 if not bad and not report["background_launch_blocked"] else 1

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
    # End to end against a fake adb: a phone where Chrome paints what was asked, then one that keeps a light bar.
    for honest, want_status in ((True, 0), (False, 1)):
        d = tempfile.mkdtemp()
        state = os.path.join(d, "state.json")
        json.dump({"night": "no", "mode": "light", "honest": honest}, open(state, "w"))
        fake = os.path.join(d, "adb")
        with open(fake, "w") as f:
            f.write("#!/usr/bin/env python3\n" + FAKE_ADB % {"state": state, "here": os.path.abspath(__file__)})
        os.chmod(fake, 0o755)
        env = dict(os.environ, PATH=d + os.pathsep + os.environ["PATH"])
        out = subprocess.run([sys.executable, os.path.abspath(__file__), "run", "--out", os.path.join(d, "out")], env=env, capture_output=True, text=True)
        assert out.returncode == want_status, (honest, out.stdout, out.stderr)
        rep = json.load(open(os.path.join(d, "out", "report.json")))
        assert len(rep["cases"]) == 11
        if not honest:
            assert any(c["result"] == "FAIL" and c["mode"] == "dark" for c in rep["cases"]), "a light bar under Dark is caught"
    print("SELFTEST OK: PNG decoding (all filters), bar sampling past the gesture handle, and the device run against a fake adb (pass and fail)")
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
import json, sys, importlib.util
spec = importlib.util.spec_from_file_location("cb", %(here)r); cb = importlib.util.module_from_spec(spec); spec.loader.exec_module(cb)
s = json.load(open(%(state)r)); a = sys.argv[1:]
def save(): json.dump(s, open(%(state)r, "w"))
if a[:1] == ["devices"]: print("List of devices attached\nFAKE123\tdevice")
elif a[:3] == ["shell", "cmd", "uimode"]: s["night"] = a[4]; save()
elif a[:2] == ["shell", "am"] and "start" in a:
    s["mode"] = [x for x in a if x.startswith("myavspace-app://")][0].split("mode=")[1].split("&")[0]; save()
elif a[:2] == ["exec-out", "screencap"]:
    dark = s["mode"] == "dark" or (s["mode"] == "system" and s["night"] == "yes")
    bar = (cb.DARK if dark else cb.LIGHT) if s["honest"] else cb.LIGHT
    sys.stdout.buffer.write(cb.write_png(60, 100, lambda x, y: bar if y >= 90 else (0x7A, 0x12, 0xC9)))
elif a[:3] == ["shell", "dumpsys", "package"]: print("    versionName=131.0.6778.39")
elif a[:3] == ["shell", "dumpsys", "activity"]: print("  topResumedActivity=ActivityRecord{1 u0 com.android.chrome/.CustomTabActivity}")
elif a[:2] == ["shell", "getprop"]: print("Pixel 8" if "model" in a[2] else "15")
'''

if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run"); r.add_argument("--out", default="bar-check"); r.add_argument("--package", default="com.myavspace.app")
    r.add_argument("--phase", choices=["A", "B"], default="A")
    sub.add_parser("selftest")
    a = p.parse_args()
    sys.exit(run(a) if a.cmd == "run" else selftest())
