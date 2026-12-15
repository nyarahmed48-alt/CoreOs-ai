# Synthesizes the 10 s soundtrack: calm editorial score + foley (keys, paper, pencil). No voice.
import numpy as np, wave, sys
SR = 48000; T = 10.0; n = int(SR * T); t = np.arange(n) / SR
rng = np.random.default_rng(7)
L = np.zeros(n); R = np.zeros(n)

def lp(x, a):            # one-pole low-pass
    y = np.empty_like(x); acc = 0.0
    for i in range(len(x)): acc += a * (x[i] - acc); y[i] = acc
    return y
def add(sig, start, gain=1.0, pan=0.0):
    i = int(start * SR); j = min(n, i + len(sig)); s = sig[:j - i] * gain
    L[i:j] += s * np.sqrt((1 - pan) / 2) * 1.414; R[i:j] += s * np.sqrt((1 + pan) / 2) * 1.414
def env(length, a, r):
    m = int(length * SR); e = np.ones(m); ai = int(a * SR); ri = int(r * SR)
    e[:ai] = np.linspace(0, 1, ai); e[m - ri:] = np.linspace(1, 0, ri); return e
def hz(note): return 440 * 2 ** ((note - 69) / 12)

# --- pad chords (warm, slow attack) ---
def pad(notes, start, length, gain):
    m = int(length * SR); tt = np.arange(m) / SR; s = np.zeros(m)
    for k, nt in enumerate(notes):
        f = hz(nt)
        for det in (-0.12, 0.12):
            s += np.sin(2 * np.pi * f * (1 + det / 100) * tt + k) * 0.5
            s += 0.18 * np.sin(2 * np.pi * 2 * f * tt + k)
    s *= (1 + 0.08 * np.sin(2 * np.pi * 0.25 * tt)) * env(length, 1.4, 1.2)
    add(lp(s, 0.06) / len(notes), start, gain)
pad([50, 57, 66, 73, 76], 0.0, 5.4, 0.22)     # Dmaj9
pad([47, 54, 62, 69, 73], 5.0, 2.9, 0.22)     # Bm9
pad([43, 55, 62, 66, 71, 74], 7.5, 2.5, 0.25)  # Gmaj7 — resolves under the title

# --- felt-piano plucks ---
def piano(nt, start, gain, dur=2.4):
    m = int(dur * SR); tt = np.arange(m) / SR; f = hz(nt)
    s = sum(a * np.sin(2 * np.pi * f * h * tt) * np.exp(-tt * (2.2 + h * 1.3)) for h, a in ((1, 1), (2, .35), (3, .12), (4, .05)))
    s *= np.minimum(1, tt / 0.006)
    add(lp(s, 0.25), start, gain, pan=(nt - 66) / 30)
for nt, st in ((62, 0.05), (69, 1.25), (66, 2.55), (71, 3.75), (69, 4.1), (66, 5.25), (64, 6.08), (62, 6.83), (74, 7.9), (78, 8.4)):
    piano(nt, st, 0.30)

# --- mechanical keystrokes ---
def key(gain):
    m = int(0.05 * SR); tt = np.arange(m) / SR
    click = rng.standard_normal(m) * np.exp(-tt * 900)
    click = click - lp(click, 0.35)                       # high-passed click
    thock = np.sin(2 * np.pi * rng.uniform(170, 230) * tt) * np.exp(-tt * 140) * 0.7
    return (click * 0.6 + thock) * gain
def typing(a, b, rate):
    x = a
    while x < b:
        add(key(rng.uniform(.10, .19)), x, pan=rng.uniform(-.3, .3)); x += rng.uniform(.6, 1.4) / rate
typing(0.13, 1.28, 11)
typing(2.55, 3.65, 12)

# --- paper / page-turn swishes on the cuts ---
def swish(dur, gain, bright=0.2):
    m = int(dur * SR); tt = np.arange(m) / SR
    s = rng.standard_normal(m); s = s - lp(s, bright)
    e = np.sin(np.pi * tt / dur) ** 2
    return lp(s, 0.5) * e * gain
for st, g in ((2.35, .10), (4.06, .16), (5.22, .12), (6.06, .12), (6.81, .10), (7.55, .14)):
    add(swish(0.32, g), st - 0.12, pan=rng.uniform(-.4, .4))

# --- pencil scratching on the blueprint ---
m = int(1.1 * SR); tt = np.arange(m) / SR
sc = rng.standard_normal(m); sc = sc - lp(sc, 0.3)
sc *= (0.5 + 0.5 * np.abs(np.sin(2 * np.pi * 3.1 * tt))) * env(1.1, .05, .2)
add(sc, 4.1, 0.05, pan=-.2)
# pen ticks on the diagram / red pen
for st in (5.3, 5.45, 5.6, 6.12, 6.3, 6.7):
    add(swish(0.07, .07, 0.4), st)

# --- room tone ---
room = lp(rng.standard_normal(n), 0.004) * 0.25
L += room; R += lp(rng.standard_normal(n), 0.004) * 0.25

# fades + normalize
fade = np.ones(n); fade[:int(.05 * SR)] = np.linspace(0, 1, int(.05 * SR)); fade[-int(.8 * SR):] = np.linspace(1, 0, int(.8 * SR))
L *= fade; R *= fade
peak = max(np.abs(L).max(), np.abs(R).max()); L *= 0.89 / peak; R *= 0.89 / peak
data = (np.stack([L, R], 1) * 32767).astype('<i2')
with wave.open(sys.argv[1], 'wb') as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(data.tobytes())
