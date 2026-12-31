"""Renders the game's sound effects and packs them into sounds/effects.js.

Water is built from resonating air bubbles, struck and scraped things from the damped modes of
their material. Breath, steps overhead, the creature and the voice on the telephone are edits of
recordings that are in the sounds folder already.

A real recording takes the place of an effect when it lies in sounds/recorded under the effect's
name: splash-1.wav, splash-2.mp3 and so on (any format ffmpeg reads). It is trimmed, brought to the
common loudness and packed; the rendered takes of that effect are then left out.

Needs Python with numpy and scipy, and ffmpeg on the path.
    python sounds/tools/render_effects.py            all effects
    python sounds/tools/render_effects.py splash     only names that start with "splash"
"""
import base64, os, subprocess, sys, zlib
from concurrent.futures import ProcessPoolExecutor
import numpy as np
from scipy.signal import butter, fftconvolve, lfilter, resample_poly, sosfilt, sosfiltfilt

SR = 44100
HERE = os.path.dirname(os.path.abspath(__file__))
SOUNDS = os.path.dirname(HERE)
CACHE = os.path.join(HERE, 'rendered')
RECORDED = os.path.join(SOUNDS, 'recorded')
rng = np.random.default_rng(1)

# ---- Tools --------------------------------------------------------------------------------------
def secs(t): return int(round(t * SR))
def blank(t): return np.zeros(secs(t))
def white(t): return rng.standard_normal(secs(t))
def clock(t): return np.arange(secs(t)) / SR
def uni(a, b, n=None): return rng.uniform(a, b, n)
def band(x, lo, hi, order=2):
    lo, hi = max(lo, 10), min(hi, SR * .47)
    return sosfilt(butter(order, [lo, hi], 'band', fs=SR, output='sos'), x)
def low(x, f, order=2): return sosfilt(butter(order, min(f, SR * .47), 'low', fs=SR, output='sos'), x)
def high(x, f, order=2): return sosfilt(butter(order, f, 'high', fs=SR, output='sos'), x)
def add(buf, x, t=0., gain=1.):
    a = secs(t)
    if a >= len(buf): return buf
    n = min(len(x), len(buf) - a)
    buf[a:a + n] += x[:n] * gain
    return buf
def curve(t, points):
    """Straight lines between (time, value) pairs, softened a little."""
    xs, ys = zip(*points)
    return np.interp(clock(t), xs, ys)
def drift(t, rate, depth=1.):
    """Slow random movement around 0, about `rate` changes a second."""
    n = max(4, int(t * rate) + 4)
    return np.interp(np.arange(secs(t)) / SR * rate, np.arange(n), rng.standard_normal(n)) * depth
def pulse(ms):
    n = max(3, int(SR * ms / 1000))
    return np.sin(np.pi * np.arange(n) / n) ** 2
def shape(t, spectrum):
    """Noise of a given spectrum that repeats without a seam."""
    n = secs(t)
    f = np.fft.rfftfreq(n, 1 / SR)
    x = np.fft.irfft(spectrum(np.maximum(f, .01)) * np.exp(2j * np.pi * rng.random(len(f))), n)
    return x / x.std()
def wobble(t, rate, depth):
    """Seamless slow modulation around 1."""
    x = shape(t, lambda f: np.where(f < rate, 1., 0.) * (f > 1.01 / t))
    return np.maximum(.05, 1 + depth * x)
def room(x, t60, wet, size=.012, dark=5000, tail=None):
    """Early reflections off the nearest walls, then a tail that loses its highs first."""
    n = secs(tail or t60 * 1.1)
    t = np.arange(n) / SR
    ir = np.zeros(n)
    for lo, hi, k in ((60, 400, 1.15), (400, 1800, 1.), (1800, 5000, .62), (5000, 12000, .34)):
        ir += band(rng.standard_normal(n), lo, min(hi, 12000)) * 10 ** (-3 * t / (t60 * k)) * (1 if lo < dark else .25)
    ir *= np.clip((t - size) / .02, 0, 1)
    ir /= np.sqrt((ir ** 2).sum())
    for k in range(9):
        a = secs(size * (1 + k * .8 + uni(0, .7)))
        if a < n: ir[a] += .5 * (-1) ** k * .78 ** k
    out = np.concatenate([x, np.zeros(n)])
    return out + wet * np.pad(fftconvolve(x, ir), (0, 1))[:len(out)]
def modes(freqs, t60s, gains, length=None):
    """What a struck object answers with: one damped sine for each of its modes."""
    n = secs(length or max(t60s) * 1.05)
    t = np.arange(n) / SR
    out = np.zeros(n)
    for f, d, g in zip(freqs, t60s, gains):
        if f < SR * .46: out += g * np.sin(2 * np.pi * f * t) * 10 ** (-3 * t / d)
    return out
def strike(body, ms, hard=1.):
    x = fftconvolve(pulse(ms), body)
    return x / np.abs(x).max() * hard
def spread(freqs, by=.03): return [f * (1 + uni(-by, by)) for f in freqs]
def load(name, rate=1.):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', os.path.join(SOUNDS, name), '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(float)
    if rate != 1: x = np.interp(np.arange(0, len(x) - 1, rate), np.arange(len(x)), x)
    return x / np.abs(x).max()
def fade(x, a=.002, b=.02):
    x = x.copy()
    n, m = secs(a), min(secs(b), len(x))
    x[:n] *= np.linspace(0, 1, n)
    x[-m:] *= np.linspace(1, 0, m) ** 2
    return x

# ---- Water --------------------------------------------------------------------------------------
def bubble(r, rise):
    """An air bubble of radius r metres. It rings at 3 / r Hz, faster as it nears the surface."""
    f = 3. / r
    damp = .13 / r + .0072 * r ** -1.5
    n = min(int(SR * 6.5 / damp), SR)
    t = np.arange(n) / SR
    phase = 2 * np.pi * f * (t + rise * damp * t * t / 2)
    return np.sin(phase) * np.exp(-damp * t) * np.minimum(1, t * f * 1.2)
def bubbles(buf, times, small, large, level=1., steep=1.9, rise=.10, ring=False):
    """Many bubbles, small ones far more often than large ones."""
    n = len(times)
    k = 1 - steep
    radii = (small ** k + rng.random(n) * (large ** k - small ** k)) ** (1 / k)
    gains = level * (radii / large) ** 1.25 * rng.random(n) ** 1.6 * rng.choice([-1, 1], n)
    rises = np.where(rng.random(n) < .45, uni(0, rise, n), 0)
    size = len(buf)
    for t, r, g, s in zip(times, radii, gains, rises):
        b, a = bubble(r, s) * g, secs(t)
        if ring:
            idx = (a + np.arange(len(b))) % size
            np.add.at(buf, idx, b)
        elif a < size:
            m = min(len(b), size - a)
            buf[a:a + m] += b[:m]
    return buf
def when(n, points):
    """n moments, as dense over time as the lines through the points say."""
    xs, ys = map(np.array, zip(*points))
    grid = np.linspace(xs[0], xs[-1], 4000)
    c = np.cumsum(np.interp(grid, xs, ys))
    return np.interp(rng.random(n) * c[-1], c, grid)
def spray(t, points, lo=1400, hi=11000):
    """The hiss of fine droplets: grains, not a steady noise."""
    x = blank(t)
    for at in when(int(2600 * t), points):
        a, n = secs(at), int(uni(12, 90))
        if a + n < len(x): x[a:a + n] += rng.standard_normal(n) * np.hanning(n) * rng.random() ** 2
    return band(x, lo, hi)
def splash(size=1., t=2.3):
    x = blank(t)
    e = np.exp(-clock(t) / (.045 * size)) * np.minimum(1, clock(t) / .0015)
    x += band(white(t), 180, 5200) * e * 1.5 + low(white(t), 240) * np.exp(-clock(t) / (.08 * size)) * 6
    hole = .11 + .07 * size
    # The hole in the water closes over and throws up a column.
    bubbles(x, when(26, [(hole, 1), (hole + .10, 1.)]), .010, .042 * size ** .5, 1.0, 1.4, .05)
    bubbles(x, when(int(2600 * size), [(0, 1.2), (.07, 2), (hole, 5), (.45 * size + .2, 2.4), (t * .75, .25), (t, 0)]), .0005, .0085, .55)
    bubbles(x, when(int(300 * size), [(hole, 3), (.7, 1), (t * .8, .2), (t, 0)]), .003, .016, .5, 1.6)
    x += spray(t, [(0, 3), (.05, 5), (.2, 3), (.6, 1.1), (1.2, .3), (t, 0)]) * .42
    surge = np.interp(clock(t), [0, .04, .3, .9, t], [.2, 1, .55, .12, 0])
    x += band(white(t), 260, 2100, 1) * surge * (1 + drift(t, 24, .45)) * .13
    return x
def make_splash(k): return splash([1., 1.15, .85, 1.3][k])
def make_dump(k):
    t = 3.4
    x = blank(t)
    e = np.interp(clock(t), [0, .05, .3, 1.1, 2.1, t], [0, .8, 1, .55, .1, 0])
    x += band(white(t), 120, 3000, 1) * e * (1 + drift(t, 30, .4)) * .42 + low(white(t), 150) * e * 1.8 * (1 + drift(t, 9, .4))
    bubbles(x, when(6500, [(0, 1), (.2, 4), (1., 3), (1.9, .8), (t, 0)]), .0005, .011, .6)
    bubbles(x, when(240, [(.05, 2), (.9, 2), (2, .3), (t, 0)]), .006, .040, .9, 1.4)
    return x + spray(t, [(0, 1), (.2, 5), (1.2, 3), (2.2, .6), (t, 0)]) * .5
def make_drop(k):
    x = blank(.4)
    tick = high(white(.004), 2500) * np.hanning(secs(.004))
    add(x, tick, .004, .05)
    r = [.0013, .0017, .0021, .0026, .0031, .0015][k]
    add(x, bubble(r, .13), .012 + uni(0, .01), 1)
    if k % 2: add(x, bubble(r * uni(1.25, 1.6), .1), .045 + uni(0, .03), .4)
    if k % 3 == 0: add(x, bubble(r * .55, .1), .07 + uni(0, .04), .22)
    return x
def make_wade(k):
    t = .85
    x = blank(t)
    e = np.interp(clock(t), [0, .05, .17, .36, .6, t], [0, .55, 1, .45, .1, 0])
    move = band(white(t), 170, 900, 1) * .5 + band(white(t), 700, 3600, 1) * .16
    x += move * e * (1 + drift(t, 26, .5))
    bubbles(x, when(620, [(0, .5), (.12, 3), (.3, 2.2), (.5, .7), (t, .05)]), .0008, .010, .55)
    bubbles(x, when(16, [(.05, 1), (.35, 1), (.45, 0)]), .008, .024, .5, 1.4)
    return x + spray(t, [(0, .5), (.15, 3), (.35, 1), (t, .05)]) * .16
def make_wetstep(k):
    # Bare skin on wet tile: the heel, the slap of the sole, the film of water tearing off again.
    t = .42
    x = blank(t)
    add(x, strike(modes(spread([62, 96, 150], .1), [.10, .07, .05], [1, .7, .35]), 7), 0, .8)
    slap = blank(t)
    for at, g in ((.004, .45), (.030 + uni(0, .012), 1.), (.042 + uni(0, .02), .55)):
        n = secs(.055)
        hit = rng.standard_normal(n) * np.exp(-np.arange(n) / SR / .0065)
        add(slap, band(hit, 480, 2600, 1) + .35 * band(hit, 2600, 7500, 1), at, g)
    x += slap * .55
    bubbles(x, when(70, [(.03, 3), (.07, 1), (.2, .6), (.30, 0)]), .0006, .0045, .42)
    add(x, band(white(.07), 900, 4200) * np.hanning(secs(.07)) * (1 + drift(.07, 160, .7)), .15 + uni(0, .04), .05)
    return x
def ripples(t, count, per, small, large, level):
    x = blank(t)
    for at in np.sort(uni(0, t, count)):
        n = int(per * uni(.4, 1.5))
        long = uni(.35, 1.1)
        bubbles(x, at + when(n, [(0, .2), (long * .3, 1), (long, 0)]), small, large, level * uni(.35, 1), ring=True)
    return x
def make_lap(k):
    # Water in no hurry against tiled edges, near and further off. Repeats after 14 seconds.
    t = 14.
    x = ripples(t, 17, 60, .0014, .0085, .5) + ripples(t, 40, 9, .0022, .006, .22)
    bed = shape(t, lambda f: 1 / (1 + (f / 170) ** 2) ** .8 * (f > 45)) * wobble(t, .5, .4) * .018
    hiss = shape(t, lambda f: np.exp(-(np.log(f / 900) / .8) ** 2)) * wobble(t, .8, .6) * .006
    return x + bed + hiss
def make_rush(k):
    # Falling water: every band of it flutters on its own.
    t = 9.
    x = np.zeros(secs(t))
    for lo, g in zip([90, 180, 360, 720, 1440, 2880, 5760], [.9, .8, .75, .75, .55, .33, .17]):
        part = shape(t, lambda f: np.exp(-(np.log2(f / (lo * 1.4)) / .62) ** 2))
        x += part * g * wobble(t, 5 + lo / 130, .28)
    x *= .16
    bubbles(x, uni(0, t, 26000), .0005, .009, .42, ring=True)
    bubbles(x, uni(0, t, 500), .007, .03, .5, 1.5, ring=True)
    return x
def make_gurgle(k):
    t = 1.3
    x, at = blank(t), .02
    r = uni(.011, .017)
    while at < t - .35:
        add(x, bubble(r * uni(.75, 1.25), uni(.1, .22)), at, uni(.5, 1))
        bubbles(x, at + uni(0, .05, 12), .0015, .006, .22)
        at += uni(.045, .17) * (1 + at)
    return low(x, 1900, 1)
def make_under(k):
    # With the head below the surface: everything dull, and one's own bubbles past the ears.
    t = 3.6
    x = blank(t)
    e = np.interp(clock(t), [0, .06, .5, 1.8, t], [0, 1, .5, .2, 0])
    x += low(white(t), 300) * e * 1.3 * (1 + drift(t, 12, .4)) + low(white(t), 70) * e * 5
    bubbles(x, when(900, [(0, 3), (.5, 2.4), (1.5, 1), (2.8, .3), (t, 0)]), .002, .014, .75, 1.6, .2)
    for at in (.45, .95, 1.5, 2.15): bubbles(x, at + when(22, [(0, 1), (.35, .2)]), .007, .020, .8, 1.4, .22)
    return low(x, 1100, 2)
def make_tide(k):
    t = 4.6
    e = [(0, 0), (.8, 1), (2.6, 1.6), (3.8, .6), (t, 0)]
    x = blank(t)
    bubbles(x, when(4200, e), .0007, .0095, .5)
    bubbles(x, when(70, e), .008, .022, .6, 1.4)
    return x + band(white(t), 150, 1700, 1) * curve(t, e) * (1 + drift(t, 16, .4)) * .07 + spray(t, e) * .10
def make_maelstrom(k):
    t = 7.
    e = np.interp(clock(t), [0, .5, 1.6, 4, t], [0, .5, 1, .55, 0]) ** 1.2
    x = low(white(t), 75) * e * 9 * (1 + drift(t, 7, .35)) + band(white(t), 90, 900, 1) * e * (1 + drift(t, 18, .4)) * .55
    # Slabs breaking first, then water over everything.
    for at in when(46, [(0, 2), (.5, 5), (1.6, 1.5), (3, .2)]):
        f = uni(70, 420)
        add(x, strike(modes(f * np.array([1, 1.62, 2.44, 3.9]), [.16, .11, .07, .04], [1, .7, .5, .3]), uni(1.5, 6)) , at, uni(.15, .9) ** 1.5)
        add(x, band(white(.12), 500, 3800, 1) * np.exp(-clock(.12) / .018), at, uni(.03, .25))
    bubbles(x, when(6500, [(.6, 0), (1.8, 3), (4, 2), (t, 0)]), .0006, .012, .55)
    bubbles(x, when(260, [(.8, 0), (2, 3), (4.5, 1.4), (t, 0)]), .009, .05, 1.0, 1.4)
    return room(x, 2.4, .5, .03, 2600, 2.2)
def make_slither(k):
    # Something wet and heavy pulling itself over tile.
    t = 2.8
    x, e = blank(t), blank(t)
    for at in (.02, .6, 1.25, 1.8): add(e, np.hanning(secs(uni(.7, .95))), at + uni(0, .1), uni(.5, 1))
    e += .06 * np.sin(np.pi * clock(t) / t)
    x += band(white(t), 130, 780, 1) * e * np.abs(1 + drift(t, 55, .8)) * .5 + band(white(t), 900, 3400, 1) * e * np.abs(drift(t, 90, 1)) * .09
    times = when(900, list(zip(np.linspace(0, t, 60), np.interp(np.linspace(0, t, 60), clock(t), e) + .005)))
    return bubbles(x, times, .001, .009, .5, 1.7, .2)
def make_seize(k):
    t = 1.5
    x = blank(t)
    add(x, strike(modes([44, 71, 118], [.35, .22, .12], [1, .8, .4]), 9), .01, 1.3)
    for at in np.sort(uni(.0, 1.1, 9)):
        bubbles(x, at + when(70, [(0, 1), (.09, 0)]), .0012, .011, .75, 1.6, .2)
        add(x, band(white(.10), 220, 1500, 1) * np.hanning(secs(.10)) * (1 + drift(.10, 220, .8)), at, .35)
    # Wound tight: a wet strap taking the strain.
    creak = stickslip(1.1, [(0, 34), (.5, 60), (1.1, 95)], [(0, .2), (.4, 1), (1.1, .1)], .14)
    add(x, fftconvolve(creak, modes(spread([210, 340, 560, 870]), [.06, .05, .04, .03], [1, .8, .5, .3]))[:secs(1.1)], .3, .16)
    return add(x, low(load('monster/alert-2.mp3', .5), 900), .05, .35)
def make_retreat(k):
    t = 1.7
    x = blank(t)
    e = [(0, .2), (.4, 1), (1, .5), (t, 0)]
    x += band(white(t), 100, 700, 1) * curve(t, e) * (1 + drift(t, 30, .5)) * .5
    return bubbles(x, when(700, e), .0015, .016, .6, 1.6, .2)

# ---- Things that are struck, dragged and broken -------------------------------------------------
def stickslip(t, rate, level, jitter=.08):
    """Friction that catches and lets go: one small release after another."""
    x, at = blank(t), .004
    while at < t - .01:
        r = np.interp(at, *zip(*rate))
        g = np.interp(at, *zip(*level))
        a = secs(at)
        n = int(uni(8, 22))
        x[a:a + n] += np.hanning(n)[:len(x[a:a + n])] * g * uni(.6, 1) * rng.choice([1, 1, -1])
        at += 1 / r * (1 + rng.standard_normal() * jitter)
    return x
WOOD = ([74, 118, 171, 246, 322, 437, 588, 760, 1010, 1420, 1980], [.17, .16, .14, .12, .10, .085, .07, .055, .045, .03, .022], [1, .9, .95, .7, .6, .5, .38, .28, .2, .12, .07])
def panel(scale=1., damp=1.): return modes(np.array(spread(WOOD[0])) * scale, np.array(WOOD[1]) * damp, WOOD[2])
def metal(f, t60, n=14, tilt=.55):
    """Uneven overtones of a plate."""
    ratio = np.sort(np.concatenate([[1], uni(1.3, 14, n - 1)]))
    return modes(f * ratio, t60 / ratio ** .45, ratio ** -tilt * uni(.5, 1, n))
def click(f=2600, t60=.018, ms=.25):
    x = strike(modes(f * np.array([.42, 1, 1.71, 2.63, 3.9]), [t60 * 1.6, t60, t60 * .8, t60 * .6, t60 * .4], [.5, 1, .8, .55, .3]), ms)
    return x
def make_knock(k):
    # Knuckles on a door, a little uneven.
    x, at = blank(1.25), .01
    for j in range(3):
        g = [1, .82, .95][j] * uni(.9, 1.05)
        add(x, strike(panel(1.02), uni(2.2, 3.2)), at, g)
        add(x, band(white(.012), 900, 3800, 1) * np.exp(-clock(.012) / .0025), at, .10 * g)
        at += uni(.21, .27)
    return room(x, .5, .28, .008, 3500)
def make_rap(k):
    # Knuckles on a window pane that sits loosely in its frame.
    x, at = blank(1.1), .01
    for j in range(3):
        g = uni(.75, 1)
        add(x, strike(modes(spread([148, 262, 395, 640, 1130, 1840, 2950, 4300]), [.12, .11, .10, .09, .07, .05, .035, .025], [.7, 1, .8, .6, .5, .35, .25, .12]), 1.5), at, g)
        add(x, click(1900, .012), at + uni(.012, .022), .10 * g)
        at += uni(.17, .23)
    return room(x, .9, .22, .02, 4200)
def make_hinge(k):
    # The handle, then an old hinge taking the weight of the door.
    t = 1.25
    x = blank(t)
    add(x, click(1900, .03), .0, .5); add(x, click(1250, .04), .05, .45); add(x, strike(panel(.9), 4), .055, .35)
    top = [55, 90, 38][k]
    rate = [(0, top * .5), (.25, top), (.55, top * 1.7), (.8, top * 1.2), (1.05, top * .55)]
    cry = stickslip(1.05, rate, [(0, 0), (.12, .8), (.5, 1), (.85, .55), (1.05, 0)], [.05, .035, .09][k])
    body = modes(spread([310, 520, 835, 1240, 1710, 2380, 3250], .06), [.05, .05, .045, .035, .028, .02, .015], [.5, .9, 1, .85, .6, .35, .2])
    cry = fftconvolve(cry, body)[:secs(1.05)]
    add(x, cry / np.abs(cry).max(), .14, .36)
    return room(x, .5, .25, .008, 4000)
def closing(force):
    x = blank(.6)
    add(x, strike(modes(spread([47, 68, 97, 139, 205, 298, 455, 690]), [.26, .24, .2, .16, .12, .09, .06, .04], [1, 1, .9, .7, .5, .35, .2, .1]), 5 - 2.5 * force), 0, 1)
    add(x, band(white(.09), 200, 2600, 1) * np.exp(-clock(.09) / (.010 + .012 * force)), 0, .30 * force + .06)
    add(x, click(1500, .035), .004, .30); add(x, click(2300, .03), .021, .24)
    return x
def make_latch(k):
    x = blank(1.4)
    body = modes(spread([420, 730, 1180, 1690]), [.05, .04, .03, .02], [1, .8, .5, .3])
    cry = fftconvolve(stickslip(.6, [(0, 40), (.6, 85)], [(0, .1), (.35, 1), (.6, 0)], .07), body)[:secs(.6)]
    add(x, cry / np.abs(cry).max(), .02, .16)
    add(x, closing(.35), .68, .8)
    return room(x, .5, .25, .008, 3600)
def make_slam(k):
    x = blank(1.1)
    add(x, closing(1.), .005, 1.)
    for at in (.075, .12, .185): add(x, click(uni(1300, 2300), .03), at + uni(0, .02), uni(.05, .14))
    return room(np.tanh(x * 1.6), 1.1, .5, .014, 3000)
def make_rattle(k):
    # A locked door tried twice.
    x = blank(1.05)
    for at in (.0, .10, .19, .43, .52, .60):
        at += uni(0, .02)
        add(x, click(uni(1100, 1700), .03), at, uni(.35, .6)); add(x, click(uni(2300, 3600), .02), at + uni(.006, .018), uni(.12, .3))
        add(x, strike(panel(.8), 4.5), at + .012, uni(.35, .75))
    return room(x, .5, .25, .008, 3800)
def make_sash(k):
    # A wooden window forced up in its frame, and its weights knocking in the wall.
    t = 1.5
    e = curve(t, [(0, 0), (.08, .8), (.5, .55), (.62, .15), (.72, 1), (1.12, .8), (1.17, 0), (t, 0)])
    grind = stickslip(t, [(0, 120), (.5, 210), (.7, 150), (1.15, 260)], [(0, 1), (t, 1)], .5) * e
    x = fftconvolve(grind, panel(1.5, .5))[:secs(t)] * 1.3 + band(white(t), 350, 2400, 1) * e * (1 + drift(t, 60, .5)) * .06
    cry = fftconvolve(stickslip(.34, [(0, 420), (.34, 610)], [(0, 0), (.1, 1), (.34, 0)], .02), modes([1270, 2540, 3810], [.03, .02, .02], [1, .5, .3]))[:secs(.34)]
    add(x, cry / np.abs(cry).max(), .74, .10)
    for at in (.2, .47, .9): add(x, strike(panel(.7), 6), at, uni(.15, .3))
    add(x, strike(panel(.85), 3), 1.16, 1.)
    for at in (1.17, 1.2, 1.24): add(x, click(uni(2400, 3800), .05), at, .10)
    return room(x, .7, .28, .012, 4200)
def make_glass(k):
    # The blow, the sheet letting go, then pieces landing one after the other.
    t = 2.4
    x = blank(t)
    add(x, strike(modes(spread([190, 410, 780, 1350]), [.08, .07, .05, .04], [1, .8, .6, .4]), 1.2), 0, .8)
    add(x, high(white(.16), 2200) * np.exp(-clock(.16) / .024), .001, .42)
    for at in when(240, [(0, 9), (.05, 7), (.16, 2), (.35, .6), (.6, 0)]):
        f = np.exp(uni(np.log(1900), np.log(9500)))
        add(x, modes(f * np.array([1, 1.83, 2.71]), np.array([.10, .06, .04]) * uni(.4, 1.6), [1, .6, .35]), at, uni(.02, .3) ** 1.6)
    for at in when(70, [(.32, 0), (.52, 5), (.8, 3), (1.3, 1), (2, .1)]):
        f = np.exp(uni(np.log(2400), np.log(8000)))
        shard = modes(f * np.array([1, 1.57, 2.3, 3.1]), np.array([.13, .09, .06, .04]) * uni(.5, 1.7), [1, .7, .5, .3])
        for j, g in enumerate((1, .45, .2)): add(x, shard, at + j * uni(.03, .06), g * uni(.03, .42) ** 1.4)
    return room(x, .8, .16, .014, 7000)
def make_switch(k):
    x = blank(.35)
    wall = modes(spread([165, 290, 460]), [.05, .04, .03], [1, .7, .4])
    add(x, click(2900, .010), .002, .35); add(x, click([2100, 1750][k], .016), .021, 1.); add(x, strike(wall, 1.2), .021, .5)
    return room(x, .4, .15, .007, 5000)
def make_ring(k):
    # Two gongs, one hammer: two bursts of ringing, the last strokes dying away.
    t = 2.75
    x = blank(t)
    gong = [modes(f * np.array([1, 1.006, 2.32, 2.34, 4.25, 6.63, 9.38]), [1.3, 1.2, .8, .75, .45, .25, .14], [1, .7, .75, .5, .5, .32, .18]) for f in (1010, 1268)]
    at, j = .02, 0
    while at < 1.62:
        if not .74 < at < .90:
            add(x, strike(gong[j % 2], .22), at, uni(.75, 1)); add(x, click(3300, .006), at, .10)
            j += 1
        at += .0238 + uni(-.0011, .0011)
    x += fftconvolve(x, modes([310, 520, 880], [.05, .04, .03], [1, .8, .6]))[:len(x)] * .012
    return room(np.tanh(x * .5), .6, .30, .01, 6500)
def make_hook(k):
    x = blank(.9)
    add(x, click(1500, .022), .0, .9); add(x, click(980, .03), .06, .6); add(x, click(2300, .014), .10, .4)
    add(x, modes([1010, 2343, 4290], [.7, .4, .2], [1, .5, .3]), .062, .05)
    return room(x, .5, .2, .008, 5000)
def make_voice(k):
    # Someone on a bad line, too broken up to follow; the game shows what was understood.
    talk = load('monster/voice-search.mp3', 1.12)
    cut = secs(.17)
    parts = [talk[a:a + cut][::-1] for a in range(0, len(talk) - cut, cut)]
    talk = np.concatenate([fade(p, .006, .012) for p in parts])[:secs(3.1)]
    line = band(np.tanh(talk * 5), 380, 2900, 3)
    t = len(line) / SR
    line *= np.clip(1.1 + drift(t, 9, .7), .05, 1.4)
    line += band(white(t), 400, 3000) * .028 + .02 * np.sign(np.sin(2 * np.pi * 50 * clock(t))) * .4
    for at in uni(0, t, 38): add(line, click(uni(1500, 3000), .004), at, uni(.02, .16))
    x = blank(t + .55)
    add(x, make_hook(0)[:secs(.5)], 0, .6)
    return add(x, fade(line, .05, .1), .38, .9)
def make_breaker(k):
    # The main contactor drops out and everything that hummed runs down.
    t = 2.6
    x, now = blank(t), clock(t)
    add(x, strike(metal(210, .22, 12), 1.4), .004, .8); add(x, closing(.8), .004, .8); add(x, click(1500, .04), .035, .4)
    pitch = 100 * np.exp(-np.maximum(0, now - .05) * .75)
    phase = 2 * np.pi * np.cumsum(pitch) / SR
    hum = sum(g * np.sin(phase * h + h) for h, g in ((1, .8), (2, 1), (3, .4), (4, .5), (6, .28), (8, .16), (11, .1)))
    return room(x + hum * np.exp(-now / .55) * .16, 1.6, .5, .02, 2600)
def make_overhead(k):
    # Real steps, heard through a floor.
    walk = load('footsteps_source.mp3')
    x, at = blank(6.4), .1
    floor = modes([41, 63, 88, 124, 170], [.22, .2, .16, .12, .08], [1, 1, .8, .5, .3])
    for j in range(9):
        a = secs([3.28, 3.84][j % 2] - .02)
        step = walk[a:a + secs(.34)]
        dull = low(step, 260, 2)
        thud = fftconvolve(dull, floor)[:secs(.6)]
        add(x, thud / np.abs(thud).max(), at, uni(.65, 1) * (1 - j * .06))
        add(x, low(step, 700, 3), at, .10)
        if j in (3, 6):
            cry = fftconvolve(stickslip(.3, [(0, 45), (.3, 28)], [(0, .2), (.1, 1), (.3, 0)], .1), modes([260, 410, 640], [.06, .05, .03], [1, .7, .4]))[:secs(.3)]
            add(x, low(cry / np.abs(cry).max(), 700), at + .18, .14)
        at += uni(.56, .66)
    return room(x, .9, .35, .01, 900)
def make_breath(k):
    # Real breathing, slowed until it belongs to somebody larger, and close.
    a, b = [('1', '2'), ('3', '4'), ('4', '1')][k]
    x = blank(4.4)
    add(x, fade(load('player/breathing/breath-%s.mp3' % a, .60), .08, .2), 0, .8)
    add(x, fade(load('player/breathing/breath-%s.mp3' % b, .50), .08, .35), 2.0, 1.)
    deep = x + .5 * low(x, 420)
    return room(low(deep, 3800, 1), .5, .22, .006, 2600)
def make_gone(k):
    # Air closing over the place where someone stood, with a breath running backwards in it.
    t = 2.2
    x = blank(t)
    for f, d in ((160, .5), (420, .62), (900, .8), (2100, 1.), (4300, 1.1)):
        e = np.exp(-((clock(t) - d) / .30) ** 2) * (clock(t) < d + .5)
        x += band(white(t), f * .7, f * 1.5) * e * (1 + drift(t, 14, .4)) * (300 / f) ** .35
    add(x, load('player/breathing/breath-2.mp3', .7)[::-1], .0, .35)
    add(x, strike(modes([39, 58, 83], [.7, .5, .3], [1, .7, .4]), 14), 1.12, .9)
    return room(x, 1.5, .5, .02, 3000)
def make_page(k):
    t = .75
    x = blank(t)
    e = [(0, .3), (.10, 1), (.24, .25), (.36, 1), (.5, .5), (t, 0)]
    for at in when(520, e):
        n = int(uni(6, 60))
        a = secs(at)
        if a + n < len(x): x[a:a + n] += rng.standard_normal(n) * np.hanning(n) * rng.random() ** 3
    sheet = modes(spread([540, 890, 1400, 2300], .1), [.012, .010, .008, .006], [1, .9, .8, .6])
    return band(x, 1100, 9500, 1) + fftconvolve(x, sheet)[:len(x)] * .10
def make_pry(k):
    # A drain grate worked loose from below.
    x = blank(2.1)
    plate = metal(330, .30, 16)
    for at in np.cumsum(uni(.07, .16, 14)) + .05:
        if at > 1.7: break
        add(x, strike(plate, uni(.5, 1.2)), at, uni(.25, .8)); add(x, click(uni(900, 1700), .02), at + uni(.01, .03), uni(.1, .3))
    scrape = stickslip(1.7, [(0, 90), (1.7, 240)], [(0, .1), (1, .6), (1.7, 1)], .35)
    y = fftconvolve(scrape, metal(520, .10, 12))[:secs(1.7)]
    add(x, y / np.abs(y).max(), .2, .4)
    return room(low(x, 5200), .9, .2, .012, 3800)
def make_wrench(k):
    t = 1.35
    x = blank(t)
    y = fftconvolve(stickslip(1.2, [(0, 70), (.5, 130), (1.2, 310)], [(0, .2), (.6, .8), (1.15, 1), (1.2, 0)], .05), metal(290, .20, 16))[:secs(1.2)]
    add(x, y / np.abs(y).max(), 0, .8)
    add(x, strike(metal(240, .5, 16), .8), 1.12, 1.)
    return room(low(x, 5600), .9, .2, .012, 3800)
def make_burst(k):
    x = blank(2.4)
    add(x, strike(metal(205, .9, 18), .6), .0, .9)
    return x + splash(1.2, 2.4)
def make_land(k):
    # The grate comes down on the tiles and rattles flat.
    x, at, gap, g = blank(1.7), .01, .24, 1.
    plate = metal(420, .55, 18)
    while gap > .012 and at < 1.3:
        add(x, strike(plate, .5), at, g); add(x, strike(modes([110, 190, 330], [.06, .05, .04], [1, .7, .4]), 2), at, g * .5)
        at += gap; gap *= .72; g *= .74
    return room(low(x, 7500), 1.2, .2, .015, 4200)
def make_joint(k):
    # A seam between two lengths of fibreglass tube passing underneath.
    x = blank(.2)
    add(x, strike(modes(spread([58, 92, 141, 214, 330, 505]), [.16, .15, .12, .09, .06, .04], [1, 1, .8, .5, .3, .15]), 5))
    return add(x, band(white(.03), 300, 2500) * np.hanning(secs(.03)), 0, .10)
def make_tip(k):
    x = blank(1.3)
    y = fftconvolve(stickslip(1., [(0, 30), (.6, 62), (1, 40)], [(0, .2), (.4, 1), (1, 0)], .06), metal(180, .12, 12, .9))[:secs(1.)]
    add(x, y / np.abs(y).max(), 0, .8)
    add(x, strike(metal(130, .35, 12, .9), 3), .95, .7)
    return low(x, 3200)
def make_horn(k):
    # Two reeds of a pool siren, blown a little flat at first.
    t = 1.9
    x, now = blank(t), clock(t)
    air = np.interp(now, [0, .07, .16, 1.6, 1.8, t], [0, .6, 1, .95, 0, 0])
    for f in (311., 392.):
        phase = 2 * np.pi * np.cumsum(f * (.965 + .035 * np.minimum(1, air) + .0025 * drift(t, 30))) / SR
        x += np.tanh(3.2 * (np.sin(phase) + .5 * np.sin(2 * phase + .4))) * air
    x = band(x, 260, 1500, 1) + .6 * band(x, 1300, 2700, 1) + band(white(t), 700, 4000, 1) * air * .05
    return room(x, 2.6, .8, .04, 3000, 2.4)
def make_hole(k):
    # Carpet, boards and plaster give way; the last of it falls a long time.
    t = 3.4
    x = blank(t)
    for at, g in ((0., .5), (.13, .8), (.24, 1.)): add(x, closing(1.), at, g); add(x, strike(panel(uni(1, 1.6), .6), .8), at + .005, g * .7)
    for at in when(90, [(.05, 2), (.3, 6), (.8, 2), (1.6, .5), (2.8, .1)]):
        add(x, strike(panel(np.exp(uni(-.2, 1.5)), uni(.3, .8)), uni(.5, 3)), at, uni(.05, .7) ** 1.9)
    x += low(white(t), 90) * curve(t, [(0, 0), (.2, 1), (.9, .4), (2.2, 0), (t, 0)]) * 4.5
    x += spray(t, [(0, 0), (.25, 3), (.9, 1), (1.8, .1), (t, 0)], 700, 5000) * .22
    return room(x, 1.3, .45, .02, 2200)

# ---- Creatures ----------------------------------------------------------------------------------
def make_growl(k):
    t = 4.
    x = blank(t)
    for name, rate, at, g in (('idle-1', .42, 0, 1), ('idle-5', .36, .25, .8), ('alert', .5, .5, .5)):
        add(x, fade(load('monster/%s.mp3' % name, rate), .25, .5), at, g)
    x = np.tanh(low(x, 1500, 1) * 1.8) + .9 * low(x, 160)
    return room(fade(x, .3, .8), 1.4, .45, .02, 1700)
def make_bite(k):
    x = blank(1.6)
    add(x, strike(modes([42, 66, 104], [.4, .28, .16], [1, .8, .5]), 7), 0, 1.4)
    # Teeth and what is between them.
    for at in np.concatenate([when(60, [(0, 6), (.09, 1), (.2, 0)]), when(50, [(.26, 4), (.36, 1), (.5, 0)])]):
        f = np.exp(uni(np.log(260), np.log(2600)))
        add(x, strike(modes(f * np.array([1, 1.7, 2.9]), [.028, .02, .012], [1, .7, .5]), uni(.2, .8)), at, uni(.1, .75) ** 1.4)
    bubbles(x, when(180, [(.05, 1), (.4, 1), (.8, 0)]), .0015, .010, .6, 1.6, .2)
    add(x, low(load('monster/alert-1.mp3', .55), 1600), .02, .6)
    return np.tanh(x * 1.3)
def make_chant(k):
    # Low voices on one open vowel, far down a tiled passage.
    t = 7.
    mix, now = blank(t), clock(t)
    for note, count in ((98., 4), (146.8, 3), (103.8, 1), (73.4, 3)):
        for j in range(count):
            start = uni(0, .5)
            vib = .006 * np.sin(2 * np.pi * uni(4.4, 5.6) * now + uni(0, 6)) * np.clip(now - 1, 0, 1)
            f = note * (1 + uni(-.006, .006) + vib + drift(t, 7, .0025))
            ph = np.cumsum(f) / SR % 1
            glottis = np.where(ph < .6, np.sin(np.pi * ph / .6) ** 2, 0)
            src = np.diff(glottis, prepend=0) * 12 + white(t) * .012 * glottis
            voice = np.zeros_like(src)
            open_ = uni(.92, 1.08)
            for ff, bw, g in ((430, 70, 1), (780, 90, .7), (2450, 160, .13), (2900, 190, .08)):
                r = np.exp(-np.pi * bw / SR)
                w = 2 * np.pi * ff * open_ / SR
                voice += g * lfilter([1 - r], [1, -2 * r * np.cos(w), r * r], src)
            mix += voice * np.interp(now, [0, start + .2, start + 1.7, t - 2, t - .4, t], [0, 0, 1, .9, 0, 0]) * uni(.6, 1)
    return low(room(mix / np.abs(mix).max(), 3.6, 1.6, .05, 2200, 3.2), 1900, 1)

# ---- Guns, taser, operator --------------------------------------------------------------------
def make_gunshot(k):
    # Indoors: the pressure wave, gas, then the rooms answering.
    t = .5
    now = clock(t)
    wave = np.exp(-now / .0011) * (1 - now / .0016)
    x = wave * 3 + white(t) * np.exp(-now / .0055) * 1.5 + low(white(t), 900) * np.exp(-now / .030) * 2.4 + band(white(t), 60, 260) * np.exp(-now / .060) * 4.5
    x += np.sin(2 * np.pi * np.cumsum(120 * np.exp(-now / .05) + 46) / SR) * np.exp(-now / .055) * .9
    x = np.tanh(x * 1.5)
    add(x, strike(metal(1450, .06, 9), .3), .046, .06); add(x, click(2300, .02), .078, .09)
    x = room(x, .95, .85, .011, 3600, 1.3)
    echo = low(x, 850)
    out = np.concatenate([x, blank(.35)])
    add(out, echo, .118 + .01 * k, .16); add(out, echo, .245, .08)
    return np.tanh(out * 1.2)
def gunpart(events, wet=.16):
    x = blank(.5)
    for at, f, t60, g, body in events:
        add(x, strike(metal(f, t60, 10, .3), .22), at, g)
        if body: add(x, strike(modes(spread([190, 340, 610]), [.04, .03, .02], [1, .7, .5]), 1.4), at, g * body)
    return room(x, .35, wet, .007, 5500)
def make_empty(k): return gunpart([(0, 2100, .035, .9, .5), (.011, 3400, .02, .3, 0)])
def make_magOut(k):
    x = gunpart([(0, 1900, .03, .6, .4), (.055, 1300, .05, .5, .5), (.17, 1700, .05, .28, .2)])
    return add(x, band(white(.13), 1200, 6500, 1) * np.hanning(secs(.13)) * (1 + drift(.13, 120, .5)), .05, .07)
def make_magIn(k):
    x = gunpart([(.0, 1500, .03, .3, .3), (.095, 1150, .055, 1., 1.), (.108, 2700, .03, .5, 0)])
    return add(x, band(white(.09), 1200, 6000, 1) * np.linspace(0, 1, secs(.09)) ** 2, .005, .10)
def make_slideForward(k):
    x = gunpart([(.045, 1250, .06, 1., .9), (.052, 2300, .045, .7, 0), (.064, 3600, .03, .35, 0)])
    return add(x, band(white(.05), 900, 7000, 1) * np.linspace(.2, 1, secs(.05)), 0, .12)
def make_rifleShot(k):
    # A short barrel in a closed room: a harder, brighter crack than the pistol and a shorter thump under
    # it, so that ten of them a second stay apart. The bolt can be heard running back and home.
    t = .42
    now = clock(t)
    wave = np.exp(-now / .0007) * (1 - now / .0011)
    x = wave * 4 + high(white(t), 1500) * np.exp(-now / .0042) * 2.1 + band(white(t), 500, 2600) * np.exp(-now / .016) * 2.6 + band(white(t), 70, 300) * np.exp(-now / .036) * 4.2
    x += np.sin(2 * np.pi * np.cumsum(165 * np.exp(-now / .03) + 58) / SR) * np.exp(-now / .034) * .9
    x = np.tanh(x * 1.7)
    add(x, strike(metal(1750, .045, 10), .25), .026, .07); add(x, click(2900, .016), .052 + .002 * k, .10)
    x = room(x, .80, .75, .009, 4600, 1.0)
    out = np.concatenate([x, blank(.3)])
    add(out, low(x, 1100), .102 + .012 * k, .13); add(out, low(x, 800), .215, .06)
    return np.tanh(out * 1.2)
def make_rifleOut(k):
    x = gunpart([(0, 2300, .025, .5, .3), (.05, 980, .05, .5, .7), (.15, 1350, .06, .30, .3)])
    return add(x, band(white(.17), 900, 5200, 1) * np.hanning(secs(.17)) * (1 + drift(.17, 110, .5)), .045, .09)
def make_rifleIn(k):
    # Up the well, the catch, and a slap on the base plate.
    x = gunpart([(0, 1250, .04, .3, .4), (.10, 900, .06, 1., 1.2), (.112, 2500, .03, .55, 0), (.235, 620, .04, .5, 1.3)])
    return add(x, band(white(.10), 900, 5200, 1) * np.linspace(0, 1, secs(.10)) ** 2, .005, .12)
def make_boltHome(k):
    x = gunpart([(0, 1900, .03, .4, .5), (.038, 1050, .08, 1., 1.1), (.046, 2050, .055, .8, 0), (.060, 3300, .035, .4, 0)], .22)
    return add(x, band(white(.045), 900, 7500, 1) * np.linspace(.2, 1, secs(.045)), 0, .16)
def make_shotgunShot(k):
    # Twice the powder of the rifle and a wide bore: less crack, a long low push, and the rooms answering for longer.
    t = .7
    now = clock(t)
    wave = np.exp(-now / .0019) * (1 - now / .0027)
    x = wave * 3.4 + white(t) * np.exp(-now / .0085) * 1.5 + low(white(t), 1100) * np.exp(-now / .045) * 2.6 + band(white(t), 45, 210) * np.exp(-now / .095) * 5.2
    x += np.sin(2 * np.pi * np.cumsum(92 * np.exp(-now / .07) + 36) / SR) * np.exp(-now / .085) * 1.25
    x = np.tanh(x * 1.6)
    x = room(x, 1.15, .95, .012, 3100, 1.5)
    echo = low(x, 700)
    out = np.concatenate([x, blank(.45)])
    add(out, echo, .127 + .012 * k, .20); add(out, echo, .268, .11); add(out, low(echo, 400), .43, .06)
    return np.tanh(out * 1.25)
def make_shellIn(k):
    # Plastic along the lifter, the rim past the catch, the spring taking it up.
    x = gunpart([(0, 1350 + 60 * k, .02, .18, .5), (.085, 1750 - 90 * k, .035, .8, .9), (.098, 2900, .02, .35, 0)])
    return add(x, band(white(.11), 700, 3800, 1) * np.linspace(.15, 1, secs(.11)) ** 1.5, 0, .15)
def make_pumpBack(k):
    x = gunpart([(0, 1500, .025, .35, .4), (.105, 820, .06, 1., 1.3), (.116, 1900, .04, .55, 0)], .22)
    return add(x, band(white(.12), 600, 5200, 1) * np.hanning(secs(.12)) * (1 + drift(.12, 95, .6)), .004, .22)
def make_pumpHome(k):
    x = gunpart([(.062, 760, .075, 1., 1.5), (.071, 1650, .055, .8, 0), (.084, 2800, .035, .4, 0)], .24)
    return add(x, band(white(.075), 700, 6000, 1) * np.linspace(.2, 1, secs(.075)), 0, .20)
def make_hull(k):
    # An empty plastic shell on carpet: a hollow tap, twice, and the brass foot.
    x, at, g = blank(.6), .0, 1.
    for gap in (.15, .085, 0):
        add(x, strike(modes(spread([720, 1130, 1840]), [.022, .017, .012], [1, .6, .35]), .5), at, g)
        add(x, strike(metal(3300, .03, 6), .15), at + .002, g * .22)
        at += gap + uni(0, .02); g *= .42
    return room(x, .4, .15, .01, 5200)
def make_casing(k):
    # A brass case on thin carpet over concrete.
    x, at, gap, g = blank(.9), .0, uni(.13, .17), 1.
    f = uni(3900, 4700)
    while gap > .02:
        add(x, strike(modes(f * np.array([1, 1.47, 2.12, 2.71]), [.085, .07, .05, .03], [1, .8, .6, .4]) , .14), at, g * uni(.8, 1.1)); add(x, click(700, .012), at, g * .2)
        at += gap; gap *= .62; g *= .55
    return room(x, .4, .15, .01, 7000)
def make_pistolHit(k):
    x = blank(.7)
    add(x, strike(metal(480, .30, 16, .4), .2), 0, .8); add(x, strike(modes([85, 140, 230], [.09, .07, .05], [1, .8, .5]), 2), 0, 1.)
    add(x, band(white(.05), 1500, 9000, 1) * np.exp(-clock(.05) / .007), 0, .5)
    return room(x, .5, .3, .01, 5000)
def make_hit(k):
    x = blank(.6)
    add(x, strike(modes(spread([54, 82, 127, 190]), [.17, .13, .09, .06], [1, 1, .7, .4]), 8), 0, 1.3)
    add(x, band(white(.10), 180, 1700, 1) * np.exp(-clock(.10) / .016), .002, .5)
    return add(x, band(white(.16), 700, 3800, 1) * np.hanning(secs(.16)) * (1 + drift(.16, 90, .6)), .03, .07)
def make_zap(k):
    # A spark gap: single sharp cracks, too fast to count.
    t, at = 1.15, .0
    x = blank(t + .1)
    while at < t:
        n = secs(.010)
        crack = rng.standard_normal(n) * np.exp(-np.arange(n) / SR / uni(.0004, .0011))
        crack[:3] += [2.5, -3, 1.5]
        add(x, high(crack, 1100, 1), at, uni(.45, 1)); add(x, strike(modes([520, 1450, 3100], [.012, .008, .005], [1, .9, .6]), .1), at, .35)
        at += (.021 if at < .8 else .030) * (1 + uni(-.13, .13))
    return room(np.tanh(x * 1.2), .4, .2, .008, 7000)
def make_drink(k):
    x = blank(1.75)
    for at in (.12, .62, 1.10):
        at += uni(0, .05)
        add(x, strike(modes([95, 160, 270], [.06, .05, .03], [1, .8, .4]), 9), at, .55)
        for j, r in enumerate((.0125, .0098, .0075)): add(x, bubble(r, .3), at + .03 + j * .028, .7)
        bubbles(x, at + uni(.0, .13, 26), .0014, .006, .3); add(x, band(white(.08), 600, 2600, 1) * np.hanning(secs(.08)), at + .10, .05)
    bubbles(x, when(80, [(0, 1), (1.4, .7), (1.6, 0)]), .003, .009, .22)
    return low(x, 4200, 1)

# ---- The camcorder ------------------------------------------------------------------------------
def motor(t, speed, level):
    now = clock(t)
    v = np.interp(now, *zip(*speed))
    ph = 2 * np.pi * np.cumsum(v) / SR
    tone = sum(g * np.sin(h * ph + h * h) for h, g in ((1, .5), (2, .3), (3, .5), (6, .35), (11, .22), (17, .12)))
    gears = band(white(t), 900, 5200, 1) * (1 + .6 * np.sin(ph * .5)) * .5
    return (tone + gears) * np.interp(now, *zip(*level))
def make_tapeStop(k):
    x = blank(.6)
    add(x, motor(.3, [(0, 190), (.1, 160), (.3, 20)], [(0, .5), (.12, .3), (.3, 0)]), 0, .10)
    add(x, click(1450, .025), .02, .9); add(x, click(2400, .016), .032, .5); add(x, strike(panel(2.6, .4), 1.5), .02, .4); add(x, click(1100, .03), .16, .45)
    return x
def make_tapeResume(k):
    x = blank(1.5)
    add(x, click(1500, .022), 0, .9); add(x, strike(panel(2.6, .4), 1.5), 0, .4); add(x, click(2200, .018), .10, .5); add(x, click(1200, .028), .34, .6)
    return add(x, motor(1.15, [(0, 25), (.35, 150), (.6, 205), (1.15, 198)], [(0, 0), (.2, .6), (.6, .8), (1.15, 0)]), .12, .12)
def make_rewind(k):
    x = blank(1.1)
    add(x, click(1500, .022), 0, .7)
    add(x, motor(.95, [(0, 40), (.25, 420), (.7, 520), (.95, 90)], [(0, 0), (.15, .8), (.75, 1), (.95, 0)]), .04, .17)
    return add(x, click(1200, .03), .95, .8)
def make_click(k):
    x = blank(.12)
    add(x, click([2300, 2650, 2050][k], .010), .001, 1.); add(x, click(3300, .006), .013, .25)
    return add(x, strike(modes([240, 410], [.02, .015], [1, .6]), .8), .001, .3)
def make_milestone(k):
    x = blank(2.2)
    for at, f in ((0, 523.25), (.13, 783.99)): add(x, modes(f * np.array([1, 2.003, 3.01, 5.4]), [1.6, .9, .4, .12], [1, .28, .12, .07]), at, .6)
    return room(low(x, 3500), 1.2, .25, .015, 3500)

# ---- Zombies ------------------------------------------------------------------------------------
def throat(voice, start, length, rate, breath, low_name, low_rate, rough=1.6, top=2600):
    """A voice run backwards and slowed until no word is left in it, with breath and something larger underneath."""
    t = length / rate
    raw = load('player/%s.mp3' % voice)
    cut = raw[secs(start):secs(start + length)][::-1]
    cut = np.interp(np.arange(0, len(cut) - 1, rate), np.arange(len(cut)), cut)
    # Never quite one pitch.
    sway = np.cumsum(1 + drift(len(cut) / SR, 5, .05)[:len(cut)]) if len(cut) else cut
    cut = np.interp(np.clip(sway, 0, len(cut) - 1), np.arange(len(cut)), cut)
    x = blank(t + .3)
    add(x, fade(cut / np.abs(cut).max(), .05, .2), 0, 1.)
    x = np.tanh(x * rough) * (1 + drift(len(x) / SR + .01, 38, .28)[:len(x)])
    x = low(x, top, 2)
    add(x, fade(load('player/breathing/breath-%s.mp3' % breath, .62), .05, .3), .02, .34)
    under = load('monster/%s.mp3' % low_name, low_rate)
    add(x, fade(low(under, 900)[:secs(t)], .1, .3), 0, .55)
    return x
def make_zombieGroan(k):
    voice, start, length, rate, breath, under = [('tired-a', .1, .95, .50, '1', 'idle-1'), ('hurt', 0., .8, .46, '3', 'idle-3'), ('caught-breath', .1, .9, .48, '2', 'idle-6'), ('first-wound', .1, .95, .52, '4', 'idle-2')][k]
    return room(fade(throat(voice, start, length, rate, breath, under, .55), .08, .5), .7, .28, .012, 2600)
def make_zombieRun(k):
    voice, start, length, rate, breath, under = [('backoff', .05, .7, .74, '2', 'alert-1'), ('hurt', 0., .7, .70, '4', 'alert-2'), ('chase', .05, .7, .68, '1', 'alert-1')][k]
    return room(fade(throat(voice, start, length, rate, breath, under, .8, 2.6, 3400), .03, .35), .7, .26, .012, 3000)
def make_zombieAttack(k):
    voice, start, rate, under = [('backoff', .05, .92, 'alert-1'), ('hurt', 0., .86, 'alert-2'), ('chase', .1, .84, 'stun-1')][k]
    x = throat(voice, start, .5, rate, '2', under, .95, 3.4, 4200)
    x = x * np.interp(np.arange(len(x)) / SR, [0, .10, .30, .7], [.2, 1, .9, .1])
    add(x, band(white(.22), 260, 1900, 1) * np.hanning(secs(.22)), .16, .10)
    return room(x, .5, .22, .008, 3600)
def make_zombieDeath(k):
    voice, start, rate, under = [('tired-b', .1, .56, 'stun-1'), ('hurt', .0, .52, 'idle-5'), ('caught-breath', .2, .60, 'stun')][k]
    x = np.concatenate([throat(voice, start, .75, rate, '3', under, .6, 2.2, 2800), blank(.7)])
    # Knees, then the rest.
    for at, g in ((.62, .5), (.80, 1.)):
        add(x, strike(modes(spread([46, 71, 108, 160]), [.18, .14, .10, .07], [1, 1, .7, .4]), 10), at, g); add(x, band(white(.12), 150, 1300, 1) * np.exp(-clock(.12) / .02), at, .3 * g)
    return room(x, .6, .25, .01, 2800)
def make_flesh(k):
    x = blank(.5)
    add(x, strike(modes(spread([92, 148, 236, 370]), [.07, .055, .04, .03], [1, 1, .7, .4]), 3.5), 0, 1.)
    add(x, band(white(.05), 500, 5200, 1) * np.exp(-clock(.05) / .009), 0, .55)
    for at in when(70, [(.0, 3), (.05, 2), (.16, 0)]): add(x, strike(modes(uni(420, 1900) * np.array([1, 1.6]), [.016, .01], [1, .6]), uni(.4, 1.4)), at, uni(.08, .4))
    return x
def make_swing(k):
    t = .34
    e = np.hanning(secs(t)) ** 1.6
    return band(white(t), 220, 1500, 1) * e + band(white(t), 1500, 5200, 1) * e ** 2 * .28 + fade(low(white(t), 160), .02, .1) * e * .5
def make_plank(k):
    # Nails let go one after the other, the board splits, and lands outside.
    x = blank(1.5)
    cry = fftconvolve(stickslip(.34, [(0, 60), (.2, 150), (.34, 240)], [(0, .1), (.2, 1), (.34, .7)], .12), modes(spread([610, 980, 1540, 2360]), [.03, .025, .02, .014], [.8, 1, .7, .4]))[:secs(.34)]
    add(x, cry / np.abs(cry).max(), 0, .5)
    for at in when(120, [(.22, 0), (.30, 5), (.40, 1), (.55, 0)]): add(x, strike(panel(np.exp(uni(.3, 1.5)), uni(.25, .6)), uni(.2, .9)), at, uni(.15, .8))
    add(x, strike(panel(1.3), 1.2), .31, 1.)
    for at, g in ((.82, .55), (.93, .3), (1.0, .16)): add(x, strike(panel(uni(1.3, 1.8), .8), 2), at + uni(0, .02), g)
    return room(x, .6, .3, .01, 4200)
def make_hammer(k):
    # Two blows on a nail in a board, the second deeper in.
    x = blank(.75)
    for at, g, f in ((.03, .8, 1.), (.03 + [.24, .27, .22][k], 1., 1.12)):
        add(x, strike(panel(1.15 * f), 1.1), at, g); add(x, strike(metal(1850 * f, .055, 8, .5), .25), at, .32 * g); add(x, strike(modes([88, 150], [.06, .05], [1, .7]), 3), at, .5 * g)
    return room(x, .5, .25, .008, 4600)
def make_shutter(k):
    # A chain, and a roller shutter going up slat by slat until it hits the drum.
    x, at, gap = blank(2.6), .22, .085
    add(x, click(1500, .05), 0, .5); add(x, strike(metal(260, .4, 14), 1), .06, .5)
    while at < 1.5:
        add(x, strike(metal(uni(190, 330), .10, 10, .7), uni(.8, 1.8)), at, uni(.35, .6)); add(x, strike(modes(spread([70, 118, 190]), [.09, .07, .05], [1, .8, .5]), 4), at, .4)
        at += gap * uni(.85, 1.15); gap = max(.045, gap * .955)
    x += band(white(2.6), 180, 1700, 1) * curve(2.6, [(0, 0), (.25, 1), (1.4, 1), (1.55, 0), (2.6, 0)]) * (1 + drift(2.6, 40, .4)) * .07
    add(x, strike(metal(140, .8, 16, .6), 2), 1.52, 1.); add(x, closing(1.), 1.52, .8)
    return room(np.tanh(x * 1.3), 1.0, .35, .015, 3600)
def make_buy(k):
    # The drawer of an old till.
    x = blank(1.3)
    for at, f, g in ((0, 1500, .5), (.045, 2100, .4), (.10, 1300, .6)): add(x, click(f, .03), at, g)
    add(x, modes(1318 * np.array([1, 2.76, 5.4]), [.8, .35, .14], [1, .4, .14]), .13, .42); add(x, strike(panel(1.2, .7), 2), .15, .6)
    for at in when(30, [(.2, 2), (.45, 0)]): add(x, click(uni(3200, 5600), .03), at, uni(.04, .14))
    return room(x, .5, .16, .008, 5200)
def make_deny(k):
    x = blank(.42)
    for at in (0, .15): add(x, strike(modes([104, 163, 247, 390], [.08, .06, .05, .03], [1, .9, .5, .25]), 3), at, 1.); add(x, click(900, .02), at, .2)
    return x
def make_rebuild(k):
    x = blank(1.9)
    for at in (0, .16, .30): add(x, click(uni(1500, 2300), .03), at, .5); add(x, strike(metal(uni(500, 760), .14, 10), .5), at, .4)
    for j in range(9): add(x, click(2400 + 40 * j, .012), .52 + j * .042, .34)
    add(x, strike(metal(340, .5, 14), .6), 1.02, .9); add(x, strike(panel(1.), 2), 1.02, .6); add(x, click(1700, .05), 1.32, .7); add(x, click(1150, .06), 1.40, .8)
    return room(x, .6, .22, .01, 4800)
def bowed(f, t, rise=.6):
    """A low string: overtones that come and go on their own."""
    now, x = clock(t), 0
    for h in range(1, 15):
        x = x + np.sin(2 * np.pi * h * np.cumsum(f * (1 + .0016 * drift(t, 5)))[:secs(t)] / SR + h * h) * h ** -1.15 * (1 + drift(t, 3, .35))
    return x * np.interp(now, [0, rise, t * .6, t], [0, 1, .8, 0])
def make_roundStart(k):
    # A struck low bell under strings that do not agree with one another.
    t = 4.6
    x = blank(t)
    add(x, modes(65.4 * np.array([1, 2.02, 2.42, 3.01, 4.5, 5.9]), [3.6, 2.6, 2.2, 1.6, .9, .5], [1, .7, .55, .4, .22, .1]), 0, .9); add(x, strike(modes([41, 63], [.5, .3], [1, .6]), 12), 0, .8)
    for f, at in ((65.4, .15), (77.8, .5), (92.5, .9), (98.6, .9)): add(x, low(bowed(f, 3.4, .8), 1100), at, .11)
    return room(fade(x, .002, 1.2), 2.4, .5, .03, 2400)
def make_roundEnd(k):
    t = 5.
    x = blank(t)
    for f, at, long in ((98.6, 0, 1.9), (92.5, 0, 2.0), (77.8, 1.1, 2.0), (65.4, 2.0, 2.8), (49., 2.0, 2.8)): add(x, low(bowed(f, long, .35), 1300), at, .13)
    add(x, modes(65.4 * np.array([1, 2.02, 2.42, 3.01, 4.5]), [2.6, 2., 1.6, 1.2, .7], [1, .7, .5, .35, .2]), 2.05, .6)
    return room(fade(x, .02, 1.2), 2.4, .5, .03, 2600)
def make_powerDrop(k):
    x = blank(1.9)
    for at, f in ((0, 392), (.07, 587.3), (.14, 740), (.21, 1108.7)): add(x, fade(modes(f * np.array([1, 2.003, 3.01]), [1.2, .6, .3], [1, .25, .1]), .02, .2), at, .4)
    x += band(white(1.9), 2500, 7000, 1) * curve(1.9, [(0, 0), (.3, 1), (1.2, .2), (1.9, 0)]) * .02
    return room(low(x, 4200), 1.6, .5, .02, 3800)
def make_powerUp(k):
    x = blank(2.1)
    add(x, strike(modes([52, 78, 117], [.5, .35, .2], [1, .7, .4]), 10), 0, .9)
    for at, f in ((0, 293.7), (.0, 440), (.09, 587.3), (.18, 880)): add(x, modes(f * np.array([1, 2.002, 3.01, 4.2]), [1.4, .8, .4, .2], [1, .35, .16, .06]), at, .36)
    return room(low(x, 4800), 1.4, .4, .02, 4000)

# ---- Beds and spaces ----------------------------------------------------------------------------
def make_wind(k):
    t = 11.
    x = np.zeros(secs(t))
    for f, g in ((70, 1.), (150, .85), (310, .6), (640, .4), (1300, .22), (2700, .1)):
        x += shape(t, lambda q: np.exp(-(np.log2(q / f) / .6) ** 2)) * g * wobble(t, .5 + f / 500, .38)
    return x
def make_tubes(k):
    # Fluorescent ballasts: the mains twice over, its overtones, and a dry fizz in time with it.
    t = 6.
    now, x = clock(t), 0
    for h, g in ((1, .16), (2, 1.), (4, .5), (6, .34), (8, .16), (10, .2), (12, .09), (16, .08), (22, .05), (30, .03)):
        x = x + g * np.sin(2 * np.pi * 60 * h * now + h * h) * wobble(t, .7, .13)
    fizz = shape(t, lambda f: np.exp(-(np.log2(f / 5200) / .9) ** 2)) * (np.sin(2 * np.pi * 60 * now) ** 8) * .13
    return x + fizz + shape(t, lambda f: 1 / (1 + (f / 240) ** 2) * (f > 30)) * .10
def make_hall(k):
    # What a tiled hall gives back. Two channels.
    t = 3.4
    sides = []
    for side in range(2):
        now, ir = clock(t), blank(t)
        for lo, hi, t60 in ((60, 250, 2.7), (250, 800, 2.9), (800, 2200, 2.4), (2200, 5000, 1.5), (5000, 11000, .75)):
            ir += band(white(t), lo, hi) * 10 ** (-3 * now / t60) * (800 / hi) ** .2
        ir *= np.clip((now - .022) / .06, 0, 1) ** .7
        ir /= np.sqrt((ir ** 2).sum())
        for j in range(14): add(ir, band(white(.003), 200, 7000), .021 + j * .0065 + uni(0, .006), .05 * .87 ** j * rng.choice([-1, 1]))
        sides.append(fade(ir, .0001, .4))
    return np.array(sides)

LENGTHS = {'lap': 14, 'rush': 9, 'wind': 11, 'tubes': 6}
LOOPS = set(LENGTHS)
TAKES = {'splash': 4, 'drop': 6, 'wade': 5, 'wetstep': 5, 'gurgle': 4, 'knock': 3, 'rap': 2, 'hinge': 3, 'latch': 2, 'slam': 2, 'rattle': 2, 'glass': 3, 'switch': 2,
         'breath': 3, 'page': 2, 'joint': 3, 'gunshot': 3, 'rifleShot': 4, 'shotgunShot': 3, 'shellIn': 3, 'hull': 2, 'casing': 3, 'pistolHit': 2, 'hit': 2, 'zap': 2, 'click': 3, 'slither': 2,
         'zombieGroan': 4, 'zombieRun': 3, 'zombieAttack': 3, 'zombieDeath': 3, 'flesh': 3, 'swing': 2, 'plank': 3, 'hammer': 3}
NAMES = [n[5:] for n in list(globals()) if n.startswith('make_')]

def loudness(x):
    """Loudest 100 ms, weighted roughly as the ear does."""
    y = high(x, 90) + .7 * high(x, 1800)
    n = secs(.1)
    p = np.convolve(y ** 2, np.ones(n) / n, 'valid') if len(y) > n else np.array([np.sum(y ** 2) / n])
    return 10 * np.log10(max(p.max(), 1e-12))
def limit(x, top=.93):
    """Turns only the peaks down, for a few milliseconds at a time."""
    n = secs(.003)
    need = np.maximum(np.abs(x) / top, 1)
    if need.max() <= 1: return x
    pad = np.pad(need, n, 'edge')
    held = np.lib.stride_tricks.sliding_window_view(pad, 2 * n + 1).max(1)
    win = np.hanning(2 * n + 1)
    smooth = np.convolve(np.pad(held, n, 'edge'), win / win.sum(), 'valid')
    return np.clip(x / np.maximum(smooth, 1), -.97, .97)
def render(job):
    global rng
    name, k = job
    rng = np.random.default_rng(zlib.crc32(('%s-%d' % (name, k)).encode()))
    return write(name, k, globals()['make_' + name](k), CACHE)
def level(name, x):
    if name == 'hall': x = x / np.abs(x).max() * .9
    else:
        if name not in LOOPS:
            x = high(x, 28)
            loud = np.abs(x) > np.abs(x).max() * .0012
            x = x[:len(loud) - np.argmax(loud[::-1])]
            x = fade(x, .0004, min(.35, len(x) / SR * .22))
        x = limit(x * 10 ** ((-19 - loudness(x)) / 20))
        # A loop is written with a stretch of itself at both ends; the game plays the middle.
        if name in LOOPS: x = np.concatenate([x[-secs(.2):], x, x[:secs(.2)]])
    return x
def write(name, k, x, folder):
    x = level(name, x)
    os.makedirs(folder, exist_ok=True)
    out = os.path.join(folder, '%s-%d.mp3' % (name, k + 1))
    ch = 2 if x.ndim == 2 else 1
    rate = '128k' if name in ('hall', 'rush', 'lap', 'gunshot', 'rifleShot', 'shotgunShot') else '96k'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', str(ch), '-i', '-', '-c:a', 'libmp3lame', '-b:a', rate, out], input=np.asarray(x.T if ch == 2 else x, np.float32).tobytes(), check=True)
    return '%s-%d  %.2f s  loudest %.1f dB  peak %.2f' % (name, k + 1, x.shape[-1] / SR, loudness(x if ch == 1 else x[0]), np.abs(x).max())
def adopt():
    """Prepares the real recordings and returns the names they cover."""
    names, folder = set(), os.path.join(HERE, 'adopted')
    if os.path.isdir(folder):
        for old in os.listdir(folder): os.remove(os.path.join(folder, old))
    for file in sorted(os.listdir(RECORDED)) if os.path.isdir(RECORDED) else []:
        name, dash, take = os.path.splitext(file)[0].partition('-')
        if name not in NAMES or not take.isdigit(): print('left out, no such effect:', file); continue
        x = load(os.path.join('recorded', file))
        if name in LOOPS:
            # The end is blended into the start, so that it can go round.
            n, m = secs(LENGTHS[name]), secs(1)
            if len(x) < n + m: print('left out, shorter than %d s:' % (LENGTHS[name] + 1), file); continue
            x = x[:n + m].copy()
            up = np.sqrt(np.linspace(0, 1, m))
            x[:m] = x[:m] * up + x[n:] * up[::-1]
            x = x[:n]
        else: x = x[np.argmax(np.abs(x) > .02):]
        print(write(name, int(take) - 1, x, folder), ' from', file)
        names.add(name)
    return names
def pack(real):
    lines = ['// Sound effects, written by sounds/tools/render_effects.py. Embedded so that they also play from disk.', 'window.effectRecordings = {']
    for folder in (CACHE, os.path.join(HERE, 'adopted')):
        for file in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
            if (file.split('-')[0] in real) == (folder == CACHE): continue
            lines.append('  "%s": "%s",' % (file[:-4], base64.b64encode(open(os.path.join(folder, file), 'rb').read()).decode()))
    lines.append('};\n')
    open(os.path.join(SOUNDS, 'effects.js'), 'w', newline='\n').write('\n'.join(lines))

if __name__ == '__main__':
    jobs = [(n, k) for n in NAMES if not sys.argv[1:] or any(n.startswith(a) for a in sys.argv[1:]) for k in range(TAKES.get(n, 1))]
    with ProcessPoolExecutor(min(8, os.cpu_count() or 2)) as pool:
        for line in pool.map(render, jobs): print(line)
    pack(adopt())
