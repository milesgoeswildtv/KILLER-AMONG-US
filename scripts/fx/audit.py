"""Audit unpacked FTHQ packs and compile the separate, replaceable runtime library."""
import argparse
import hashlib
import json
import math
import re
import shutil
import struct
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

from PIL import Image, ImageChops

MANIFESTS = (
    'metadata/fire.json', 'metadata/effects.json', 'metadata/effects.json',
    'metadata/effects.json', 'metadata/manifest.json', 'metadata/effects.json',
    'manifest.json', 'rig_manifest.json', 'manifest.json', 'timeline.json',
    'manifest.json', 'manifest.json',
)
CATEGORIES = ('Fire', 'Atmosphere', 'Electrical', 'Destruction', 'Lighting', 'Status',
              'Objects', 'Rigs', 'Universal animations', 'Signature animations',
              'Environmental audio', 'Gameplay audio')


def glb(path):
    raw = path.read_bytes()
    magic, version, size = struct.unpack_from('<4sII', raw)
    assert (magic, version, size) == (b'glTF', 2, len(raw))
    chunks = {}
    offset = 12
    while offset < len(raw):
        length, kind = struct.unpack_from('<I4s', raw, offset)
        offset += 8
        assert length % 4 == 0 and offset + length <= len(raw) and kind not in chunks
        chunks[kind] = raw[offset:offset + length]
        offset += length
    doc = json.loads(chunks[b'JSON'])
    binary = chunks.get(b'BIN\0', b'')
    assert doc['asset']['version'] == '2.0'
    assert all('uri' not in b and b['byteLength'] <= len(binary) for b in doc.get('buffers', []))
    views = doc.get('bufferViews', [])
    for view in views:
        assert view['buffer'] == 0
        assert view.get('byteOffset', 0) + view['byteLength'] <= len(binary)
    assert all('uri' not in img and 0 <= img['bufferView'] < len(views) for img in doc.get('images', []))
    nodes = doc.get('nodes', [])
    accessors = doc.get('accessors', [])

    def accessor(index):
        a = accessors[index]
        v = views[a['bufferView']]
        width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        fmt = '<' + {5120: 'b', 5121: 'B', 5122: 'h', 5123: 'H', 5125: 'I', 5126: 'f'}[a['componentType']] * width
        span = struct.calcsize(fmt)
        origin = v.get('byteOffset', 0)
        start = a.get('byteOffset', 0)
        stride = v.get('byteStride', span)
        assert a['count'] and stride >= span and start + (a['count'] - 1) * stride + span <= v['byteLength']
        values = [struct.unpack_from(fmt, binary, origin + start + i * stride) for i in range(a['count'])]
        assert all(math.isfinite(x) for value in values for x in value)
        return values

    triangles = 0
    for mesh in doc.get('meshes', []):
        for prim in mesh['primitives']:
            positions = accessor(prim['attributes']['POSITION'])
            count = len(positions)
            if 'indices' in prim:
                indices = accessor(prim['indices'])
                assert all(0 <= i < count for (i,) in indices)
                count = len(indices)
            if prim.get('mode', 4) == 4:
                assert count % 3 == 0
                triangles += count // 3
    parents = {child: index for index, n in enumerate(nodes) for child in n.get('children', [])}
    skins = []
    for skin in doc.get('skins', []):
        joints = skin['joints']
        assert len(set(joints)) == len(joints)
        assert len(accessor(skin['inverseBindMatrices'])) == len(joints)
        skins.append({nodes[i]['name']: {
            'parent': nodes[parents[i]]['name'] if i in parents else None,
            **{k: nodes[i][k] for k in ('translation', 'rotation', 'scale', 'matrix') if k in nodes},
        } for i in joints})
    clips = {}
    for animation in doc.get('animations', []):
        ends = []
        for channel in animation['channels']:
            sampler = animation['samplers'][channel['sampler']]
            assert 0 <= channel['target']['node'] < len(nodes)
            times = [time for (time,) in accessor(sampler['input'])]
            assert times[0] >= 0 and all(t < nxt for t, nxt in zip(times, times[1:]))
            assert len(accessor(sampler['output'])) == len(times) * (3 if sampler.get('interpolation') == 'CUBICSPLINE' else 1)
            ends.append(times[-1])
        assert animation['name'] not in clips and ends
        clips[animation['name']] = max(ends)
    return {'nodes': [n.get('name') for n in nodes], 'skins': skins, 'clips': clips, 'triangles': triangles,
            'namedTransforms': {n['name']: {k: n[k] for k in ('translation', 'rotation', 'matrix') if k in n}
                                for n in nodes if n.get('name', '').startswith(('fx_', 'equipment_')) or
                                n.get('name', '').endswith('_pivot')}}


def image_info(path):
    with Image.open(path) as im:
        im.load()
        return {'size': list(im.size), 'mode': im.mode,
                'alpha': list(im.getchannel('A').getextrema()) if 'A' in im.getbands() else None}


def audio_info(path):
    output = subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'a:0',
        '-show_entries', 'stream=codec_name,channels,sample_rate,duration', '-of', 'json', str(path)])
    data, = json.loads(output)['streams']
    data['duration'] = float(data['duration'])
    assert data['duration'] > 0 and data['channels'] == 1 and int(data['sample_rate']) == 48000
    subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', str(path), '-f', 'null', '-'],
                   check=True, capture_output=True)
    return data


def compile_library(root, out):
    packs = {n: next(root.glob(f'FTHQ_FX_{n:02d}_*_v1')) for n in range(1, 13)}
    files, issues, docs = {}, [], {}
    by_hash = defaultdict(list)
    for number, pack in packs.items():
        for path in sorted(p for p in pack.rglob('*') if p.is_file()):
            relative = path.relative_to(pack).as_posix()
            sha = hashlib.sha256(path.read_bytes()).hexdigest()
            record = {'pack': number, 'file': relative, 'bytes': path.stat().st_size, 'sha256': sha}
            files[number, relative] = record
            by_hash[sha].append(f'{number:02d}/{relative}')
            try:
                if path.suffix in ('.png', '.jpg'):
                    record.update(image_info(path))
                elif path.suffix == '.glb':
                    record.update(glb(path))
                elif path.suffix in ('.ogg', '.wav'):
                    record.update(audio_info(path))
                elif path.suffix == '.json':
                    json.loads(path.read_text())
                elif path.suffix == '.md':
                    path.read_text()
                else:
                    raise ValueError(f'Unsupported format {path.suffix}')
            except (AssertionError, ValueError, KeyError, IndexError, OSError, struct.error, subprocess.SubprocessError) as error:
                issues.append({'severity': 'invalid', 'pack': number, 'file': relative,
                               'detail': str(error) or f'Failed {path.suffix} validation'})
        docs[number] = json.loads((pack / MANIFESTS[number - 1]).read_text())
        (pack / 'README.md').read_text()

    runtime = {}
    entries = []
    referenced = set()

    def file(number, path):
        key = number, path
        referenced.add(key)
        if key not in files:
            issues.append({'severity': 'missing', 'pack': number, 'file': path, 'detail': 'Manifest file reference'})
            return {}
        return files[key]

    def verify(condition, number, path, detail):
        if not condition:
            issues.append({'severity': 'invalid', 'pack': number, 'file': path, 'detail': detail})

    def copy(number, path):
        record = file(number, path)
        if not record:
            return None
        asset = runtime.setdefault(record['sha256'], (number, path,
                         f'p{number:02d}/{path}'))
        return '/fx/library/' + asset[2]

    def register(number, name, asset_type, **fields):
        entries.append({'id': f'p{number:02d}.{name}', 'name': name.replace('_', ' '),
            'pack': number, 'category': CATEGORIES[number - 1], 'type': asset_type,
            'approval': 'unreviewed', 'visibility': 'lab', 'quality': 'low', **fields})

    def sprite(number, name, value, frames=None, sources=None):
        path = value['atlas']
        raw_frames = frames or value.get('rects') or value['frames']
        frame_files, rects = [], []
        for index, raw in enumerate(raw_frames):
            if isinstance(raw, list):
                rect = raw
            else:
                rect = raw.get('rect') or [raw['x'], raw['y'], raw.get('w', raw.get('width')), raw.get('h', raw.get('height'))]
            rects.append(rect)
            source = (sources[index] if sources else None) or (raw.get('file') or raw.get('path') if isinstance(raw, dict) else None)
            frame_files.append(source)
        info = file(number, path)
        if not info or 'size' not in info:
            return
        width, height = info['size']
        verify(info['mode'] == 'RGBA' and info.get('alpha') and info['alpha'][0] < 255,
               number, path, 'Atlas needs transparent RGBA pixels')
        verify(len({tuple(rect) for rect in rects}) == len(rects), number, path, 'Duplicate atlas rect')
        for rect, source in zip(rects, frame_files):
            x, y, w, h = rect
            verify(x >= 0 and y >= 0 and w > 0 and h > 0 and x + w <= width and y + h <= height,
                   number, path, f'Atlas rect outside dimensions {rect}')
            if source:
                frame = file(number, source)
                verify(frame.get('size') == [w, h] and frame.get('mode') == 'RGBA',
                       number, source, f'Frame must match {w}×{h} RGBA atlas cell')
                # Some image tools mask RGB under zero alpha. Compare all visible pixels.
                if frame.get('size') == [w, h]:
                    with Image.open(packs[number] / path) as atlas, Image.open(packs[number] / source) as original:
                        crop = atlas.crop((x, y, x + w, y + h)).convert('RGBA')
                        original = original.convert('RGBA')
                        difference = ImageChops.difference(crop.convert('RGBa'), original.convert('RGBa'))
                        verify(not any(channel.getbbox() for channel in difference.split()),
                               number, source, f'Pixels differ from assigned atlas cell {rect}')
        fps = value['fps']
        verify(fps > 0 and (value.get('count', len(rects)) == len(rects)), number, path, 'Invalid frame count or FPS')
        ground = name in ('ground_fog', 'power_surge', 'activation', 'healing', 'status_aura', 'detection', 'slow', 'floor_pool',
                          'industrial_grate', 'window_projection', 'scorch_decal')
        register(number, name, 'sprite', file=copy(number, path), size=[width, height], frames=rects,
                 frameCount=len(rects), frameSize=rects[0][2:], fps=fps, loop=value['loop'],
                 pivot=value.get('pivot', [.5, .5]), blend='additive' if value.get('blend', '').startswith('additive') else 'normal',
                 orientation='ground' if ground else 'billboard', duration=len(rects) / fps, scale=1, opacity=1, color='#ffffff',
                 **({'frameFiles': [copy(number, source) for source in frame_files]}
                    if number == 1 and all(frame_files) else {}))

    fire = docs[1]
    for name, clip in fire['clips'].items():
        sprite(1, name, {**fire, **clip}, [fire['frames'][i] for i in clip['frames']])
    for number in range(2, 7):
        data = docs[number]
        source = data.get('sequences', data.get('animations', data.get('effects', data)))
        for name, value in source.items():
            paths = None
            if number == 2:
                paths = sorted(p for p in files if p[0] == number and p[1].startswith(value['frameDirectory']))
                paths = [p[1] for p in paths]
                verify(len(paths) == len(value['frames']), number, value['atlas'], 'Wrong frame file count')
            if number == 4:
                paths = sorted(p[1] for p in files if p[0] == number and p[1].startswith(f'frames/{name}/'))
                verify(len(paths) == value['frames'], number, value['atlas'], 'Wrong frame file count')
            sprite(number, name, {**value, 'count': value['frames']} if number == 4 else value, sources=paths)
    for number in range(1, 7):
        for (pack, path), info in files.items():
            if pack != number or not path.startswith('textures/') or info.get('mode') != 'RGBA':
                continue
            name = Path(path).stem
            width, height = info['size']
            specs = docs[number].get('textures', {}).get(name, {})
            if not isinstance(specs, dict):
                specs = {}
            sprite(number, name, {'atlas': path, 'frames': [[0, 0, width, height]], 'fps': 1, 'loop': True, **specs})

    for name, value in docs[7]['assets'].items():
        path = value['file']
        info = file(7, path)
        verify(set(value['nodes']) == set(info.get('nodes', [])), 7, path, 'Declared object anchors or pivots differ from GLB')
        verify(value['triangles'] == info.get('triangles'), 7, path, 'Declared triangle count differs from GLB')
        register(7, name, 'model', file=copy(7, path), nodes=list(info.get('namedTransforms', {})),
                 triangles=info.get('triangles'), scale=.68)

    reference = 'humanoid_reference.glb'
    rig = file(8, reference)
    skin, = rig['skins']
    verify(set(skin) == {bone['name'] for bone in docs[8]['bones']}, 8, reference, 'Manifest joint names differ from skin')
    verify(set(docs[8]['attachments']) <= set(rig['nodes']), 8, reference, 'Missing rig attachment')
    for bone in docs[8]['bones']:
        p = bone['parent']
        verify(not p or skin[bone['name']]['parent'] == p, 8, reference, f'Wrong parent for {bone["name"]}')
    register(8, 'reference_rig', 'rig', file=copy(8, reference), clip=docs[8]['animation'],
             duration=rig['clips'][docs[8]['animation']], loop=True, nodes=docs[8]['attachments'], scale=.52)
    combined = 'universal_library.glb'
    library = file(9, combined)
    for value in docs[9]['clips']:
        name, path, duration = value['name'], value['file'], value['duration_seconds']
        individual = file(9, path)
        verify(library.get('skins') == individual.get('skins') == [skin], 9, path, 'Rig rest-pose incompatibility')
        for record in (library, individual):
            verify(abs(record.get('clips', {}).get(name, -1) - duration) < .002, 9, record['file'],
                   f'Clip {name} missing or disagrees with declared duration')
        register(9, name, 'rig', file=copy(9, combined), clip=name, nodes=docs[8]['attachments'],
                 duration=duration, loop=value['loop'], scale=.52)

    signature = docs[10]
    catalog = {(e['pack'], e['file'], e['id'].split('.', 1)[1]): e for e in entries if 'file' in e}
    signature['events'] = [dict(event) for event in signature['events']]
    for event in signature['events']:
        kind = event['kind']
        number = event.get('pack', 10)
        if 'file' not in event:
            continue
        path = event['file']
        if number != 10:
            dep = file(10, f'dependencies/pack{number:02d}/{path}')
            master = file(number, path)
            verify(dep.get('sha256') == master.get('sha256'), 10, path, 'Bundled dependency differs from master pack')
        url = copy(number, path)
        if kind == 'animation':
            clip = event['clip']
            info = file(number, path)
            verify(info.get('skins') == [skin] and
                   abs(info.get('clips', {}).get(clip, -1) - signature['character_clip_duration']) < .002,
                   10, path, 'Signature rig or clip duration mismatch')
            register(10, 'sam_gesture', 'rig', file=url, clip=clip, duration=signature['character_clip_duration'],
                     nodes=docs[8]['attachments'], loop=False, scale=.52)
            event['asset'] = 'p10.sam_gesture'
        else:
            name = event.get('clip', Path(path).stem)
            match = catalog.get((number, url, name))
            verify(bool(match), 10, path, 'No registry entry for signature dependency')
            if match:
                event['asset'] = match['id']
        event.pop('file')
    initial_object = signature['initial_object']
    file(10, initial_object)
    # The supplied timeline has no audio. Align the supplied Pack 12 samples
    # with its ignition, developed flame and conditional destruction markers.
    signature['events'] += [
        {'time': .65, 'kind': 'audio', 'asset': 'p12.fire_ignite', 'anchor': 'fx_fire'},
        {'time': 1.15, 'kind': 'audio', 'asset': 'p12.fire_combustion', 'anchor': 'fx_fire'},
        {'time': 1.95, 'kind': 'audio', 'asset': 'p12.container_break', 'anchor': 'fx_debris',
         'requires': 'authoritative_charred_state'},
    ]
    for track in signature['events']:
        if track['kind'] == 'atlas' and track.get('asset') == 'p04.wood':
            track['requires'] = 'authoritative_charred_state'
    signature['events'].sort(key=lambda event: event['time'])
    register(10, signature['id'], 'sequence', duration=signature['duration'], loop=False,
             initial='p07.crate_intact', tracks=signature['events'],
             dependencies=sorted({e['asset'] for e in signature['events'] if 'asset' in e} | {'p07.crate_intact',
                                  'p12.fire_ignite', 'p12.fire_combustion', 'p12.container_break'}))
    for number in (11, 12):
        for value in docs[number]['assets']:
            paths = value.get('files', {'ogg': value.get('file')})
            duration = value['duration_seconds']
            for path in paths.values():
                info = file(number, path)
                verify(abs(info.get('duration', -1) - duration) <= .025, number, path, 'Audio duration differs from manifest')
            sources = {fmt: copy(number, path) for fmt, path in paths.items()}
            if number == 11:
                target = out / f'p11/fallback/{value["id"]}.wav'
                target.parent.mkdir(parents=True, exist_ok=True)
                subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', str(packs[11] / paths['ogg']), '-ar', '24000',
                                '-c:a', 'pcm_s16le', str(target)], check=True, capture_output=True)
                sources['wav'] = '/fx/library/' + target.relative_to(out).as_posix()
            register(number, value['id'], 'audio', sources=sources, duration=duration, loop=value['loop'],
                     gain=value.get('gain', 10 ** (value.get('gain_db', 0) / 20)), spatial=value['spatial'],
                     room=value.get('room'), visibility=value.get('audience', 'ambient'),
                     bus='tension' if value['id'] == 'tension_drone' else 'ambience' if number == 11 else 'effects')

    out.mkdir(parents=True, exist_ok=True)
    invalid = {(i['pack'], i['file']) for i in issues}
    for number, path, dest in runtime.values():
        target = out / dest
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(packs[number] / path, target)
    report = {'filesDiscovered': len(files), 'formats': Counter(Path(path).suffix for _, path in files),
              'packs': [{'pack': n, 'category': CATEGORIES[n-1], 'files': sum(1 for p, _ in files if p == n),
                         'registryEntries': sum(1 for e in entries if e['pack'] == n),
                         'approval': 'prototype pending creative review'} for n in packs],
              'validFiles': len(files) - sum(key in invalid for key in files),
              'registryEntries': len(entries), 'issues': issues,
              'duplicateGroups': [group for group in by_hash.values() if len(group) > 1],
              'assetFiles': list(files.values())}
    return entries, report


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('originals', type=Path, help='Parent of the 12 unmodified, unpacked pack directories')
    cli.add_argument('--output', type=Path, default=Path('public/fx/library'))
    cli.add_argument('--report', type=Path, required=True)
    args = cli.parse_args()
    entries, audit = compile_library(args.originals, args.output)
    args.report.parent.mkdir(parents=True, exist_ok=True)
    args.report.write_text(json.dumps(audit, indent=2) + '\n')
    print(json.dumps({k: v for k, v in audit.items() if k not in ('assetFiles', 'duplicateGroups')}, indent=2))
    if audit['issues']:
        raise SystemExit('Audit issues require triage before publishing the registry.')
    (args.output / 'registry.json').write_text(json.dumps({'version': 1, 'assets': entries}, separators=(',', ':')) + '\n')
