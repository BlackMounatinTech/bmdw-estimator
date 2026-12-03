"""Generate a neural Story recording locally from an exact saved Notes snapshot.

Optional workstation dependencies: kokoro-onnx, soundfile, numpy and FFmpeg.
Models are local arguments and are never bundled with the Render app.
This command does not change Notes or upload anything.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True,
        separators=(',', ':')).encode()).hexdigest()


def integer_words(number):
    small = ['zero','one','two','three','four','five','six','seven','eight','nine',
             'ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen',
             'seventeen','eighteen','nineteen']
    tens = ['', '', 'twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety']
    if number < 20:return small[number]
    if number < 100:return tens[number//10] + (' '+small[number%10] if number%10 else '')
    for scale, word in [(1000000000,'billion'),(1000000,'million'),(1000,'thousand'),(100,'hundred')]:
        if number >= scale:
            return integer_words(number//scale)+' '+word+(' '+integer_words(number%scale) if number%scale else '')


def speech_text(text):
    def money(match):
        whole, _, fraction = match[2].replace(',','').partition('.')
        result=integer_words(int(whole))
        if fraction and int(fraction):result+=' point '+' '.join(integer_words(int(n)) for n in fraction)
        if match[3]:result+=' '+match[3].strip()
        return result+(' U.S. dollars' if match[1] else ' dollars')
    text=re.sub(r'(US)?\$([\d,]+(?:\.\d+)?)(\s+(?:million|billion))?',money,text)
    for before,after in [('December 1, 2026','December first, twenty twenty-six'),
        ('January 31','January thirty-first'),('April 5','April fifth'),
        ('2026','twenty twenty-six'),('2027','twenty twenty-seven'),('2028','twenty twenty-eight'),
        ('10×','ten times'),('C63 S','C sixty-three S'),('CRM','C R M'),
        ('EBITDA','E B I T D A'),('M&A','M and A'),('QA','Q A'),('USD','U.S. dollars')]:
        text=text.replace(before,after)
    return text


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for flag in ['snapshot','model','voices','output','ffmpeg']:parser.add_argument('--'+flag,type=Path,required=True)
    parser.add_argument('--voice',default='am_michael')
    args=parser.parse_args()
    import numpy as np
    import soundfile as sf
    from kokoro_onnx import Kokoro
    saved=json.loads(args.snapshot.read_text());content=saved['content']
    source=[content['title'],content['context'],*content['paragraphs']]
    speech=[speech_text(p) for p in source if p.strip()]
    settings={'voice':args.voice,'speed':0.97,'sample_rate':24000,'paragraph_pause':0.55}
    cache=args.output.parent/('segments-'+fingerprint({'speech':speech,**settings})[:16]);cache.mkdir(parents=True,exist_ok=True)
    model=Kokoro(str(args.model),str(args.voices));combined=[];sr=24000
    for index,paragraph in enumerate(speech):
        path=cache/f'{index:03}.wav'
        if path.exists():samples,rate=sf.read(path,dtype='float32')
        else:
            samples,rate=model.create(paragraph,voice=args.voice,speed=settings['speed'],lang='en-us',sentence_pause=0.3)
            sf.write(path,samples,rate,subtype='PCM_16')
        if rate!=sr or not len(samples) or not np.isfinite(samples).all():raise RuntimeError('Invalid generated audio')
        combined.extend([samples,np.zeros(int(sr*settings['paragraph_pause']),dtype='float32')])
        print(f'Narrated segment {index+1}/{len(speech)}: {len(samples)/sr:.1f}s',flush=True)
    audio=np.concatenate(combined);wav=cache/'complete.wav';sf.write(wav,audio,sr,subtype='PCM_16')
    duration=len(audio)/sr
    if duration<300 or duration>1800:raise RuntimeError('Unexpected Story length; refusing output')
    subprocess.run([str(args.ffmpeg),'-hide_banner','-loglevel','error','-y','-i',str(wav),
        '-af','loudnorm=I=-18:LRA=7:TP=-1.5','-ar','24000','-ac','1','-c:a','aac',
        '-b:a','96000' if duration<750 else '80000','-movflags','+faststart',str(args.output)],check=True)
    if args.output.stat().st_size>9*1024*1024:raise RuntimeError('Recording exceeds safe import size')
    manifest={'engine':'Kokoro neural','voice':args.voice,'source_revision':saved['revision'],
        'content_sha256':fingerprint(content),'audio_sha256':hashlib.sha256(args.output.read_bytes()).hexdigest(),
        'paragraphs':len(content['paragraphs']),'segments':len(speech),'duration_seconds':round(duration,3),
        'bytes':args.output.stat().st_size,**settings}
    args.output.with_suffix('.json').write_text(json.dumps(manifest,indent=2)+'\n')
    print(json.dumps(manifest),flush=True)


if __name__=='__main__':main()
