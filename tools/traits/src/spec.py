# Step 3: map every trait value worn by the 6,000 foxes to raw meshes and raw texture maps.
# usage: python3 spec.py <build dir> <raw Textures dir> <data/traits/traits.json> <src/minted.json>
import json, os, re, sys, difflib, collections
B, T, TRAITS, MINTED = sys.argv[1:5]
CATF = {'Skin': 'Skin', 'Clothes': 'Cloth', 'Headwear': 'Headwear', 'Eyewear': 'Eyewear', 'Ear': 'Ear', 'Back': 'Back'}
norm = lambda s: re.sub(r'[^a-z0-9]', '', s.lower())
vkey = lambda v: norm(re.sub(r'^\((\w)\)\s*', r'\1_', v))
slug = lambda g, c, v: f"{g}_{c}_{re.sub(r'[^A-Za-z0-9]+', '_', re.sub(r'^\(\w\)\s*', '', v)).strip('_')}"
tr = json.load(open(TRAITS)); minted = json.load(open(MINTED))['parts']
need = collections.defaultdict(set)
for row in tr['foxes']:
    g = tr['values']['Gender'][row[0]][0]
    for i, c in enumerate(tr['cats']):
        if c in CATF and row[i] >= 0: need[g].add((c, tr['values'][c][row[i]]))
# Raw mesh names that fuzzy matching gets wrong.
OVR = {'F': {('Skin', '(F) Khaleesi'): ['F_Khaleesi'], ('Headwear', '(F) Khaleesi'): ['F_khaleesi'], ('Clothes', '(F) Khaleesi'): ['F_Khaleesi Cloth'],
             ('Skin', '(F) Wonder Woman'): ['F_Wonder_Woman'], ('Clothes', '(F) Wonder Woman'): ['F_Wonder_Woman Cloth'], ('Headwear', '(F) Wonder Woman'): ['F_Wonder_Woman Hair'],
             ('Skin', '(F) Kurama'): ['F_Kurama', 'F_Kurama_Tail']},
       'M': {('Skin', '(M) Fox'): ['Object'], ('Skin', '(M) Floyd'): ['M_Floyd'], ('Clothes', '(M) Floyd'): ['M_Floyd.001'], ('Eyewear', '(M) Floyd'): ['M_Floyd E'],
             ('Skin', '(M) Freddy'): ['M_Freddy'], ('Clothes', '(M) Freddy'): ['M_Freddy.001'], ('Skin', '(M) Gara'): ['M_Gara'], ('Back', '(M) Gara'): ['M_Gara.001'],
             ('Clothes', '(M) Leon'): ['M_Leon.001'], ('Eyewear', '(M) Leon'): ['M_Leon'], ('Clothes', '(M) Snoop'): ['M_Snoop'], ('Headwear', '(M) Snoop'): ['M_Snoop H']}}
MAPS = [('ao', r'(mixed_?ao|_ao)$'), ('base', r'(base_?color|basecolor|diffuse|_dif)$'), ('metal', r'(metallic|metalness)$'), ('rough', r'roughness$'), ('gloss', r'glossiness$'),
        ('normal', r'(normal_?opengl|normal_?map|normal)$'), ('opacity', r'(opacity|opaciti)$'), ('emissive', r'(emissive|self_?illumination)$')]
def maps(files, eye):
    out = {}
    for f in files:
        b = os.path.splitext(f)[0].lower().replace(' ', '_')
        if eye is not None and (bool(re.search(r'_eyes?(_|$)', b)) != eye): continue
        for k, rx in MAPS:
            if re.search(rx, b) and k not in out: out[k] = f; break
    return out
def texfolder(g, c, v, mesh=None):
    # Texture folder of a trait value: the folder named like the raw mesh, else the closest name among this gender's
    # and unisex folders (the raw folder spells the female Tanned skin "F_Tanend": never fall through to M_Tanned).
    cf = f'{T}/{CATF[c]}'
    dirs = [d for d in os.listdir(cf) if not d.startswith('.') and not re.match(r'^[FM]_', d) or d.startswith(f'{g}_')]
    folder = next((d for d in dirs if mesh and norm(d) == norm(mesh)), None)
    if not folder:
        fd = difflib.get_close_matches(vkey(v), [norm(d) for d in dirs], n=1, cutoff=0.6)
        folder = next(d for d in dirs if norm(d) == fd[0]) if fd else None
    return folder, (sorted(os.listdir(f'{cf}/{folder}')) if folder else [])
raw = {gn[0]: json.load(open(f'{B}/raw/{gn}.json'))['objects'] for gn in ['Female', 'Male']}
spec = {}; pending = []
for g in ['F', 'M']:
    meshes = [o['name'] for o in raw[g] if o['type'] == 'MESH']
    eyes = [m for m in meshes if re.search(r'eye\s*$', m, re.I)]
    body = {norm(m): m for m in meshes if m not in eyes}
    for c, v in sorted(need[g]):
        s = slug(g, c, v)
        ms = OVR[g].get((c, v))
        if not ms:
            best = difflib.get_close_matches(vkey(v), list(body), n=1, cutoff=0.6)
            ms = [body[best[0]]] if best else None
        folder, files = texfolder(g, c, v, ms[0] if ms else None)
        if not ms: pending.append((g, c, v, s, folder, files)); continue
        parts = [{'mesh': m, 'tex': f'{CATF[c]}/{folder}', 'maps': maps(files, False if c == 'Skin' else None)} for m in ms]
        if c == 'Skin':
            sk = vkey(v)
            for m in eyes:
                ek = norm(re.sub(r'_?(left|right)\s*eye\s*$', '', m, flags=re.I))
                if ek == norm(ms[0]) or difflib.SequenceMatcher(None, ek, sk).ratio() >= 0.8:
                    parts.append({'mesh': m, 'tex': f'{CATF[c]}/{folder}', 'maps': maps(files, True), 'eye': True})
        spec[s] = {'g': g, 'c': c, 'v': v, 'parts': parts}
missing = []
for g, c, v, s, folder, files in pending:
    other = 'M' if g == 'F' else 'F'; os_ = slug(other, c, v)
    if s in minted and minted[s]['use'] == 'mesh':
        # Raw FBX lacks the mesh: refit the minted mesh to the raw rig (refit.mjs), raw textures.
        spec[s] = {'g': g, 'c': c, 'v': v, 'source': 'minted', 'parts': [{'mesh': minted[s]['node'], 'tex': f'{CATF[c]}/{folder}', 'maps': maps(files, None)}]}
    elif v.startswith('(U)') and os_ in spec:
        # Unisex value only modelled on the other gender's rig: borrow that mesh (build_parts.py moves it onto this rig).
        spec[s] = {'g': g, 'c': c, 'v': v, 'borrow': other, 'parts': [dict(p) for p in spec[os_]['parts']]}
    else: missing.append(s)
for s, e in spec.items():
    for p in e['parts']:
        # use "base": the minted base colour wins (the raw map is missing, or differs from what was minted).
        if s in minted and minted[s]['use'] == 'base': p['minted_base'] = f'{B}/minted/{s}_base.png'
        elif 'base' not in p['maps']: missing.append(f'{s} (no base colour for {p["mesh"]})')
json.dump(spec, open(f'{B}/spec.json', 'w'), indent=1)
print('parts', len(spec), 'needed', sum(len(v) for v in need.values()))
print('minted meshes', [s for s, e in spec.items() if e.get('source') == 'minted'], 'borrowed', [s for s, e in spec.items() if e.get('borrow')])
print('minted base colour', [s for s, e in spec.items() for p in e['parts'] if p.get('minted_base')])
print('skins without two eyes', [s for s, e in spec.items() if e['c'] == 'Skin' and sum(1 for p in e['parts'] if p.get('eye')) != 2])
if missing: print('MISSING', missing); sys.exit(1)
