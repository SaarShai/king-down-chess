// node tools/pixel-sounds.mjs <sound-films/ready>
// Keep the three original gapless MP3s intact. One length-prefixed index and one request per match,
// without a request per sample, an extra transcode, or a sound table in the offline install.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
const read = file => readFileSync(join(root, file));
const { movements, films, sounds } = JSON.parse(read('marks.json'));
const families = ['captures', 'falls', 'powers', "the kings' effects", 'cards on the board', 'card played'];
const names = new Set(Object.values(films).filter(f => families.includes(f.family)).flatMap(f => f.passes.map(p => p.movement)));
const tracks = {}, files = {}, audio = [];
for (const name of [...names].sort()) {
  const { cues, blow_ms, end_ms, voice_not_before_ms, too_loud_for_a_word_ms } = movements[name];
  const events = cues.filter(c => !c.only_in_the_film).map(({ sound, ms, gain_db }) => {
    if (!files[sound]) {
      const { takes, loudest_50ms_db } = sounds[sound];
      if (takes.length !== 3) throw Error(sound);
      files[sound] = { db: loudest_50ms_db, takes: takes.map(({ file, mark_at_ms }) => {
        const data = read(file.replace(/^sounds\//, 'sounds-mp3/').replace(/\.wav$/, '.mp3'));
        audio.push(data);
        return [data.length, mark_at_ms];
      }) };
    }
    return [ms, sound, gain_db];
  });
  tracks[name] = { end: end_ms, hit: blow_ms, voice: voice_not_before_ms, loud: too_loud_for_a_word_ms, events };
}
const header = Buffer.from(JSON.stringify({ tracks, files }));
const size = Buffer.alloc(4);
size.writeUInt32BE(header.length);
const pack = Buffer.concat([size, header, ...audio]);
writeFileSync('public/audio/pixel-v1.bin', pack);
console.log(names.size, 'tracks,', audio.length, 'files,', pack.length, 'bytes including', header.length + 4, 'index bytes');

const rows = read('LICENCES.md').toString().split('\n').filter(row => row.startsWith('| `') && files[row.split('`')[1]]);
if (rows.length !== Object.keys(files).length) throw Error('Missing a source');
writeFileSync('docs/sounds/PIXEL.md', [
  '# Pixel movement sounds', '',
  'The first Pixel match fetches `public/audio/pixel-v1.bin`. The offline install excludes it.',
  'Rebuild from the 27 December sound films with `node tools/pixel-sounds.mjs <ready-folder>`.',
  'A four-byte big-endian length precedes the UTF-8 JSON index. Each sound has three MP3 files in index order.',
  'File lengths are in bytes. Cue times and offsets to the audible mark in each take are in milliseconds.',
  'Update the version in the builder and player together when replacing this file.', '',
  'Kenney refers to the Impact Sounds, RPG Audio and Casino Audio packs by Kenney Vleugels (CC0 1.0).',
  'See [the source list](LICENSES.md) for the game samples and their terms.', '',
  '| Sound | Source | Licence |', '|---|---|---|',
  ...rows.map(row => row.replaceAll(', see below', '').replaceAll('; ', ', ')), '',
].join('\n'));
