"""contact-sheet.py SHOTS_DIR — summarises the simulator screenshots from film.py and OpeningOnSimulatorTests:
- one contact sheet per step (sheet-<step>.jpg, kept in the artifact);
- a table of each frame's average brightness (0 black – 255 white) for the whole screen, the doorway (centre) and
  the lower third (verse and button): the door opening lights the centre, the move into the light turns the whole
  screen near-white, the welcome page beyond it is dark with no doorway of its own;
- a coarse text rendering of a few frames per step, so the log alone shows what was on screen."""
import os
import re
import sys
from PIL import Image, ImageDraw, ImageStat

shots = sys.argv[1]
names = sorted(f for f in os.listdir(shots) if f.endswith((".png", ".jpg")) and not f.startswith("sheet-"))
groups: dict[str, list[str]] = {}
for f in names:
    groups.setdefault(f.split("-")[0], []).append(f)

RAMP = " .:-=+*#%@"


def mean(im: Image.Image) -> float:
    return ImageStat.Stat(im).mean[0]


def label(f: str) -> str:
    stamp = re.search(r"-(\d{5})\.(png|jpg)$", f)
    return f"{int(stamp.group(1)) / 1000:.2f}s" if stamp else os.path.splitext(f)[0].split("-", 1)[1]


def ascii_art(im: Image.Image, cols: int = 22) -> list[str]:
    rows = round(cols * im.height / im.width / 2)
    small = im.resize((cols, rows), Image.BILINEAR)
    px = small.load()
    return ["".join(RAMP[min(9, px[x, y] * 10 // 256)] for x in range(cols)) for y in range(rows)]


# Frame types, from the brightness of the whole screen and of the doorway (calibrated on the opening in Chromium and
# in the Simulator): dark (the launch screen or the blank web view), black (the opening's own first frame, before
# its logo), the gate open with its light, the camera moving into the light / the light filling the screen, the
# welcome page beyond the gate (dark, soft light from above, no doorway of its own: the opening is the only gate).
def kind(screen: float, door: float) -> str:
    if screen > 120:
        return "light"
    if door > 140 and screen < 100:
        return "gate-open"
    if screen < 8 and door < 40:
        return "black"
    if screen < 15 and door < 40:
        return "dark"
    if 16 <= screen < 42 and 16 <= door < 62:
        return "welcome"
    return "other"


# A frame of the gate waiting with its door shut (logo, verse, the door with light leaking round it) falls in the
# "welcome" brightness band, so waiting is proved by the absence of open-door and light frames (and, in the test, by
# the accessibility tree), never by brightness alone.
CHECKS = {
    "0w": "fresh launch, left alone 8 s",
    "0": "after tapping the door",
    "1w": "before Enter Narrow Gate",
    "1": "after Enter Narrow Gate",
}
verdicts: list[str] = []
W = 180
timed = lambda f: bool(re.search(r"-\d{5}\.(png|jpg)$", f))  # noqa: E731
# The test writes these when its screenshots are too slow to film the door's swing and the light after a tap on the
# door (0) or Enter Narrow Gate (1); the rest of the check (the accessibility tree) still ran.
def note(name):
    path = os.path.join(shots, name)
    return open(path).read().strip() if os.path.exists(path) else None


nolight = {"0": note("0-nolight.txt"), "1": note("1-nolight.txt")}
skipped = note("1-skipped.txt")
for step, files in groups.items():
    print(f"\n== step {step}: {len(files)} frames   (brightness: screen / doorway / lower third)")
    tiles, grey, kinds = [], {}, []
    for f in files:
        im = Image.open(os.path.join(shots, f)).convert("RGB")
        g = im.convert("L")
        grey[f] = g
        w, h = g.size
        centre = g.crop((int(w * 0.38), int(h * 0.22), int(w * 0.62), int(h * 0.55)))
        lower = g.crop((0, int(h * 0.66), w, h))
        kinds.append(kind(mean(g), mean(centre)))
        print(f"  {label(f):>14}  {mean(g):6.1f} {mean(centre):6.1f} {mean(lower):6.1f}  {kinds[-1]}")
        tiles.append((im.resize((W, round(im.height * W / im.width)), Image.LANCZOS), label(f)))
    cols = min(10, len(tiles))
    rows = (len(tiles) + cols - 1) // cols
    th = max(t.height for t, _ in tiles) + 18
    sheet = Image.new("RGB", (cols * (W + 4), rows * th), (24, 24, 24))
    d = ImageDraw.Draw(sheet)
    for i, (t, text) in enumerate(tiles):
        x, y = (i % cols) * (W + 4), (i // cols) * th
        d.text((x + 3, y + 3), text, fill=(230, 200, 120))
        sheet.paste(t, (x, y + 18))
    sheet.save(os.path.join(shots, f"sheet-{step}.jpg"), quality=85)
    if step in CHECKS:
        frames = [k for f, k in zip(files, kinds) if timed(f)] or kinds
        seq = [k for k in frames if k != "other"]
        def after(a: str, b: str) -> bool:
            return a in seq and b in seq[seq.index(a) + 1 :]
        if step == "0w":
            # Left alone for 8 s: frames of the gate, and the door never opens by itself (no open door, no light).
            ok = bool(frames) and "gate-open" not in seq and "light" not in seq
            want = "the gate waits with its door shut: no open door and no light without a tap"
        elif step == "1w":
            # Filmed once the gate was waiting, before the press.
            ok = bool(frames) and any(k != "dark" for k in frames) and "gate-open" not in seq and "light" not in seq
            want = "the gate waiting with its door shut before Enter was pressed"
        else:
            # After a tap on the door (0) or Enter Narrow Gate (1): the door open with its light, then the light fills the
            # screen, then the welcome page. When the test reported that its screenshots were too slow to film that,
            # the film only has to end on the welcome page.
            if nolight.get(step):
                ok = bool(frames) and frames[-1] == "welcome"
                want = f"the welcome page after the tap ({nolight[step]})"
                print(f"::warning::Simulator: {nolight[step]}")
            elif step == "0":
                # The same rule as OpeningOnSimulatorTests.test0 (the open doorway holds for most of a second, so a
                # film fast enough to be checked always has it).
                ok = after("gate-open", "light") and after("light", "welcome") and frames[-1] == "welcome"
                want = "the door opens with its light, then the light fills the screen, then the welcome page"
            else:
                # The same rule as OpeningOnSimulatorTests.test1.
                ok = "gate-open" in seq and after("gate-open", "welcome") and frames[-1] == "welcome"
                want = "Enter plays the door (open with its light), then the welcome page"
        verdicts.append(f"CHECK {CHECKS[step]}: {'ok' if ok else 'FAILED'} ({want}; seen: {' > '.join(k for i, k in enumerate(seq) if i == 0 or seq[i - 1] != k) or 'nothing'})")
    picks = sorted({round(i * (len(files) - 1) / 5) for i in range(6)}) if len(files) > 6 else range(len(files))
    chosen = [files[i] for i in picks]
    arts = [ascii_art(grey[f]) for f in chosen]
    print("  " + "  ".join(f"{label(f):<22}" for f in chosen))
    for r in range(max(len(a) for a in arts)):
        print("  " + "  ".join((a[r] if r < len(a) else "").ljust(22) for a in arts))

print()
for v in verdicts:
    print(v)
for step, what in CHECKS.items():
    if step not in groups:
        if skipped and step in ("1w", "1"):
            print(f"CHECK {what}: SKIPPED ({skipped})")
        else:
            print(f"CHECK {what}: FAILED (no frames)")
            verdicts.append("FAILED")
if skipped:
    print(f"::warning::Simulator: {skipped}")
sys.exit(1 if any("FAILED" in v for v in verdicts) else 0)
