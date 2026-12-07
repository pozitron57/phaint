"""Босса-нова для гитары, контрабаса и флейты. Время нот общее для всех сцен."""

import json
import math
import sys
import wave

import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt


RATE = 48000
BEAT = 60 / 123.2
with open(sys.argv[1], encoding='utf-8') as file:
    cues = json.load(file)
offset_frames = cues.get('musicOffset', 0)
samples = (offset_frames + cues['frames']) * 800
mix = np.zeros((samples, 2))
rng = np.random.default_rng(20261205)
duration = samples / RATE
endings = [(e['at'] + offset_frames) / 60 for e in cues['events'] if e['keys'] in ('space-end', 'Delete', 'logo-dot')]
ending = next((t for t in reversed(endings) if 0 < duration - t < 3), None)
bar_count = round(ending / (4 * BEAT)) if ending is not None else math.ceil(duration / (4 * BEAT))


def time_axis(duration):
    return np.arange(round(duration * RATE)) / RATE


def hz(note):
    return 440 * 2 ** ((note - 69) / 12)


def add(at, signal, volume, pan=0):
    start = round(at * RATE)
    count = min(len(signal), samples - start)
    if count <= 0:
        return
    angle = (pan + 1) * np.pi / 4
    mix[start:start + count] += volume * signal[:count, None] * [np.cos(angle), np.sin(angle)]


def band(lo, hi):
    return butter(2, [lo, hi], btype='bandpass', fs=RATE, output='sos')


body_noise = band(360, 1850)
breath_noise = band(850, 2450)
shaker_noise = band(2800, 5900)


def guitar(at, note, hold, volume, pan, finger=.20):
    # Моды щипка нейлоновой струны зависят от места касания пальца и затухают с разной скоростью.
    t = time_axis(hold + .20)
    f = hz(note)
    signal = np.zeros(len(t))
    for h in range(1, 15):
        partial = f * h * (1 + .000011 * (h * h - 1))
        amplitude = np.sin(np.pi * finger * h) / (np.sin(np.pi * finger) * h ** 1.48)
        soundboard = 1 + .38 * np.exp(-((partial-220)/68)**2) + .21 * np.exp(-((partial-410)/84)**2)
        signal += amplitude * soundboard * np.sin(2*np.pi*partial*t+.06*h) * np.exp(-t*(1.9+.38*h+.065*h*h))
    nail = sosfilt(body_noise, rng.normal(size=len(t))) * np.exp(-t*82)
    envelope = (1 - np.exp(-t*230)) * np.exp(-np.maximum(t-hold, 0)*24)
    add(at, (signal+.16*nail)*envelope, volume, pan)


def bass(at, note, hold, volume):
    t = time_axis(hold+.23)
    phase = 2*np.pi*hz(note)*(t+.00024*(1-np.exp(-50*t)))
    signal = np.sin(phase)*np.exp(-1.85*t) + .63*np.sin(2.001*phase+.3)*np.exp(-3.4*t)
    signal += .28*np.sin(3.008*phase)*np.exp(-5.3*t) + .13*np.sin(4.015*phase+.5)*np.exp(-7*t)
    finger = sosfilt(body_noise, rng.normal(size=len(t))) * np.exp(-t*40)
    envelope = (1-np.exp(-t*109))*np.exp(-np.maximum(t-hold, 0)*21)
    add(at, (signal+.13*finger)*envelope, volume, -.06)


def flute(at, note, hold, volume, breath=.035):
    t = time_axis(hold+.13)
    vibrato = .0028*(1-np.exp(-np.maximum(t-.07,0)*5))*np.sin(2*np.pi*5.15*t+.3)
    pitch = hz(note)*(1-.009*np.exp(-t*37)+vibrato)
    phase = 2*np.pi*np.cumsum(pitch)/RATE
    # Короткий мягкий выдох в атаке. На выдержанной ноте остаётся только тон.
    air = sosfilt(breath_noise, rng.normal(size=len(t))) * np.exp(-24*t)
    tone = np.sin(phase)+(.21+.08*np.exp(-8*t))*np.sin(2*phase+.4)+.083*np.sin(3*phase+.8)
    envelope = (1-np.exp(-t*34))*(1-.18*np.exp(-((t-.05)/.024)**2))*np.exp(-np.maximum(t-hold,0)*27)
    add(at, (tone+breath*air)*envelope, volume, .27)


def drum(at, volume):
    t = time_axis(.19)
    phase = 2*np.pi*(82*t+.6*(1-np.exp(-t*38)))
    signal = np.sin(phase)*np.exp(-t*25)+.30*np.sin(1.59*phase)*np.exp(-t*44)
    add(at, (1-np.exp(-t*340))*signal, volume, -.18)


def wood(at, volume, pan=.37, pitch=1530):
    t = time_axis(.064)
    phase = 2*np.pi*pitch*t
    signal = np.sin(phase)*np.exp(-t*102)+.45*np.sin(1.64*phase+.17)*np.exp(-t*151)
    add(at, (1-np.exp(-t*1100))*signal, volume, pan)


def shaker(at, volume, pan):
    t = time_axis(.092)
    grain = sosfilt(shaker_noise, rng.normal(size=len(t)))
    envelope = (1-np.exp(-t*185))*np.exp(-t*50)
    add(at, grain*envelope, .40*volume, pan)


# Бас и верхние четыре струны.
harmony = [
    (38, (53, 57, 60, 64)), (43, (53, 59, 64, 69)),
    (36, (52, 59, 62, 67)), (41, (52, 57, 60, 67)),
    (35, (50, 53, 57, 64)), (40, (50, 56, 59, 65)),
    (33, (48, 55, 59, 64)), (33, (49, 55, 58, 64)),
]

# Перед финалом ведём флейту от соль через фа и ми к ре на смене сцен.
# Gm9 – Em7♭5 – A7♭9 разрешается в Dm9 точно на видеометке.
cadence = [
    ((43, (53, 58, 62, 69)), ((1, 67, .66), (2, 65, .48), (3, 64, .86))),
    ((40, (50, 55, 58, 64)), ((.5, 62, 1), (2, 67, .85))),
    (harmony[7], ((.25, 64, 1.4), (2.25, 61, 1.30))),
]
cadence_start = bar_count - len(cadence) if ending is not None else bar_count

def chord(bar):
    if cadence_start <= bar < bar_count:
        return cadence[bar - cadence_start][0]
    return harmony[bar % len(harmony)]


# Две восьмитактовые фразы. Паузы оставляют место ритму гитары и коротким жестам в кадре.
melodies = [
    [((.5,69,.65),(1.5,72,.43),(2.25,74,1.25)), ((.75,71,.52),(1.50,69,.8),(2.75,67,.67)),
     ((0,67,1.02),(1.5,71,.38),(2,72,1.16)), ((.50,69,.72),(1.75,67,.55),(2.5,64,.88)),
     ((.75,65,.66),(1.75,69,.42),(2.5,71,.82)), ((.25,68,1.03),(1.75,65,.48),(2.50,64,.76)),
     ((0,64,.75),(1.25,67,.53),(2,69,1.37)), ((1,70,.63),(2,67,.49),(2.75,64,.86))],
    [((0,65,.68),(1,69,.58),(2.25,72,.96)), ((0,71,.96),(1.5,69,.45),(2.25,67,.96)),
     ((.5,76,.72),(1.75,74,.45),(2.5,71,.80)), ((.25,72,1.0),(1.75,69,.48),(2.5,67,.75)),
     ((.5,74,1.04),(2,71,.52),(3,69,.54)), ((.5,68,.65),(1.75,71,.42),(2.50,74,.82)),
     ((0,72,.84),(1.5,71,.44),(2.25,69,1.20)), ((1,67,.66),(2,65,.48),(2.75,61,.86))],
]
comp = [((0,.94,1), (1.5,.57,.88), (2.55,.61,.77), (3.5,.38,.80)),
        ((.03,1.06,.92), (1.50,.50,.84), (2.25,.78,.85))]
for bar in range(bar_count):
    root, voicing = chord(bar)
    start = 4*bar*BEAT
    palm = bar % 8 == 3
    for beat, hold, accent in comp[bar % 2]:
        for string, note in enumerate(voicing):
            at = start + beat*BEAT + string*.011 + rng.uniform(.002,.006)
            pan = -.39 + string*.10
            guitar(at,note,hold*BEAT*(.81 if palm else 1),.101*accent*rng.uniform(.91,1.03),pan,.183+.017*string)
    bass(start+.012,root,1.43*BEAT,.242)
    bass(start+2*BEAT+.016,root+7-(12 if root>=42 else 0),1.02*BEAT,.192)
    if bar % 4 in (1,3):
        next_root = chord(bar+1)[0] if bar+1<bar_count else 38
        bass(start+3.54*BEAT,next_root-1,.30*BEAT,.116)
    if bar >= 1:
        for beat, accent in ((0,.076),(2,.106)):
            drum(start+beat*BEAT+.012,accent)
        for beat in ((0,1.5,3) if bar%2==0 else (1,2.5)):
            wood(start+beat*BEAT+.019,.062 if beat%1 else .048)
        for i in range(8):
            shaker(start+i*.5*BEAT+.007+(i%2)*.012,.042 if i%2 else .024,.43-i%2*.16)
    if bar >= 2 and bar != 7:
        if bar >= cadence_start:
            line = cadence[bar - cadence_start][1]
        else:
            line = melodies[(bar//8)%2][bar%8]
        for j,(beat,note,hold) in enumerate(line):
            flute(start+beat*BEAT+.026,note,hold*BEAT,.113 if j==0 else .103)

# Удары по клавишам и смены цвета укладываются поверх партии, без перезапуска на стыках.
for index,event in enumerate(cues['events']):
    at = (offset_frames+event['at'])/60
    if event['keys'] in ('F','Tab','E'):
        tone = chord(int(at/(4*BEAT)))[1][-1]
        guitar(at,tone+12,.28,.10,.41,.26)
    elif event['keys']=='⌫':
        pan = float(np.clip((event.get('x',640)-640)/640,-1,1))*.64
        wood(at,.050/(1+.027*index),pan,1090+60*(index%4))

if ending is not None:
    # В трёх сценах аккорд звучит при отрыве пера, в полной версии — при возвращении точки над i.
    bass(ending,38,.78,.246)
    for j,note in enumerate((50,53,59,64,69)):
        guitar(ending+.014*j,note,.85,.115,-.34+j*.12,.205)
    flute(ending+.018,62,.68,.119)

# Короткие отражения комнаты и мягкий спад после каденции.
dry = mix.copy()
for delay,gain in ((.026,.092),(.043,.061),(.071,.044)):
    n = round(delay*RATE)
    if n < samples:
        mix[n:] += gain*dry[:-n,::-1]
for channel in range(2):
    t = time_axis(.68)
    impulse = sosfilt(band(200,5100),rng.normal(size=len(t)))*np.exp(-t/.117)*(1-np.exp(-t/.025))
    impulse *= .113 / np.linalg.norm(impulse)
    mix[:,channel] += fftconvolve(dry[:,channel],impulse)[:samples]
mix = sosfilt(butter(2,36,btype='highpass',fs=RATE,output='sos'),mix,axis=0)
t = np.arange(samples)/RATE
fade = .34 if ending is not None else .20
mix *= (np.minimum(t/.014,1)*np.sin(.5*np.pi*np.minimum((duration-t)/fade,1))**2)[:,None]
mix *= min(.85/np.max(np.abs(mix)), .132/np.sqrt(np.mean(mix**2)))
with wave.open(sys.argv[2],'wb') as file:
    file.setparams((2,2,RATE,0,'NONE',''))
    file.writeframes(np.rint(mix[offset_frames*800:]*32767).astype('<i2').tobytes())
