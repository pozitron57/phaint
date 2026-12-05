"""Общая музыкальная дорожка. Ритм непрерывен на склейке, акценты привязаны к записи ввода."""

import json
import math
import sys
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt


RATE = 48000
BEAT = 60 / 108
with open(sys.argv[1], encoding="utf-8") as file:
    cues = json.load(file)
offset = cues.get("musicOffset", 0) / 60
duration = cues["frames"] / 60 + offset
mix = np.zeros((round(RATE * duration), 2))
random = np.random.default_rng(411)


def seconds(length):
    return np.arange(round(length * RATE)) / RATE


def frequency(note):
    return 440 * 2 ** ((note - 69) / 12)


def place(at, sound, pan=0):
    start = round(at * RATE)
    count = min(len(sound), len(mix) - start)
    if count <= 0:
        return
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


def bass(beat, note, hold, volume):
    gate = hold * BEAT
    t = seconds(gate + .26)
    phase = 2 * np.pi * frequency(note) * t
    tone = np.sin(phase) + (.16 + .26 * np.exp(-t * 15)) * np.sin(2 * phase)
    tone += .10 * np.exp(-t * 12) * np.sin(3 * phase)
    env = (1 - np.exp(-t * 78)) * np.exp(-t * 1.8 - np.maximum(t - gate, 0) * 21)
    place(beat * BEAT, volume * env * tone)


# Две двенадцатидольные фразы с общими верхними голосами.
voicings = [
    [[50, 57, 61, 64, 66], [47, 54, 57, 61, 64], [43, 54, 57, 59, 61], [50, 54, 57, 59, 64]],
    [[54, 57, 61, 64, 69], [47, 54, 57, 62, 66], [43, 50, 57, 59, 66], [45, 52, 59, 62, 64]],
]
beats = math.ceil(duration / BEAT)
for beat in range(0, beats, 3):
    notes = voicings[(beat // 12) % 2][(beat // 3) % 4]
    root = notes[0] - 12
    bass(beat, root, .82, .155)
    bass(beat + 1.5, root + 7, .45, .092)
    if beat % 6 == 3:
        bass(beat + 2.53, root + 12, .23, .066)
    t = seconds(3 * BEAT + 1.2)
    env = (1 - np.exp(-t / .32)) * np.exp(-np.maximum(t - 3 * BEAT + .18, 0) / .42)
    for j, note in enumerate(notes):
        f = frequency(note)
        for side in (-1, 1):
            phase = 2 * np.pi * (f * (1 + side * .0009) * t) + j * 1.6
            phase += .12 * np.sin(2 * np.pi * .37 * t + j)
            voice = np.sin(phase) + .21 * np.sin(2 * phase) + .065 * np.sin(3 * phase)
            place(beat * BEAT, (.042 if j == 0 else .023) * env * voice, side * (.5 + .08 * j))

motif = [
    (0, 62, .18, -.25), (.50, 69, .10, .34), (1.50, 73, .13, -.15),
    (2.25, 76, .10, .30), (3, 59, .18, -.24), (3.75, 66, .12, .21),
    (4.50, 69, .13, -.12), (5.25, 73, .09, .35), (6, 55, .19, -.22),
    (6.50, 66, .11, .26), (7.50, 71, .12, -.16), (8.25, 73, .10, .36),
    (9, 62, .17, -.20), (9.75, 69, .11, .21), (10.50, 66, .13, -.10),
    (11, 74, .11, .15),
]
answer = [66, 73, 76, 69, 59, 69, 71, 74, 55, 62, 69, 71, 57, 64, 69, 73]
for phrase in range(math.ceil(beats / 12)):
    for i, (beat, note, volume, pan) in enumerate(motif):
        if phrase % 2:
            note, pan = answer[i], -pan
        if phrase % 3 == 2 and i in (1, 3, 10):
            continue
        piano((phrase * 12 + beat) * BEAT + .015, note, volume, pan)

# Короткая бочка, щелчок обода на вторую и четвёртую доли, шейкер чуть позади восьмой.
t_kick = seconds(.38)
phase = 2 * np.pi * (49 * t_kick + 3.8 * (1 - np.exp(-t_kick * 17)))
kick = (1 - np.exp(-t_kick * 124)) * np.exp(-t_kick * 11) * np.sin(phase)
t_rim = seconds(.16)
rim_band = butter(2, [1100, 4700], btype="bandpass", fs=RATE, output="sos")
t_hat = seconds(.12)
hat_band = butter(2, [3900, 8900], btype="bandpass", fs=RATE, output="sos")
for beat in range(beats):
    place(beat * BEAT, (.20 if beat % 2 == 0 else .105) * kick)
    if beat % 2:
        wood = np.sin(2 * np.pi * 408 * t_rim) + .52 * np.sin(2 * np.pi * 626 * t_rim)
        brush = sosfilt(rim_band, random.normal(size=len(t_rim)))
        rim = wood * np.exp(-t_rim * 81) + .90 * brush * np.exp(-t_rim * 33)
        place(beat * BEAT + .009, .080 * (1 - np.exp(-t_rim * 610)) * rim, .16)
    sand = sosfilt(hat_band, random.normal(size=len(t_hat)))
    shaker = (1 - np.exp(-t_hat * 520)) * np.exp(-t_hat * 44) * sand
    place((beat + .515) * BEAT, .062 * shaker, (-1) ** beat * .40)
    if beat % 4 == 3:
        place((beat + .775) * BEAT, .027 * shaker, -.23)

keys = [event for event in cues["events"] if event["keys"] == "⌫"]
for event in cues["events"]:
    if event["keys"] in ("F", "Tab") and not event.get("gesture", False):
        first_pen = event["keys"] == "F"
        piano(offset + event["at"] / 60, 81 if first_pen else 78, .15 if first_pen else .12, -.20, .33)
for i, event in enumerate(keys):
    at = offset + event["at"] / 60
    pan = np.clip(event.get("x", 640) / 640 - 1, -1, 1)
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
mix *= (np.clip(t / .025, 0, 1) * np.sin(np.minimum(1, (duration - t) / .55) * np.pi / 2) ** 2)[:, None]
mix *= min(.84 / np.max(np.abs(mix)), .105 / np.sqrt(np.mean(mix ** 2)))
mix = mix[round(offset * RATE):]
with wave.open(sys.argv[2], "wb") as file:
    file.setparams((2, 2, RATE, 0, "NONE", ""))
    file.writeframes(np.rint(mix * 32767).astype("<i2").tobytes())
