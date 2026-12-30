import argparse, json, re, subprocess
from pathlib import Path
import cv2
import numpy as np
from scipy.io import wavfile
from scipy.signal import correlate, butter, sosfilt
from fontTools.ttLib import TTFont
from voice import HERE, save

cv2.setNumThreads(1)

def require(ok, reason):
    if not ok:
        raise ValueError(reason)

def read_json(path):
    return json.loads(path.read_text(encoding='utf8'))

def layout(rows,data):
    require(len(rows)==data['frames'],'Missing layout rows')
    bounds=[]
    for frame,row in enumerate(rows):
        word=next(w for w in reversed(data['words']) if w['frame']<=frame)
        require((row['frame'],row['i'],row['word'])==(frame,word['scene'],word['text']),'Caption/cut mismatch')
        names={b[0] for b in row['bounds']}
        require({'caption','title0','title1','progress','card','file','code','mascot'}<=names,'Missing box')
        for name,x,y,right,bottom in row['bounds']:
            pad=4 if name=='caption' else 0
            x,y,right,bottom=x-pad,y-pad,right+pad,bottom+pad+(3 if name=='caption' else 0)
            require(0<=x<right<=850 and 230<=y<bottom<=1440,f'Unsafe {name} frame {frame}: {x,y,right,bottom}')
            bounds.append([x,y,right,bottom])
    return [min(b[0] for b in bounds),min(b[1] for b in bounds),max(b[2] for b in bounds),max(b[3] for b in bounds)]

def sync(cues,data):
    expected=sorted({s['frame'] for s in data['scenes']}|{w['frame'] for w in data['words'] if w['accent']})
    require([c['frame'] for c in cues]==expected,'Missing SFX')
    require(all(c['sample']==c['frame']*1600 for c in cues),'Sample offset')

def measure_audio(path,seconds,cues):
    cmd=['ffmpeg','-hide_banner','-threads','2','-i',path,'-vn']
    def stats(file):
        s=subprocess.run(['ffmpeg','-hide_banner','-i',file,'-vn','-af','silencedetect=n=-45dB:d=0.15,loudnorm=I=-14:TP=-1:print_format=json','-f','null','-'],stderr=subprocess.PIPE,check=True).stderr.decode(errors='replace')
        values=json.loads(s[s.rindex('{'):s.rindex('}')+1])
        return float(values['input_i']),float(values['input_tp']),round(100*sum(map(float,re.findall(r'silence_duration: ([\d.]+)',s)))/seconds,3)
    lufs,tp,silence=stats(path)
    _,_,voice_silence=stats(path.parent/'voice.wav')
    pcm=np.frombuffer(subprocess.check_output(cmd+['-ac','1','-ar','48000','-f','f32le','-']),dtype='<f4')
    rate,fx=wavfile.read(path.parent/'effects.wav')
    require(rate==48000 and abs(len(pcm)-seconds*48000)<1600,'A/V length mismatch')
    hp=butter(3,420,btype='highpass',fs=rate,output='sos')
    sound,ref=[sosfilt(hp,x) for x in (pcm,fx)]
    offsets=[]
    for c in cues:
        a=c['sample']; b=a+min(c['length'],14400)
        left=max(0,a-480)
        clip=ref[a:b]
        require(np.max(np.abs(clip))>.001,'Empty cue')
        cross=correlate(sound[left:b+480],clip,mode='valid')
        offsets.append(int(np.argmax(cross))+left-a)
    return dict(lufs=lufs,dBTP=tp,silence_pct=silence,voice_silence_pct=voice_silence,decoded_lag_samples=offsets)

def video_frames(path,data,sheet):
    cap=cv2.VideoCapture(str(path),cv2.CAP_FFMPEG,[cv2.CAP_PROP_N_THREADS,2])
    fps=cap.get(cv2.CAP_PROP_FPS)
    w,h=[int(cap.get(k)) for k in (cv2.CAP_PROP_FRAME_WIDTH,cv2.CAP_PROP_FRAME_HEIGHT)]
    require(fps==30 and w*16==h*9 and w in (720,1080,1440),'Bad video format')
    count=run=longest=0
    previous=None
    images=[]
    starts=[s['frame'] for s in data['scenes']]+[data['frames']]
    picks={int(a+(b-a)*fraction) for a,b in zip(starts,starts[1:]) for fraction in (.21,.73)}
    while True:
        ok,img=cap.read()
        if not ok: break
        if count in picks:
            images.append(cv2.resize(img,(252,448),interpolation=cv2.INTER_AREA))
        small=cv2.cvtColor(cv2.resize(img,(270,480),interpolation=cv2.INTER_AREA),cv2.COLOR_BGR2GRAY)[90:354,16:210]
        if previous is not None:
            changed=np.mean(cv2.absdiff(small,previous)>12)
            run=run+1 if changed<.001 else 0
            longest=max(longest,run)
        previous=small
        count+=1
    cap.release()
    require(count==data['frames'],'Wrong decoded frame count')
    if sheet:
        cols=min(4,len(images))
        images += [np.zeros_like(images[0])]*(-len(images)%cols)
        require(cv2.imwrite(str(sheet),np.vstack([np.hstack(images[i:i+cols]) for i in range(0,len(images),cols)]),[cv2.IMWRITE_JPEG_QUALITY,91]),'Sheet write')
        require(sheet.stat().st_size<1500000,'Sheet size')
    return dict(width=w,height=h,fps=fps,frames=count,max_static_sec=round((longest+1)/fps,4))

def check(path,sheet,source):
    out=path.parent
    data=read_json(out/'word_timestamps.json')
    cues=read_json(out/'cues.json')
    sync(cues,data)
    rows=read_json((source or path).with_suffix('.layout.json'))
    safe=layout(rows,data)
    cmap=TTFont(HERE/'fonts'/'Pretendard-ExtraBold.woff2').getBestCmap()
    korean=set(re.findall('[가-힣]',json.dumps(data,ensure_ascii=False)+'코딩수세미'))
    require(all(ord(c) in cmap for c in korean),'Missing Korean glyph')
    result=video_frames(path,data,sheet)
    sec=data['frames']/30
    result.update(measure_audio(path,sec,cues))
    result.update(seconds=sec,safe=safe,safe_frames=len(rows),sfx=len(cues),schedule_error_samples=0,korean_glyphs=len(korean),bytes=path.stat().st_size)
    gates={'motion':result['max_static_sec']<=.8,'volume':abs(result['lufs']+14)<=.8,'peak':result['dBTP']<=-1,'preview':not source or result['bytes']<7500000,'sync':max(map(abs,result['decoded_lag_samples']))<=48}
    result['gates']=gates
    result['pass']=all(gates.values())
    save(path.with_suffix('.qa.json'),result)
    print(result)
    require(result['pass'],'QA rejected render')

if __name__=='__main__':
    p=argparse.ArgumentParser(description='Check decoded MP4, cross-correlate audio and verify render geometry')
    p.add_argument('mp4',type=Path)
    p.add_argument('--sheet',type=Path)
    p.add_argument('--scaled-from',type=Path)
    args=p.parse_args()
    if args.mp4.is_dir():
        args.mp4 = args.mp4/'demo-short-1080x1920.mp4'
    check(args.mp4,args.sheet,args.scaled_from)
