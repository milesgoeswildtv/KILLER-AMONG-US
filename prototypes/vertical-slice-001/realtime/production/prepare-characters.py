"""Derive matted roster previews directly from the approved source ZIP."""
import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import binary_propagation

ROOT = Path(__file__).resolve().parents[2]
ORDER = ('occultist', 'queenpin', 'hellbunny', 'raven', 'wildcard', 'opportunist',
         'remnant', 'toxicologist', 'delinquent', 'ghost', 'firestarter', 'disruptor')

def matte(source):
    if source.mode == 'RGBA':
        return source
    rgb = np.asarray(source.convert('RGB')).astype(np.float32)
    low, high = rgb.min(axis=2), rgb.max(axis=2)
    allowed = (low >= 226) & (high - low <= 14)
    border = np.zeros_like(allowed)
    border[0] = border[-1] = True
    border[:,0] = border[:,-1] = True
    background = binary_propagation(border & allowed, mask=allowed)
    opacity = np.where(background, np.clip((249-low)/27, 0, 1), 1)
    unmatte = np.clip((rgb - 255 * (1-opacity[...,None])) / np.maximum(.01, opacity[...,None]), 0, 255)
    return Image.fromarray(np.dstack((unmatte, opacity*255)).astype(np.uint8), 'RGBA')

def derive(archive, output):
    output.mkdir(parents=True, exist_ok=True)
    with ZipFile(archive) as source:
        for index, character in enumerate(ORDER, 1):
            for role in ('survivor', 'killer'):
                prefix=f'{index:02}_{character.upper()}/{index:02}_{character.upper()}_{role.upper()}.'
                matches=[name for name in source.namelist() if name.startswith(prefix)]
                if len(matches)!=1:
                    raise ValueError(f'Expected one approved master for {character} {role}')
                with Image.open(BytesIO(source.read(matches[0]))) as image:
                    result=matte(ImageOps.exif_transpose(image))
                if not result.getbbox():
                    raise ValueError(f'Empty art for {character} {role}')
                content=result.crop(result.getbbox())
                for suffix,width,height in (('',768,1056),('-thumb',256,352)):
                    drawing=ImageOps.contain(content,(width*24//25,height*24//25),Image.Resampling.LANCZOS)
                    canvas=Image.new('RGBA',(width,height))
                    canvas.alpha_composite(drawing,((width-drawing.width)//2,height-drawing.height-height//50))
                    canvas.save(output/f'{character}-{role}{suffix}.webp',quality=90,method=6,exact=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive',type=Path)
    args=parser.parse_args()
    derive(args.archive,ROOT/'public/assets/archetypes')
