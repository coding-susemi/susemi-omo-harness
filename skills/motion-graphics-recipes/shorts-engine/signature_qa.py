"""Decoded-output gate for signature.py, not the narration-only Studio layout."""
import argparse
import json
from pathlib import Path
import subprocess
import cv2
import numpy as np
from scipy.io import wavfile
from scipy.signal import correlate
from signature import NAMES, SR, N, levels


def require(ok, error):
    if not ok:
        raise ValueError(error)


def check(path, fmt, preview=False):
    short = fmt == 'short'
    source = path.parent/NAMES[fmt]
    rows = json.loads(source.with_suffix('.layout.json').read_text())
    require([row['frame'] for row in rows] == list(range(360)), 'Missing rendered layout')
    limit, top, bottom = (850,230,1440) if short else (1280,0,720)
    for row in rows:
        frame = row['frame']
        boxes = row['bounds']
        for name,x,y,u,v in boxes:
            pad = 6 if name == 'caption' else 0
            require(pad <= x < u <= limit-pad and top+pad <= y < v <= bottom-pad,
                    f'Unsafe {name} f{frame} {(x,y,u,v)}')
        mascots = [b for b in boxes if b[0]=='mascot']
        require(len(mascots)==1, f'Missing mascot f{frame}')
        if 72 <= frame < 288:
            m = mascots[0]
            require(((m[1]+m[3]) > limit) == (frame < 180), f'Wrong side f{frame}')
        if 102 <= frame < 180 or 210 <= frame < 288:
            captions = [b for b in boxes if b[0]=='caption']
            require(len(captions)==3, 'Missing words')
            centers = [(b[1]+b[3])/2 for b in captions]
            if frame in (102,210):
                anchors = centers
            require(max(abs(x-y) for x,y in zip(centers,anchors))<.1, 'Caption drift')
    cues = json.loads((path.parent/'signature-cues.json').read_text())
    expected = [0,16,26,36,46,66,72,77,96,102,118,123,155,180,185,204,210,226,231,263,288,304,311,318,325,332]
    require([c['frame'] for c in cues]==expected, 'Wrong cue sequence')
    rate, ref = wavfile.read(path.parent/'signature-fx.wav')
    meta = json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-of','json',path]))['streams']
    require([s['codec_name'] for s in meta]==['h264','aac'] and int(meta[1]['sample_rate'])==SR and
            all(float(s['start_time'])==0 and abs(float(s['duration'])-12)<.001 for s in meta), 'Wrong stream timing')
    decoded = np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-threads','2','-i',path,'-vn','-f','f32le','-']),dtype='<f4')
    require(rate==SR and len(ref)==360*N and abs(len(decoded)-len(ref))<1024, 'Wrong sample count')
    offsets = []
    for c in cues:
        a = c['sample']
        require(a == c['frame']*N, 'Schedule offset')
        start = max(0,a-480)
        b = a+min(c['length'],9600)
        clip = ref[a:b]
        require(np.max(np.abs(clip))>.001,'Empty SFX')
        cross = correlate(decoded[start:b+480],clip,mode='valid')
        offsets.append(int(np.argmax(cross))+start-a)
    loudness, peak = levels(path)
    cv2.setNumThreads(1)
    video = cv2.VideoCapture(str(path),cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2])
    w,h,fps = [int(video.get(k)) for k in (cv2.CAP_PROP_FRAME_WIDTH,cv2.CAP_PROP_FRAME_HEIGHT,cv2.CAP_PROP_FPS)]
    require((w,h)==((960,540) if preview else (1080,1920) if short else (1280,720)) and fps==30,'Unexpected dimensions/fps')
    prev = None
    run = longest = count = 0
    while True:
        ok, image = video.read()
        if not ok:
            break
        small = cv2.cvtColor(cv2.resize(image,(270,480) if short else (480,270),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)
        crop = small[58:360,0:212] if short else small[24:244,24:456]
        if prev is not None:
            run = run+1 if np.mean(cv2.absdiff(prev,crop)>12)<.001 else 0
            longest = max(longest,run)
        count += 1
        prev = crop
    video.release()
    clipped = int(np.sum(np.abs(decoded)>=1))
    result = dict(width=w,height=h,fps=fps,frames=count,layout_frames=len(rows),lufs=loudness,dBTP=peak,
                  clipped_samples=clipped,sample_rate=rate,decoded_lag_samples=offsets,schedule_error_samples=0,
                  max_static_sec=round((longest+1)/fps,4),end_luma=int(np.max(prev)),bytes=path.stat().st_size)
    gates = dict(duration=count==360,motion=result['max_static_sec']<=.25,fade=result['end_luma']<=3,
                 sync=not any(offsets),volume=abs(loudness+14)<=.6,peak=peak<=-1 and not clipped,
                 size=not preview or result['bytes']<4000000)
    result.update(gates=gates,passed=all(gates.values()))
    path.with_suffix('.qa.json').write_text(json.dumps(result,indent=2),encoding='utf8')
    print(result)
    require(result['passed'],'REJECT')
    print('PASS',path)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('format',choices=[*NAMES,'preview'])
    args=parser.parse_args()
    preview=args.format=='preview'
    name='susemi-red-signature-discord-preview' if preview else NAMES[args.format]
    check(args.out/(name+'.mp4'),'wide' if preview else args.format,preview)
