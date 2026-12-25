"""Derive matted roster previews directly from the approved source ZIP."""
import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import binary_dilation, binary_propagation, distance_transform_edt, label

ROOT = Path(__file__).resolve().parents[2]
ORDER = ('occultist', 'queenpin', 'hellbunny', 'raven', 'wildcard', 'opportunist',
         'remnant', 'toxicologist', 'delinquent', 'ghost', 'firestarter', 'disruptor')

# Inspected backdrop gaps inside the approved JPEG silhouettes. Coordinates are
# normalized to the oriented master and select only the enclosed neutral component.
BACKGROUND_GAPS = {
    ('occultist', 'killer'): ((.6377, .4082),),
    ('occultist', 'survivor'): ((.3789, .3301), (.3682, .3587), (.6465, .4154), (.3184, .4473), (.3037, .5221)),
    ('hellbunny', 'killer'): ((.6510, .2880), (.2836, .3115), (.3011, .5773), (.6750, .5829), (.30847, .29420)),
    ('hellbunny', 'survivor'): ((.60497, .09807),),
    ('raven', 'killer'): ((.6547, .4233), (.3287, .4675), (.32597, .30041), (.61786, .12362),
                         (.38398, .08564), (.41621, .05110), (.32873, .22997), (.33794, .21478)),
    ('raven', 'survivor'): ((.33149, .14157), (.38122, .06077), (.59300, .12155), (.35912, .10635),
                           (.34162, .11395), (.59669, .10428), (.37017, .08218), (.41068, .03246)),
    ('wildcard', 'killer'): ((.3779, .4427),),
    ('toxicologist', 'killer'): ((.3611, .4128), (.3611, .5176), (.3455, .5124), (.33160, .19010), (.68576, .15625)),
    ('toxicologist', 'survivor'): ((.3889, .4023), (.35503, .18294)),
    ('delinquent', 'killer'): ((.6823, .4669),),
    ('firestarter', 'survivor'): ((.29557, .33594),),
    ('disruptor', 'killer'): ((.6326, .4233), (.6344, .4972), (.38122, .12845), (.56169, .07942)),
    ('disruptor', 'survivor'): ((.6252, .4620), (.3425, .4613), (.3140, .5200), (.6363, .5228)),
}


def matte(source, gaps=()):
    if 'A' in source.getbands() or 'transparency' in source.info:
        rgba = source.convert('RGBA')
        if rgba.getextrema()[3][0] < 255:
            return rgba
    rgb = np.asarray(source.convert('RGB'), dtype=np.float32)
    perimeter = np.concatenate((rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]))
    backdrop = np.median(perimeter, axis=0)
    if backdrop.min() < 235 or np.ptp(backdrop) > 10:
        raise ValueError('Source requires an approved alpha mask or a neutral studio backdrop')
    separation = np.linalg.norm(rgb - backdrop, axis=2)
    allowed = (separation <= 43) & (np.ptp(rgb, axis=2) <= 18)
    border = np.zeros_like(allowed)
    border[0] = border[-1] = True
    border[:, 0] = border[:, -1] = True
    background = binary_propagation(border & allowed, mask=allowed)
    if gaps:
        components, _ = label(allowed & ~background)
        chosen = set()
        for x, y in gaps:
            component = components[round(y*source.height), round(x*source.width)]
            if component == 0:
                raise ValueError(f'Approved backdrop gap did not match source at {x}, {y}')
            chosen.add(component)
        background |= np.isin(components, tuple(chosen))
    # Refine only the exterior boundary. White features enclosed by the subject stay opaque.
    band = binary_dilation(background, iterations=3) & ~background
    foreground = ~(background | band)
    opaque = np.ones(rgb.shape[:2], dtype=np.float32)
    opaque[background] = 0
    _, nearest = distance_transform_edt(~foreground, return_indices=True)
    y, x = np.where(band)
    original = rgb[y, x]
    reference = rgb[nearest[0, y, x], nearest[1, y, x]]
    delta = reference - backdrop
    contrast = np.einsum('ij,ij->i', delta, delta)
    estimated = np.clip(np.einsum('ij,ij->i', original-backdrop, delta) / np.maximum(contrast, 1), 0, 1)
    residual = np.linalg.norm(original - (backdrop + delta * estimated[:, None]), axis=1)
    # Preserve bright garments and original saturated details unless they look like a mixed matte.
    repair = (contrast > 1800) & (residual < 24) & (separation[y, x] < 121)
    y, x, original, estimated = y[repair], x[repair], original[repair], estimated[repair]
    opaque[y, x] = estimated
    rgb[y, x] = np.clip((original - backdrop * (1 - estimated[:, None])) / np.maximum(.05, estimated[:, None]), 0, 255)
    rgb[background] = 0
    return Image.fromarray(np.dstack((rgb, np.rint(opaque*255))).astype(np.uint8), 'RGBA')

def derive(archive, output, png_output=None, include=None):
    output.mkdir(parents=True, exist_ok=True)
    if png_output:
        png_output.mkdir(parents=True, exist_ok=True)
    with ZipFile(archive) as source:
        for index, character in enumerate(ORDER, 1):
            for role in ('survivor', 'killer'):
                if include and f'{character}-{role}' not in include:
                    continue
                prefix=f'{index:02}_{character.upper()}/{index:02}_{character.upper()}_{role.upper()}.'
                matches=[name for name in source.namelist() if name.startswith(prefix)]
                if len(matches)!=1:
                    raise ValueError(f'Expected one approved master for {character} {role}')
                with Image.open(BytesIO(source.read(matches[0]))) as image:
                    result=matte(ImageOps.exif_transpose(image),BACKGROUND_GAPS.get((character,role),()))
                if not result.getbbox():
                    raise ValueError(f'Empty art for {character} {role}')
                if png_output:
                    result.save(png_output/f'{character}-{role}.png', optimize=True)
                content=result.crop(result.getbbox())
                for suffix,width,height in (('',768,1056),('-thumb',256,352)):
                    drawing=ImageOps.contain(content,(width*24//25,height*24//25),Image.Resampling.LANCZOS)
                    canvas=Image.new('RGBA',(width,height))
                    canvas.alpha_composite(drawing,((width-drawing.width)//2,height-drawing.height-height//50))
                    canvas.save(output/f'{character}-{role}{suffix}.webp',quality=90,method=6,exact=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive',type=Path)
    parser.add_argument('--output', type=Path, default=ROOT/'public/assets/archetypes')
    parser.add_argument('--png-output', type=Path, help='Optional full-size transparent derivatives')
    parser.add_argument('--only', action='append', choices=[f'{name}-{role}' for name in ORDER for role in ('survivor','killer')])
    args=parser.parse_args()
    derive(args.archive,args.output,args.png_output,args.only)
