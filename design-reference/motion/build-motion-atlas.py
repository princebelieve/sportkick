"""Build transparent in-between frames for the SpotKick character atlases."""
import argparse
from pathlib import Path

import cv2
import numpy as np

SIZE = 256
FRAMES = 36
COLUMNS = 6
Y, X = np.mgrid[:SIZE, :SIZE].astype(np.float32)
TIMES = {
    "shooter": (0, .14, .33, .46, .62, 1),
    "keeper": (0, .18, .38, .64, .81, 1),
}

def read_poses(source):
    sheet = cv2.imread(str(source), cv2.IMREAD_UNCHANGED)
    if sheet is None or sheet.shape[2] != 4:
        raise ValueError("Expected a transparent RGBA sprite atlas")
    height, width = sheet.shape[:2]
    poses = []
    for i in range(6):
        row, col = divmod(i, 3)
        cell = sheet[row * height // 2:(row + 1) * height // 2,
                     col * width // 3:(col + 1) * width // 3]
        rgba = cv2.resize(cell, (SIZE, SIZE), interpolation=cv2.INTER_AREA).astype(np.float32) / 255
        # The generator sometimes leaves low-opacity backdrop pixels across a cell.
        # Remap the matte before warping so those pixels cannot make a visible panel.
        matte = np.clip((rgba[..., 3] - .64) / .24, 0, 1)
        rgba[..., 3] = matte * matte * (3 - 2 * matte)
        rgba[..., :3] *= rgba[..., 3:4]
        poses.append(rgba)
    return poses

def flow_between(first, second):
    def grayscale(pose):
        visible = cv2.cvtColor(pose[..., :3], cv2.COLOR_BGR2GRAY)
        return np.uint8(np.clip((visible * .6 + pose[..., 3] * .38) * 255, 0, 255))

    a, b = grayscale(first), grayscale(second)
    optical_flow = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    return optical_flow.calc(a, b, None), optical_flow.calc(b, a, None)

def warp(pose, flow, weight):
    return cv2.remap(pose, X - flow[..., 0] * weight, Y - flow[..., 1] * weight,
                     cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT)

def to_pixels(frame):
    alpha = frame[..., 3:4]
    color = np.divide(frame[..., :3], alpha, out=np.zeros_like(frame[..., :3]), where=alpha > .003)
    return np.uint8(np.clip(np.concatenate((color, alpha), axis=2) * 255 + .5, 0, 255))

def build(source, destination, role):
    poses = read_poses(source)
    times = TIMES[role]
    flows = [flow_between(a, b) for a, b in zip(poses, poses[1:])]
    atlas = np.zeros((SIZE * (FRAMES // COLUMNS), SIZE * COLUMNS, 4), dtype=np.uint8)
    for i in range(FRAMES):
        t = i / (FRAMES - 1)
        step = next(j for j in range(5) if t <= times[j + 1])
        blend = (t - times[step]) / (times[step + 1] - times[step])
        forward, backward = flows[step]
        first = warp(poses[step], forward, blend)
        second = warp(poses[step + 1], backward, 1 - blend)
        frame = first * (1 - blend) + second * blend
        row, col = divmod(i, COLUMNS)
        atlas[row * SIZE:(row + 1) * SIZE, col * SIZE:(col + 1) * SIZE] = to_pixels(frame)
    if not cv2.imwrite(str(destination), atlas, [cv2.IMWRITE_WEBP_QUALITY, 86]):
        raise RuntimeError("Could not write motion atlas")

if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("role", choices=TIMES)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    build(args.source, args.destination, args.role)
