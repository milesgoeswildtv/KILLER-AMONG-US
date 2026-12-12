"""Render the original Full Tilt HQ study to mono Vorbis and AAC."""

from pathlib import Path
import subprocess
import sys
import tempfile
import wave

import numpy as np


RATE = 24_000
TAU = 2 * np.pi
OUTPUT = Path(__file__).resolve().parent.parent / "public/assets/audio/immersion"


def time(seconds):
    return np.arange(round(seconds * RATE)) / RATE


def tone(t, frequency, phase=0):
    return np.sin(TAU * frequency * t + phase)


def cycle(t, frequency, phase=0):
    length = len(t) / RATE
    return tone(t, round(frequency * length) / length, phase)


def swells(t, period, phase=0):
    return (.5 + .5 * cycle(t, 1 / period, phase)) ** 2


def band(t, low, high, seed):
    rng = np.random.default_rng(seed)
    spectrum = np.fft.rfft(rng.normal(size=len(t)))
    hz = np.fft.rfftfreq(len(t), 1 / RATE)
    spectrum *= (1 - np.exp(-(hz / low) ** 4)) * np.exp(-(hz / high) ** 4)
    sample = np.fft.irfft(spectrum, n=len(t))
    return sample / max(np.std(sample) * 3, 1e-6)


def drip(t, at, frequency, decay):
    elapsed = (t - at) % (len(t) / RATE)
    return tone(elapsed, frequency) * np.exp(-elapsed / decay) * (1 - np.exp(-elapsed * 175))


def emit(name, signal, peak=.45):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    normalized = (signal - np.mean(signal)) / max(np.max(np.abs(signal)), .001)
    with tempfile.TemporaryDirectory() as folder:
        source = Path(folder) / "master.wav"
        with wave.open(str(source), "wb") as wav:
            wav.setparams((1, 2, RATE, 0, "NONE", "not compressed"))
            wav.writeframes((np.clip(normalized * peak, -1, 1) * 32767).astype("<i2").tobytes())
        for extension, codec, rate in [("ogg", "libvorbis", "40k"), ("m4a", "aac", "48k")]:
            subprocess.run([
                "ffmpeg", "-v", "error", "-y", "-i", str(source), "-c:a", codec,
                "-b:a", rate, "-metadata", "artist=CRASHOUT STUDIO original prototype study",
                str(OUTPUT / f"{name}.{extension}"),
            ], check=True)


def score():
    # Four bars of 4/4 at 60 BPM. D is shared by every stem.
    t = time(16)
    body = cycle(t, 36.7) * .32 + cycle(t, 73.4, 1) + cycle(t, 146.83) * .13
    minor = swells(t, 16, 1.3) * cycle(t, 174.61) * .26 + cycle(t, 110) * .21
    emit("stem_drone", (body + minor) * (.68 + .20 * cycle(t, .125)) + band(t, 60, 330, 3) * .22, .52)
    string = cycle(t, 155.56) + cycle(t, 156.2) + cycle(t, 207.65) * .54
    emit("stem_dissonance", string * swells(t, 8, 1.1) + cycle(t, 311.13) * swells(t, 16, 2.6) * .32, .35)
    emit("stem_texture", band(t, 120, 1240, 4) * (.38 + swells(t, 8, 2) * .38) +
         drip(t, 4.72, 1635, .19) * .60 + drip(t, 12.14, 994, .24) * .35, .31)
    pulse = sum(drip(t, beat, 52, .30) * (.78 if beat % 4 else 1) for beat in range(0, 16, 2))
    emit("stem_pulse", pulse, .43)
    piano = sum(drip(t, note, pitch, .70) + drip(t, note, pitch * 2.007, .36) * .15
                for note, pitch in [(2.05, 293.67), (7.40, 174.61), (12.50, 233.08)])
    emit("stem_tension", piano + swells(t, 8, 1.2) * cycle(t, 220.2) * .13, .35)
    emit("stem_lockdown", swells(t, 8, .88) * (cycle(t, 55) + .38 * cycle(t, 75.34) +
         .29 * cycle(t, 293.67) + .17 * cycle(t, 349.23)), .49)
    emit("stem_urgency", sum(drip(t, beat, 61 if beat % 4 else 49, .18) for beat in range(16)) +
         swells(t, 8) * band(t, 200, 680, 9) * .34, .41)


def rooms():
    # Resonance, air band, small periodical environmental accent, and decay.
    settings = {
        "vault": (49, 240, 452, .23), "control": (84, 770, 963, .08),
        "high": (66, 270, 271, .36), "after": (55, 380, 319, .28),
        "casino": (58, 510, 786, .18), "kitchen": (99, 800, 1250, .17),
        "workshop": (74, 633, 594, .34), "office": (52, 310, 1501, .045),
        "back": (63, 560, 387, .21), "underbelly": (41, 380, 638, .37),
        "gallery": (47, 360, 219, .20),
    }
    t = time(8)
    for index, (room, (fundamental, air, accent, decay)) in enumerate(settings.items()):
        floor = cycle(t, fundamental) * (.18 if room == "office" else .46)
        color = .13 * cycle(t, fundamental * 2.02, 1.1) * swells(t, 8, index * .63)
        vent = band(t, 28, air, index + 93) * .48
        detail = drip(t, 2.8 + index * .35, accent, decay) * (.18 if room == "office" else .24)
        if room in ("after", "high"):
            detail += .22 * sum(drip(t, beat, 72, .58) for beat in (1, 3, 5, 7))
        if room == "underbelly":
            detail += drip(t, 6.2, 1126, .23) * .24 + cycle(t, 102) * swells(t, 8, 1) * .12
        emit(f"room_{room}", floor + color + vent + detail, .25 if room == "office" else .42)


def cues():
    def one(name, seconds, low, high, seed, frequency, decay, peak=.55):
        t = time(seconds)
        envelope = (1 - np.exp(-t * 310)) * np.exp(-t / decay)
        envelope *= np.minimum(1, (seconds - t) * 28)
        emit(name, (band(t, low, high, seed) + .55 * tone(t, frequency)) * envelope, peak)

    one("step_concrete_01", .30, 140, 2150, 55, 108, .054)
    one("step_concrete_02", .34, 100, 1800, 56, 124, .073)
    one("flash_click", .12, 560, 2100, 57, 730, .016)
    one("relay", .31, 680, 4300, 58, 931, .054)
    one("cloth", .52, 200, 1700, 59, 100, .13, .40)
    one("repair_tap", .72, 970, 4200, 60, 560, .14)
    one("lighter", .39, 770, 4200, 61, 932, .06)
    one("breath", 1.22, 120, 870, 62, 62, .34)
    t = time(2.4)
    emit("power_decay", (tone(t, 96 - 18 * t) + .35 * tone(t, 185 - 22 * t) +
                        band(t, 120, 1400, 89)) * np.exp(-t * 2.2) * np.minimum(1, t * 25))
    emit("gate_motor", (band(t, 70, 480, 87) + tone(t, 67 + 6 * t) * .38) *
         np.sin(np.pi * t / 2.4) ** 1.4 + drip(t, .09, 608, .2) * .3 + drip(t, 2, 380, .09) * .7)
    t = time(2.8)
    emit("lockdown_green", (drip(t, .04, 146.83, .54) + .48 * drip(t, .4, 220, .42) +
                            .27 * drip(t, .77, 293.67, .57)), .61)
    t = time(4)
    emit("repair_loop", sum(drip(t, at, freq, .09) for at, freq in
                            [(.14, 1096), (.47, 657), (1.58, 844), (2.34, 1330), (3.17, 580)]) +
         band(t, 400, 2500, 79) * swells(t, 2, 1) * .35)
    emit("strain_loop", band(t, 120, 840, 80) * (swells(t, 4, .26) * .85 + .12 * swells(t, 2, 2.6)), .36)


def blackout_cues():
    t = time(2.2)
    emit("paranoia", sum(drip(t, at, hz, .35) for at, hz in [(0, 58), (.39, 49), (.82, 61)])
         + band(t, 100, 410, 117) * np.sin(np.pi * t / 2.2) ** 2 * .18, .41)
    for index, (duration, air, seed) in enumerate([(1.05, 650, 80), (1.36, 800, 81), (.84, 590, 82)], 1):
        t = time(duration)
        envelope = np.sin(np.pi * t / duration) ** 2 * (.58 + .40 * np.exp(-t * 6))
        emit(f"prey_{index}", (band(t, 130, air, seed) + .15 * tone(t, 89 - 10 * t)) * envelope, .45)
    t = time(2.35)
    emit("overload", (band(t, 100, 3200, 106) * .55 + tone(t, 72 - 13 * t) * .44)
         * (1 - np.exp(-t * 260)) * np.exp(-t * 3.4) + drip(t, .28, 188, .17) * .33, .59)


if __name__ == "__main__":
    if "--blackout" not in sys.argv:
        score()
        rooms()
        cues()
    blackout_cues()
