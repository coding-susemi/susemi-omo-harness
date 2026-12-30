import argparse, hashlib, json, shutil, subprocess, wave
from pathlib import Path

HERE = Path(__file__).resolve().parent

def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf8')

def main():
    p = argparse.ArgumentParser(description='Korean voice first: approved Edge script or local narration')
    p.add_argument('out', type=Path)
    p.add_argument('--script', type=Path, default=HERE/'demo.json')
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument('--edge', action='store_true', help='Send script text only to Edge TTS')
    group.add_argument('--local', type=Path)
    p.add_argument('--voice', default='ko-KR-SunHiNeural')
    p.add_argument('--model', default='small')
    args = p.parse_args()
    out = args.out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    scenes = json.loads(args.script.read_text(encoding='utf8'))
    script = ' '.join(s['voice'] for s in scenes)
    src = args.local
    if args.edge:
        name = hashlib.sha256((args.voice+'+15%'+script).encode()).hexdigest()[:16]
        src = out/(name+'.mp3')
        if not src.exists():
            text = out/(name+'.txt')
            text.write_text(script, encoding='utf8')
            part = out/(name+'.tmp.mp3')
            subprocess.run([shutil.which('gflow') or 'gflow', 'voice','tts','--provider','edge','--voice',args.voice,'--rate=+15%','--text-file',text,'--out-file',part], check=True,timeout=60)
            part.rename(src)
    wav = out/'voice.wav'
    ff = ['ffmpeg','-v','error','-y','-threads','2','-i']
    subprocess.run(ff+[src,'-ar','48000','-ac','1',out/'raw.wav'],check=True)
    trim = 'silenceremove=start_periods=1:start_duration=0.01:start_threshold=-48dB:start_silence=0.02:stop_periods=-1:stop_duration=0.08:stop_threshold=-48dB:stop_silence=0.045:window=0.01'
    subprocess.run(ff+[out/'raw.wav','-af',trim,wav],check=True)
    with wave.open(str(wav)) as f:
        frames = (f.getnframes()+1599)//1600 + 4
    print('frames:',frames,flush=True)
    from faster_whisper import WhisperModel
    model = WhisperModel(args.model, device='cpu', compute_type='int8',cpu_threads=2,local_files_only=True)
    segments,_ = model.transcribe(str(wav),language='ko',word_timestamps=True,initial_prompt=script,temperature=0)
    raw = [dict(text=w.word.strip(), start=w.start,end=w.end) for seg in segments for w in seg.words]
    save(out/'whisper.json',raw)
    print(raw)
    save(out/'script.json',dict(frames=frames,scenes=scenes))

if __name__ == '__main__':
    main()
