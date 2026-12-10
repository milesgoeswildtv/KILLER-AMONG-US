"""Encode the real Chromium screencast and recorded gameplay audio for phones."""
import json
import subprocess
import sys
from pathlib import Path

folder=Path(sys.argv[1]) if len(sys.argv)>1 else Path('/tmp/lockdown-v02-capture')
output=Path(sys.argv[2]) if len(sys.argv)>2 else Path('evidence/v0.2/gameplay-trailer.mp4')
data=json.loads((folder/'timing.json').read_text())
if data['errors']:
    raise SystemExit(data['errors'])
frames=data['frames']
first=frames[0]['t']
last=frames[-1]['t']+.12
manifest=['ffconcat version 1.0']
for i,frame in enumerate(frames):
    end=frames[i+1]['t'] if i+1<len(frames) else last
    manifest.extend([f"file '{folder/'frames'/frame['name']}'",'option framerate 1000',f'duration {max(.001,end-frame["t"]):.6f}'])
manifest.extend([f"file '{folder/'frames'/frames[-1]['name']}'",'option framerate 1000'])
frames_list=folder/'frames.ffconcat'
frames_list.write_text('\n'.join(manifest)+'\n')
audio_start=float((folder/'audio-start.txt').read_text())
metadata=[';FFMETADATA1','title=LØCKDØWN v0.2 — Gameplay trailer']
for i,beat in enumerate(data['beats']):
    end=data['beats'][i+1]['t'] if i+1<len(data['beats']) else last
    metadata.extend(['[CHAPTER]','TIMEBASE=1/1000',f'START={max(0,round((beat["t"]-first)*1000))}',
                     f'END={min(round((last-first)*1000),round((end-first)*1000))}',f'title={beat["text"]}'])
chapters=folder/'chapters.ffmetadata'
chapters.write_text('\n'.join(metadata)+'\n')
output.parent.mkdir(parents=True,exist_ok=True)
subprocess.run([
    'ffmpeg','-v','error','-y','-f','concat','-safe','0','-i',str(frames_list),
    '-ss',f'{max(0,first-audio_start):.6f}','-i',str(folder/'gameplay-audio.webm'),
    '-i',str(chapters),'-map','0:v:0','-map','1:a:0','-map_metadata','2','-map_chapters','2',
    '-filter_threads','2','-vf','fps=30,format=yuv420p','-af','apad','-t',f'{last-first:.6f}',
    '-c:v','libx264','-threads','2','-preset','fast','-crf','20','-profile:v','main','-level','3.1',
    '-c:a','aac','-b:a','96k','-ar','48000','-movflags','+faststart',str(output),
],check=True)
