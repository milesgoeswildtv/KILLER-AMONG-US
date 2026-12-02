"""Share identical atlas files across GLBs and encode data maps losslessly."""
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import struct
import sys

from PIL import Image


def webp(contents):
    with Image.open(BytesIO(contents)) as image:
        encoded = BytesIO()
        image.save(encoded, 'WEBP', lossless=True, method=6)
    return encoded.getvalue()


def pack(model):
    binary = model.read_bytes()
    length = struct.unpack_from('<I', binary, 12)[0]
    document = json.loads(binary[20:20 + length])
    raw = binary[28 + length:]
    views = document['bufferViews']
    original_size = len(binary)
    image_views = set()
    webp_textures = set()
    for index, image in enumerate(document['images']):
        if 'bufferView' not in image:
            continue
        view_id = image.pop('bufferView')
        image_views.add(view_id)
        view = views[view_id]
        offset = view.get('byteOffset', 0)
        data = raw[offset:offset + view['byteLength']]
        mime = image['mimeType']
        extension = 'jpg' if mime == 'image/jpeg' else 'png'
        if mime == 'image/png':
            packed = webp(data)
            if len(packed) < len(data):
                data, extension = packed, 'webp'
                image['mimeType'] = 'image/webp'
                webp_textures.add(index)
        filename = f'atlas-{sha256(data).hexdigest()[:20]}.{extension}'
        image['uri'] = filename
        (model.parent / filename).write_bytes(data)
    if not image_views:
        return
    for texture in document['textures']:
        if texture.get('source') in webp_textures:
            texture.setdefault('extensions', {})['EXT_texture_webp'] = {'source': texture.pop('source')}
    if webp_textures:
        for field in ('extensionsUsed', 'extensionsRequired'):
            if 'EXT_texture_webp' not in document.get(field, []):
                document.setdefault(field, []).append('EXT_texture_webp')

    rebuilt = bytearray()
    kept = []
    references = {}
    for index, view in enumerate(views):
        if index in image_views:
            continue
        offset = view.get('byteOffset', 0)
        data = raw[offset:offset + view['byteLength']]
        rebuilt.extend(b'\x00' * (-len(rebuilt) % 4))
        view['byteOffset'] = len(rebuilt)
        rebuilt.extend(data)
        references[index] = len(kept)
        kept.append(view)
    for accessor in document['accessors']:
        if 'bufferView' in accessor:
            accessor['bufferView'] = references[accessor['bufferView']]
        if 'sparse' in accessor:
            for segment in accessor['sparse'].values():
                if isinstance(segment, dict):
                    segment['bufferView'] = references[segment['bufferView']]
    document['bufferViews'] = kept
    rebuilt.extend(b'\x00' * (-len(rebuilt) % 4))
    document['buffers'][0]['byteLength'] = len(rebuilt)
    metadata = json.dumps(document, separators=(',', ':'), ensure_ascii=False).encode()
    metadata += b' ' * (-len(metadata) % 4)
    total = 28 + len(metadata) + len(rebuilt)
    header = struct.pack('<4sIII4s', b'glTF', 2, total, len(metadata), b'JSON')
    model.write_bytes(header + metadata + struct.pack('<I4s', len(rebuilt), b'BIN\0') + rebuilt)
    print(f'{model.name}: {original_size:,} -> {total:,} bytes, shared atlases separate')


for source in sys.argv[1:]:
    pack(Path(source))
