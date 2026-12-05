"""Миниатюра в ре мажоре для первой сцены. Частота, панорама и огибающие синтезируются здесь."""

import json
import sys
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt


RATE = 48000
BEAT = 60 / 96
with open(sys.argv[1], encoding="utf-8") as file:
    cues = json.load(file)
mix = np.zeros((round(RATE * cues["duration"]), 2))
random = np.random.default_rng(411)


def seconds(length):
    return np.arange(round(length * RATE)) / RATE


def frequency(note):
    return 440 * 2 ** ((note - 69) / 12)


def place(at, sound, pan=0):
    start = round(at * RATE)
    count = min(len(sound), len(mix) - start)
    angle = (pan + 1) * np.pi / 4
    mix[start:start + count] += sound[:count, None] * [np.cos(angle), np.sin(angle)]


def piano(at, note, volume, pan, decay=.52):
    t = seconds(decay * 6)
    p = 2 * np.pi * frequency(note) * t
    # Мягкий язычок электропиано и короткий стеклянный призвук атаки.
    body = np.sin(p + .88 * np.exp(-t * 12) * np.sin(2.002 * p))
    bell = .23 * np.exp(-t * 7) * np.sin(3.006 * p + .3)
    env = (1 - np.exp(-t * 145)) * np.exp(-t / decay)
    place(at, volume * env * (body + bell), pan)


# Аккорды медленно перекрывают друг друга; верхние голоса двигаются на тон или полутон.
chords = [
    (0, [50, 57, 61, 64, 66]),
    (3, [47, 54, 57, 61, 64]),
    (6, [43, 54, 57, 59, 61]),
    (9, [50, 54, 57, 59, 64]),
]
for beat, notes in chords:
    t = seconds(3 * BEAT + 1.2)
    env = (1 - np.exp(-t / .32)) * np.exp(-np.maximum(t - 3 * BEAT + .18, 0) / .42)
    for j, note in enumerate(notes):
        f = frequency(note)
        for side in (-1, 1):
            phase = 2 * np.pi * (f * (1 + side * .0009) * t) + j * 1.6
            phase += .12 * np.sin(2 * np.pi * .37 * t + j)
            voice = np.sin(phase) + .21 * np.sin(2 * phase) + .065 * np.sin(3 * phase)
            place(beat * BEAT, (.042 if j == 0 else .023) * env * voice, side * (.5 + .08 * j))

# Четыре ответа на один мотив, с короткой паузой перед последней каденцией.
for beat, note, volume, pan in [
    (0, 62, .18, -.25), (.50, 69, .10, .34), (1.50, 73, .13, -.15),
    (2.25, 76, .10, .30), (3, 59, .18, -.24), (3.75, 66, .12, .21),
    (4.50, 69, .13, -.12), (5.25, 73, .09, .35), (6, 55, .19, -.22),
    (6.50, 66, .11, .26), (7.50, 71, .12, -.16), (8.25, 73, .10, .36),
    (9, 62, .17, -.20), (9.75, 69, .11, .21), (10.50, 66, .13, -.10),
    (11, 74, .11, .15),
]:
    piano(beat * BEAT + .015, note, volume, pan)

for beat in range(12):
    t = seconds(.42)
    # Негромкий пульс с мягкой атакой, без длинного басового хвоста.
    phase = 2 * np.pi * (49 * t + 3.6 * (1 - np.exp(-t * 15)))
    place(beat * BEAT, .16 * (1 - np.exp(-t * 60)) * np.exp(-t * 9) * np.sin(phase))
    t = seconds(.105)
    sand = sosfilt(butter(2, [2400, 6100], btype="bandpass", fs=RATE, output="sos"), random.normal(size=len(t)))
    place((beat + .5) * BEAT, .032 * sand * np.exp(-t * 51), (-1) ** beat * .38)

piano(cues["press"], 81, .15, -.20, .33)
for i, (at, pan) in enumerate(cues["keys"]):
    t = seconds(.065)
    grain = sosfilt(butter(2, [1450, 4300], btype="bandpass", fs=RATE, output="sos"), random.normal(size=len(t)))
    env = (1 - np.exp(-t * 1100)) * np.exp(-t * 112)
    place(at, (.075 / (1 + i * .027)) * env * grain, pan * .72)
    if i < 5 or i % 12 == 0:
        piano(at, [78, 76, 73, 71, 69][i % 5], .065 / (1 + .018 * i), pan * .56, .17)

# Ранние отражения и рассеянный стереохвост.
dry = mix.copy()
for delay, gain in [(.096, .095), (.234, .105), (.391, .07)]:
    n = round(delay * RATE)
    mix[n:] += gain * dry[:-n, ::-1]
for channel in range(2):
    t = seconds(1.25)
    impulse = random.normal(size=len(t)) * np.exp(-t / .23) * (1 - np.exp(-t / .028))
    impulse = sosfilt(butter(2, [220, 3800], btype="bandpass", fs=RATE, output="sos"), impulse)
    impulse *= .19 / np.linalg.norm(impulse)
    mix[:, channel] += fftconvolve(dry[:, channel], impulse)[:len(mix)]
mix = sosfilt(butter(2, 34, btype="highpass", fs=RATE, output="sos"), mix, axis=0)
t = np.arange(len(mix)) / RATE
mix *= (np.clip(t / .025, 0, 1) * np.sin(np.minimum(1, (cues["duration"] - t) / .55) * np.pi / 2) ** 2)[:, None]
mix *= min(.84 / np.max(np.abs(mix)), .105 / np.sqrt(np.mean(mix ** 2)))
with wave.open(sys.argv[2], "wb") as file:
    file.setparams((2, 2, RATE, 0, "NONE", ""))
    file.writeframes(np.rint(mix * 32767).astype("<i2").tobytes())
