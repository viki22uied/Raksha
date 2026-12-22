"""Simulated tourist trips. There is no real tourist data in this project.

Each window is 20 GPS pings. Normal trips mix walking, sightseeing stops, rides
and cars in city traffic. Anomalies run from mild to severe, so some are meant
to be hard to tell apart from normal movement.
"""

import numpy as np

PINGS = 20
ANOMALIES = ("sudden_stop", "erratic_movement", "location_jump", "signal_gap")


def _speeds(rng):
    """km/h at each ping. A trip can switch between ways of moving."""
    speeds, mode = np.zeros(PINGS), rng.choice(["walk", "stop", "ride", "car"], p=[0.4, 0.2, 0.2, 0.2])
    current = 0.0
    for i in range(PINGS):
        if rng.random() < 0.08:
            mode = rng.choice(["walk", "stop", "ride", "car"], p=[0.4, 0.3, 0.15, 0.15])
        if mode == "walk":
            target = rng.normal(4.2, 0.9)
        elif mode == "stop":
            target = abs(rng.normal(0, 0.4))
        elif mode == "ride":
            target = 0 if rng.random() < 0.12 else rng.normal(22, 6)
        else:
            target = 0 if rng.random() < 0.15 else rng.normal(42, 12)
        current += 0.65 * (target - current)
        speeds[i] = max(0.0, current)
    return speeds


def window(rng, kind=None):
    """One window as rows of lat, lng, speed, seconds since start, acceleration."""
    speed = _speeds(rng)
    if kind in ("sudden_stop", "erratic_movement"):
        speed = np.maximum(speed, rng.normal(38, 10, PINGS).clip(12))
    gaps = rng.uniform(30, 90) * rng.lognormal(0, 0.18, PINGS)
    accel = 9.8 + rng.normal(0, 0.25, PINGS) + rng.normal(0, 0.012, PINGS) * speed
    if rng.random() < 0.15:  # some phones share no motion data
        accel[:] = 0
    where = int(rng.integers(5, PINGS - 4))

    if kind == "sudden_stop":
        speed[where:] = np.abs(rng.normal(0, 0.3, PINGS - where))
        if accel[0]:
            accel[where] = 9.8 + rng.uniform(4, 35)
    elif kind == "erratic_movement":
        span = int(rng.integers(4, 10))
        end = min(PINGS, where + span)
        swing = rng.uniform(25, 90)
        speed[where:end] = np.where(np.arange(end - where) % 2, 1, 1 + swing)
    elif kind == "signal_gap":
        gaps[where] = rng.uniform(8, 60) * 60

    heading, turn = rng.uniform(0, 2 * np.pi), rng.uniform(0.08, 0.5)
    lat, lng = np.zeros(PINGS), np.zeros(PINGS)
    lat[0], lng[0] = rng.uniform(9, 30), rng.uniform(73, 88)
    for i in range(1, PINGS):
        heading += rng.normal(0, turn) + (rng.uniform(-np.pi, np.pi) if kind == "erratic_movement" and where <= i < where + 9 else 0)
        # A phone that lost signal kept moving, but at walking pace on average.
        pace = min(speed[i], 5) if kind == "signal_gap" and i == where else (speed[i] + speed[i - 1]) / 2
        metres = pace / 3.6 * gaps[i]
        lat[i] = lat[i - 1] + metres * np.cos(heading) / 111_320
        lng[i] = lng[i - 1] + metres * np.sin(heading) / (111_320 * np.cos(np.radians(lat[0])))
    if kind == "location_jump":
        metres, angle = 10 ** rng.uniform(3.0, 5.0), rng.uniform(0, 2 * np.pi)
        lat[where:] += metres * np.cos(angle) / 111_320
        lng[where:] += metres * np.sin(angle) / (111_320 * np.cos(np.radians(lat[0])))

    noise = rng.uniform(2, 9) / 111_320  # GPS error of a few metres
    lat += rng.normal(0, noise, PINGS)
    lng += rng.normal(0, noise, PINGS)
    speed = np.maximum(0, speed + rng.normal(0, 0.4, PINGS))
    seconds = np.concatenate([[0], np.cumsum(gaps[1:])])
    return np.stack([lat, lng, speed, seconds, accel], axis=1)


def normal(rng, count):
    return np.stack([window(rng) for _ in range(count)])


def labelled(rng, count, anomaly_share=0.2):
    """A mixed set: (windows, kinds), with kind "" for a normal trip."""
    kinds = [str(rng.choice(ANOMALIES)) if rng.random() < anomaly_share else "" for _ in range(count)]
    return np.stack([window(rng, kind or None) for kind in kinds]), kinds
