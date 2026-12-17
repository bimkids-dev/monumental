#!/usr/bin/env python3
"""Embed checked grave-media.json in public/index.html. No dependencies."""
import json
import re
from pathlib import Path
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parent.parent
PUBLIC=ROOT/'public'
path=PUBLIC/'index.html'
text=path.read_text(encoding='utf-8')
media=json.loads((PUBLIC/'grave-media.json').read_text(encoding='utf-8'))
def block(name):
    match=re.search(r'<script id="'+name+r'"[^>]*>(.*?)</script>',text,re.S)
    if not match:
        raise ValueError('Missing embedded '+name)
    return json.loads(match.group(1))
records={r['id'] for r in block('database')['records']}
plots={p['id'] for p in block('cemeteryMapData')['plots']}
for scope,allowed in [('records',records),('plots',plots)]:
    for key,entry in media.get(scope,{}).items():
        if key not in allowed:
            raise ValueError('Unknown '+scope+' key: '+key)
        for photo in entry.get('photos',[]):
            src=photo.get('src','')
            if not src:
                raise ValueError('Photo needs src: '+key)
            if not photo.get('alt'):
                raise ValueError('Photo needs descriptive alt text: '+key)
            if src.startswith('data:image/'):
                continue
            parsed=urlsplit(src)
            if parsed.scheme:
                if parsed.scheme not in ['https','http']:
                    raise ValueError('Unsupported image URL: '+key)
            else:
                local=(PUBLIC/src).resolve()
                if not local.is_relative_to(PUBLIC.resolve()) or not local.is_file():
                    raise ValueError('Missing local grave photo: '+src)
        epitaph=entry.get('epitaph')
        if epitaph is not None and not isinstance(epitaph.get('text'),str):
            raise ValueError('Epitaph needs text: '+key)
payload=json.dumps(media,ensure_ascii=False,separators=(',',':')).replace('</','<\\/')
text,count=re.subn(r'(<script id="graveMediaData"[^>]*>).*?(</script>)',lambda m:m[1]+payload+m[2],text,flags=re.S)
if count!=1:
    raise ValueError('Expected exactly one graveMediaData block')
path.write_text(text,encoding='utf-8')
print('Updated grave photographs and epitaphs in public/index.html.')
