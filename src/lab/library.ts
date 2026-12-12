// The trait library for the lab: traits of all 6,000 foxes and the part manifest, as content-hashed assets.
import manifestUrl from '../../data/traits/manifest.json?url';
import traitsUrl from '../../data/traits/traits.json?url';
import { createComposer, type Composer, type Manifest, type TraitsFile } from '../fox/compose';

export interface Library {
  composer: Composer;
  manifest: Manifest;
}

let library: Promise<Library> | null = null;

export function loadLibrary(): Promise<Library> {
  library ??= Promise.all([fetch(traitsUrl), fetch(manifestUrl)])
    .then(async ([t, m]) => {
      if (!t.ok || !m.ok) throw new Error('trait library unavailable');
      const traits = (await t.json()) as TraitsFile;
      const manifest = (await m.json()) as Manifest;
      return { composer: createComposer({ traits, manifest }), manifest };
    })
    .catch((e) => {
      library = null;
      throw e;
    });
  return library;
}
