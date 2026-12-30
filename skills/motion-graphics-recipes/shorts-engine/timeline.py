import argparse, json, re
from pathlib import Path
from voice import save

def clean(text):
    return re.sub(r'[^가-힣A-Za-z0-9]', '', text)

def align(out):
    data = json.loads((out/'script.json').read_text(encoding='utf8'))
    raw = json.loads((out/'whisper.json').read_text(encoding='utf8'))
    scenes = data['scenes']
    target = [word for scene in scenes for word in scene['voice'].split()]
    stamps = []
    for w in raw:
        n = len(clean(w['text']))
        stamps.extend(w['start'] + (w['end']-w['start'])*k/n for k in range(n))
    if clean(''.join(target)) != clean(''.join(w['text'] for w in raw)):
        raise ValueError('Transcript mismatch: review whisper.json against the voice before continuing')
    words = []
    pos = 0
    for i,scene in enumerate(scenes):
        tokens = scene['voice'].split()
        accents = scene.get('accents',[max(1,len(tokens)-2)])
        for j,text in enumerate(tokens):
            start = stamps[pos]
            frame = round(start*30) if words else 0
            if words and frame <= words[-1]['frame']:
                raise ValueError('Overlapping caption at '+text)
            if j == 0:
                scene['frame'] = frame
            words.append(dict(text=text.rstrip('.,'),start=start,frame=frame,scene=i,accent=j in accents))
            pos += len(clean(text))
    data['words'] = words
    if words[-1]['frame'] >= data['frames']:
        raise ValueError('Word beyond audio')
    save(out/'word_timestamps.json',data)
    print(len(words),[s['frame'] for s in scenes])

if __name__ == '__main__':
    p = argparse.ArgumentParser(description='Align script to Whisper, preserving original typography')
    p.add_argument('out', type=Path)
    align(p.parse_args().out)
