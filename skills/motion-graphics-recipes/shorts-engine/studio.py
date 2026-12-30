import argparse
import os
from pathlib import Path
import subprocess
import sys

HERE = Path(__file__).resolve().parent
RUNTIME = Path.home() / 'tools' / 'video-studio-v2'


def main():
    parser = argparse.ArgumentParser(description='Voice-first vertical short + preview and QA')
    parser.add_argument('mode', choices=['demo', 'make'], help='demo uses only the fixed public script')
    parser.add_argument('out', type=Path, help='dedicated output directory; generated files are replaced')
    parser.add_argument('--script', type=Path)
    parser.add_argument('--width', choices=['1080', '1440'], default='1080')
    audio = parser.add_mutually_exclusive_group()
    audio.add_argument('--local', type=Path, help='local audio, no TTS call')
    audio.add_argument('--edge', action='store_true', help='allow Edge TTS to receive the narration text')
    args = parser.parse_args()
    if args.mode == 'demo' and args.script:
        parser.error('use make for custom scripts')
    if args.mode == 'make' and (not args.script or not (args.local or args.edge)):
        parser.error('make requires --script and either --local or --edge')
    out = args.out.resolve()
    if out == HERE or HERE in out.parents:
        parser.error('write outside the installed engine')
    env = dict(os.environ, PYTHONDONTWRITEBYTECODE='1', PYTHONUTF8='1',
               OMP_NUM_THREADS='2', OPENBLAS_NUM_THREADS='1', HF_HUB_OFFLINE='1',
               PYTHONPATH=os.pathsep.join(str(RUNTIME/p) for p in ['py', 'py-edge']))

    def run(*cmd):
        subprocess.run(cmd, env=env, check=True)

    voice = ['--local', args.local] if args.local else ['--edge']
    run(sys.executable, HERE/'voice.py', out, '--script', args.script or HERE/'demo.json', *voice)
    run(sys.executable, HERE/'timeline.py', out)
    run(sys.executable, HERE/'mix.py', out, '--lemo', RUNTIME)
    run('node', HERE/'render.mjs', out, args.width)
    film = out/('demo-short-' + args.width + 'x' + str(int(args.width)*16//9) + '.mp4')
    preview = out/'demo-short-discord-preview.mp4'
    run(sys.executable, HERE/'qa_gate.py', film, '--sheet', out/'demo-short-qa-sheet.jpg')
    run('ffmpeg', '-v', 'error', '-y', '-threads', '2', '-i', film, '-vf',
        'scale=720:1280:flags=lanczos', '-c:v', 'libx264', '-threads', '2',
        '-preset', 'veryfast', '-crf', '21', '-c:a', 'copy', '-movflags', '+faststart', preview)
    run(sys.executable, HERE/'qa_gate.py', preview, '--scaled-from', film, '--sheet', out/'preview.jpg')
    print('PASS', film, preview)


if __name__ == '__main__':
    main()
