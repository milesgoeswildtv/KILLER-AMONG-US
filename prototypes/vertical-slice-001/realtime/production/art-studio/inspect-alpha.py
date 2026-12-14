"""Create contact sheets for source, alpha and four composite backgrounds."""
from argparse import ArgumentParser
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from PIL import Image, ImageDraw, ImageOps

parser=ArgumentParser(description=__doc__)
parser.add_argument('archive',type=Path)
parser.add_argument('transparent',type=Path)
parser.add_argument('output',type=Path)
args=parser.parse_args()
args.output.mkdir(parents=True,exist_ok=True)

backgrounds=('black','white','#808080','#15191a')
captions=('Approved source','Alpha','Black','White','Mid gray','Game HUD')
cell_width,cell_height=144,204

def fit(image):
    return ImageOps.contain(image,(cell_width-8,cell_height-12),Image.Resampling.LANCZOS)

with ZipFile(args.archive) as archive:
    entries=sorted(x for x in archive.namelist() if not x.startswith('__MACOSX') and Path(x).suffix.lower() in {'.png','.jpg','.jpeg'})
    if len(entries)!=24:
        raise ValueError('Expected 24 approved source images')
    for index in range(0,len(entries),4):
        page=Image.new('RGB',(cell_width*6,34+(cell_height+20)*4),'#242425')
        draw=ImageDraw.Draw(page)
        for column,caption in enumerate(captions):
            draw.text((column*cell_width+6,12),caption,fill='#e6d5b6')
        for row,name in enumerate(entries[index:index+4]):
            identity=Path(name).stem.split('_',1)[1].lower().replace('_','-')
            with Image.open(BytesIO(archive.read(name))) as raw:
                source=ImageOps.exif_transpose(raw).convert('RGBA')
            matte=Image.open(args.transparent/(identity+'.png')).convert('RGBA')
            y=34+row*(cell_height+20)
            for column,background in enumerate(('white','#000000',*backgrounds)):
                x=column*cell_width
                panel=Image.new('RGBA',(cell_width,cell_height),background)
                subject=fit(source if column==0 else matte.getchannel('A').convert('RGBA') if column==1 else matte)
                panel.alpha_composite(subject,((cell_width-subject.width)//2,(cell_height-subject.height)//2))
                page.paste(panel.convert('RGB'),(x,y))
            draw.text((5,y+cell_height+4),identity,fill='#e6d5b6')
        page.save(args.output/f'alpha-review-{index//4+1:02d}.jpg',quality=92)
