"""Speaks the lines of a plan (scripts/promo/voice.js) into one WAV file, each at its moment: say.py <plan.json> <out.wav>"""
import json
import sys

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

RATE = 24000
plan = json.load(open(sys.argv[1], encoding="utf-8"))
kokoro = Kokoro(*plan["model"])
track = np.zeros(int(plan["seconds"] * RATE), np.float32)


def spoken(text, speed):
    sound, rate = kokoro.create(text, voice=plan["voice"], speed=speed, lang="en-us")
    assert rate == RATE
    loud = np.flatnonzero(np.abs(sound) > 0.01)
    if not len(loud):
        raise SystemExit(f'Nothing was said for: "{text}"')
    return sound[max(0, loud[0] - 150) : loud[-1] + 1500]


for line in plan["lines"]:
    room = line["end"] - line["at"]
    for speed in (1.03, 1.12, 1.22, 1.32):  # a line that is a little long is said a little faster
        sound = spoken(line["say"], speed)
        if len(sound) / RATE <= room:
            break
    else:
        raise SystemExit(f'Too long for its scene ({len(sound) / RATE:.1f} s, there are {room:.1f}): "{line["say"]}"')
    sound = sound / np.sqrt((sound[np.abs(sound) > 0.02] ** 2).mean()) * 0.13  # every line equally loud
    start = int(line["at"] * RATE)
    sound = sound[: len(track) - start]
    track[start : start + len(sound)] += sound

sf.write(sys.argv[2], np.clip(track, -1, 1), RATE)
