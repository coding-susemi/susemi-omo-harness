"""Render the two signature formats with sample-locked, local sound effects."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import numpy as np
from scipy.io import wavfile

HERE = Path(__file__).resolve().parent
SR = 48000
N = 1600
NAMES = {'wide': 'susemi-red-signature-showcase-720p', 'short': 'susemi-red-signature-vertical'}


def effects(out):
    sys.path.insert(0, os.environ.get('LEMO_AUDIO', os.path.join(os.path.expanduser('~'), 'tools', 'video-studio-v2', 'core', 'audio')))
    import sfx
    if sfx.SR != SR:
        raise ValueError('Expected 48 kHz SFX')
    cues = []
    track = np.zeros(360*N)

    def cue(frame, name, samples):
        start = frame*N
        track[start:start+len(samples)] += samples
        cues.append(dict(frame=frame, sample=start, kind=name, length=len(samples)))

    cue(0, 'pop', sfx.pop())
    for i in range(3):
        cue(16+i*10, 'tick', sfx.click(.72+i*.12))
    cue(46, 'stamp', sfx.clack()+sfx.thump()[:4320]*.5)
    cue(66, 'wipe', sfx.whoosh(.2))
    for start in (72, 180):
        cue(start, 'sweep', sfx.whoosh(.32))
        cue(start+5, 'badge', sfx.pop(.65))
        cue(start+24, 'wipe', sfx.whoosh(.2))
        cue(start+30, 'keyword', sfx.pop(.85))
        cue(start+46, 'word', sfx.click(.85))
        cue(start+51, 'reaction', sfx.thump(f=120)+sfx.whoosh(.35))
        cue(start+83, 'smile', sfx.pop(.55))
    cue(288, 'chime', sfx.lp(sfx.ding(), 1800)*.76)
    for i in range(5):
        cue(304+i*7, 'typing', sfx.step(.32))
    (out/'signature-cues.json').write_text(json.dumps(cues, indent=2), encoding='utf8')
    # Control transients before integrated loudness matching; no look-ahead delay.
    return np.tanh(track*3.4)


def levels(path):
    result = subprocess.run(['ffmpeg','-hide_banner','-threads','2','-i',path,'-vn','-af',
        'loudnorm=I=-14:TP=-1:print_format=json','-f','null','-'], stderr=subprocess.PIPE, check=True)
    text = result.stderr.decode(errors='replace')
    data = json.loads(text[text.rindex('{'):text.rindex('}')+1])
    return float(data['input_i']), float(data['input_tp'])


def master(out):
    raw = effects(out)
    path = out/'signature-fx.wav'
    gain = .65
    for _ in range(5):
        wavfile.write(path, SR, (.79*np.tanh(raw*gain)).astype('float32'))
        loudness, peak = levels(path)
        if abs(loudness+14)<.15 and peak < -1:
            return path
        gain *= 10**((-14-loudness)/20)
    raise ValueError(f'Master rejected {loudness} LUFS, {peak} dBTP')


def render(out, fmt):
    out.mkdir(parents=True, exist_ok=True)
    audio = master(out)
    with tempfile.TemporaryDirectory() as temp:
        work = Path(temp)
        subprocess.run(['node', HERE/'render-signature.mjs', work, fmt], check=True)
        target = out/NAMES[fmt]
        target.with_suffix('.layout.json').write_bytes((work/(fmt+'.layout.json')).read_bytes())
        subprocess.run(['ffmpeg','-v','error','-y','-threads','2','-i', work/(fmt+'.silent.mp4'),
            '-i',audio,'-c:v','copy','-c:a','aac','-b:a','192k','-movflags','+faststart',target.with_suffix('.mp4')],check=True)
        print('DONE', target, levels(target.with_suffix('.mp4')))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('format',choices=NAMES)
    args = parser.parse_args()
    render(args.out.resolve(),args.format)
