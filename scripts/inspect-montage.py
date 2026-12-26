"""Local-only bridge. Accept fixed filenames in the caller's private stage."""
from pathlib import Path
import json
import os
import subprocess
import sys

ROOT = Path(sys.argv[1]).resolve()
sys.path.insert(0, str(ROOT / 'OpenMontage'))
import cv2
import numpy as np
from tools.analysis.scene_detect import SceneDetect
from tools.video.silence_cutter import SilenceCutter


class LocalMarker(SilenceCutter):
    """Hide the console on Windows and avoid scanning video twice."""

    def run_command(self, cmd, *, timeout=None, cwd=None):
        exe = {'ffprobe': 'ffprobe', 'ffmpeg': 'ffmpeg'}[cmd[0]]
        args = [exe, '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov']
        if exe == 'ffmpeg':
            args += ['-nostdin', '-threads', '1', '-filter_threads', '1']
        args += cmd[1:]
        if exe == 'ffmpeg':
            args[args.index('-af'):args.index('-af')] = ['-vn']
        return subprocess.run(args, capture_output=True, encoding='utf-8',
                              errors='replace', timeout=min(timeout or 60, 60),
                              creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
                              cwd=cwd, check=True)


def persistent_changes(filename, known):
    """Flag sustained palette changes in the active picture, including soft inserts.

    Black letterboxing and a fixed title can dominate a frame-wise difference.
    Compare two adjacent short windows with the two around them. A one-frame
    flash, a moving caption and a continuous pan should rarely survive both.
    The result is a review marker, never an instruction to cut.
    """
    video = cv2.VideoCapture(filename)
    if not video.isOpened():
        return []
    rate = video.get(cv2.CAP_PROP_FPS)
    values = []
    try:
        if not (1 <= rate <= 120):
            return []
        while True:
            ok, frame = video.read()
            if not ok:
                break
            small = cv2.resize(frame, (54, 96), interpolation=cv2.INTER_AREA)
            yuv = cv2.cvtColor(small, cv2.COLOR_BGR2YCrCb)
            visible = (yuv[:, :, 0] > 20).astype(np.uint8)
            hist = cv2.calcHist([yuv], [0, 1, 2], visible, [8, 8, 8],
                                [0, 256, 32, 224, 32, 224]).reshape(-1)
            hist = np.append(hist, np.count_nonzero(visible == 0) * .06)
            values.append(hist / max(1, np.sum(hist)))
    finally:
        video.release()
    step = max(2, round(rate * .22))
    if len(values) <= step * 4:
        return []
    # Each vector is the square root of the mean histogram of a window.
    cumul = np.cumsum(np.vstack([np.zeros_like(values[0]), values]), axis=0)
    windows = np.sqrt(np.maximum(0, (cumul[step:] - cumul[:-step]) / step))
    def distance(a, b):
        return np.linalg.norm(a - b, axis=1) / np.sqrt(2)
    left, before, after, right = (windows[i:i + len(windows) - 3 * step]
                                 for i in (0, step, 2 * step, 3 * step))
    change = np.minimum(distance(left, right), distance(before, after))
    motion = np.maximum(distance(left, before), distance(after, right))
    result = []
    for k in np.argsort(motion - change):
        if change[k] - motion[k] < .10:
            break
        if change[k] < .34:
            continue
        t = round((int(k) + 2 * step) / rate, 3)
        if not any(abs(t - s) < .55 for s in known + result):
            result.append(t)
    return sorted(result)


def analyse():
    cv2.setNumThreads(1)
    if os.name == 'nt':
        cv2.ocl.setUseOpenCL(False)
    source = {'input_path': 'montage.mp4'}
    cuts = SceneDetect().execute({**source, 'method': 'adaptive',
                                   'min_scene_length_seconds': 0.4,
                                   'output_path': 'scenes.json'})
    if not cuts.success:
        raise RuntimeError('OpenMontage scene analysis failed')
    pauses = []
    if sys.argv[2] == 'audio':
        silence = LocalMarker().execute({**source, 'mode': 'mark',
                                         'min_silence_duration': 0.45,
                                         'output_path': 'pauses.json'})
        if not silence.success:
            raise RuntimeError('OpenMontage silence marking failed')
        if silence.data.get('silence_segments', 0):
            pauses = json.loads(Path('pauses.json').read_text(encoding='utf-8'))['silences']
    scenes = [s['start_seconds'] for s in cuts.data['scenes'][1:]]
    changes = persistent_changes(source['input_path'], scenes)
    result = {'detector': cuts.data['method'], 'palette_changes': changes,
              'scenes': sorted(scenes + changes),
              'silences': [[s['start'], s['end']] for s in pauses]}
    Path('marks.json').write_text(json.dumps(result, allow_nan=False), encoding='utf-8')


if __name__ == '__main__':
    analyse()
