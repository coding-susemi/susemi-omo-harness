import argparse, json, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.io import wavfile
from voice import save

SR = 48000

def keyboard_percussion_bed(n):
    bus = np.zeros(n)
    rng = np.random.default_rng(81)
    for k,a in enumerate(range(0,n,12000)):
        t = np.arange(min(n-a,36000))/SR
        chord = [(50,57,64,65),(46,53,60,62),(48,55,59,64),(45,52,60,67)][k//8%4]
        x = np.zeros_like(t)
        if k%8 in (0,3,6):
            for m in chord:
                f = 440*2**((m-69)/12)
                x += .053*np.sin(2*np.pi*f*t)*np.exp(-5*t)
        if k%4==0:
            x += .16*np.sin(2*np.pi*(58*t+.8*(1-np.exp(-60*t))))*np.exp(-19*t)
        if k%2:
            x += rng.normal(0,.033,len(t))*np.exp(-95*t)
        bus[a:a+len(t)] += x*np.minimum(1,t*800)*np.minimum(1,(len(t)/SR-t)*80)
    return bus

def mix(out,lemo):
    sys.path.insert(0,str(lemo/'core'/'audio'))
    import sfx
    data = json.loads((out/'word_timestamps.json').read_text(encoding='utf8'))
    rate,raw = wavfile.read(out/'voice.wav')
    n = data['frames']*1600
    if rate != SR or raw.ndim != 1 or raw.dtype != np.int16 or len(raw)>n:
        raise ValueError('Expected mono 48k PCM16 narration')
    speech = np.pad(raw.astype(float)/32768,(0,n-len(raw)))
    duck = np.full(n,10**(-16/20))
    duck[len(raw):] = np.linspace(duck[0],1,n-len(raw))
    music = keyboard_percussion_bed(n)*duck
    fx = np.zeros(n)
    cues = []
    for word in data['words']:
        i = word['scene']
        if word['frame'] == data['scenes'][i]['frame']:
            kind = ['click','whoosh','click','pop','whoosh','ding'][i%6]
        elif word['accent']:
            kind = 'pop' if i%2==0 else 'click'
        else:
            continue
        clip = getattr(sfx,kind)() * dict(pop=.13,ding=.055,whoosh=.12,click=.19)[kind]
        a = word['frame']*1600
        length = min(n-a,len(clip))
        fx[a:a+length] += clip[:length]
        cues.append(dict(frame=word['frame'],sample=a,kind=kind,length=length))
    save(out/'cues.json',cues)
    for name,x in [('effects',fx),('mix',(speech+music+fx)*.75)]:
        wavfile.write(out/(name+'.wav'),SR,x.astype('float32'))
    subprocess.run(['ffmpeg','-v','error','-y','-threads','2','-i',out/'mix.wav','-af','loudnorm=I=-14:TP=-2:LRA=7','-ar','48000',out/'master.wav'],check=True)
    print(len(cues),'cues /',n,'samples')

if __name__=='__main__':
    p = argparse.ArgumentParser(description='Mix timeline, original score, sfx and EBU master')
    p.add_argument('out', type=Path)
    p.add_argument('--lemo',type=Path,default=Path.home()/'tools'/'video-studio-v2')
    a = p.parse_args()
    mix(a.out,a.lemo)
