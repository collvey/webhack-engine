#!/usr/bin/env python3
"""Write protocol/level-info.json: every value MAP_FRAME's "level" object can carry.

    python3 scripts/level-info.py           write the file
    python3 scripts/level-info.py --check   fail if the committed file is out of date

The list is read from the engine's own tables, not typed by hand:
  branches    DUNGEON names in dat/dungeon.def
  files       LEVEL / CHAINLEVEL / RNDLEVEL names in dat/dungeon.def (a RNDLEVEL with n variants gives
              name-1 .. name-n), the Quest's files for each role (role file codes from src/role.c),
              the Mines filler, and the tutorial's two levels
  roomTypes   the names in wh_room_type_name() and the WH_ROOM_* names (win/headless/winheadless.c)
The spec itself is protocol/level-info.md.
"""
import json, os, re, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
read = lambda *p: open(os.path.join(ROOT, *p), encoding='utf-8', errors='replace').read()

dungeon = read('dat', 'dungeon.def')
branches = re.findall(r'^DUNGEON:\s*"([^"]+)"', dungeon, re.M)
roles = re.findall(r'^      "([A-Z][a-z][a-z])",\s*$', read('src', 'role.c'), re.M)
if len(roles) != 13:
    sys.exit(f'expected 13 role file codes in src/role.c, found {len(roles)}: {roles}')

files = set()
for kind, name, rest in re.findall(r'^(LEVEL|CHAINLEVEL|RNDLEVEL):\s*"([^"]+)"(.*)$', dungeon, re.M):
    names = [name]
    if kind == 'RNDLEVEL':
        n = int(rest.split()[-1])
        names = [f'{name}-{i}' for i in range(1, n + 1)]
    for nm in names:
        if nm.startswith('x-'):                      # the Quest: "x" stands for the role's file code
            files.update(r + nm[1:] for r in roles)
        else:
            files.add(nm)
files.update(f'{r}-fil{c}' for r in roles for c in 'ab')   # Quest filler levels (mklev.c makelevel)
files.add('minefill')                                       # Mines filler
files.update(['tut-1', 'tut-2'])                            # the tutorial (whtutorial.c)

src = read('win', 'headless', 'winheadless.c')
body = src[src.index('wh_room_type_name(rtype)'):]
body = body[:body.index('\n}\n')]
room_types = sorted(set(re.findall(r'"([a-z]+)"', body)) | set(re.findall(r'#define WH_ROOM_\w+ "([a-z]+)"', src)))
version = int(re.search(r'#define WH_LEVEL_INFO_VERSION (\d+)', src).group(1))

out = {
    'format': 'webhack-level-info',
    'version': version,
    'branches': branches,
    'files': sorted(files),
    'roles': [r.lower() for r in roles],
    'roomTypes': room_types,
}
text = json.dumps(out, indent=1, ensure_ascii=False) + '\n'
path = os.path.join(ROOT, 'protocol', 'level-info.json')
if '--check' in sys.argv:
    if not os.path.exists(path) or open(path, encoding='utf-8').read() != text:
        sys.exit('protocol/level-info.json is out of date: run python3 scripts/level-info.py')
    print('protocol/level-info.json is up to date')
else:
    open(path, 'w', encoding='utf-8').write(text)
    print(f'{len(branches)} branches, {len(files)} files, {len(room_types)} room types -> protocol/level-info.json')
