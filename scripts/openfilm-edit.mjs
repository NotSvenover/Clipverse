// Use the pinned document API locally. Do not start OpenFilm Studio, a provider or a downloader.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const pkg = join(process.argv[2], 'runtime/node_modules/openfilm/plugins/film');
const { filmHtml, readFilmFile, parseFilm } = await import(pathToFileURL(join(pkg, 'lib/film-doc.mjs')));
const { parseMarkers } = await import(pathToFileURL(join(pkg, 'markers.mjs')));
const { stage, clips, markers } = JSON.parse(await readFile('cut.json', 'utf8'));
const doc = parseFilm({ stage, tracks: [{ clips }] });
const html = filmHtml(doc);
const roundTrip = readFilmFile(html);
const back = roundTrip.doc?.tracks?.[0]?.clips;
const close = (a, b) => Math.abs(a - b) < 0.001;
if (roundTrip.problems.length || !back || back.length !== clips.length ||
    clips.some((c, i) => c.src !== back[i].src || !close(c.at, back[i].at ?? 0) ||
        !close(c.speed ?? 1, back[i].speed ?? 1) || !c.time.every((t, j) => close(t, back[i].time[j])))) {
  throw Error('OpenFilm could not preserve this cut');
}
const clean = parseMarkers(markers);
if (markers.length !== clean.length) throw Error('OpenFilm could not preserve markers');
await mkdir('.openfilm', { recursive: true });
await writeFile('.openfilm/markers.json', JSON.stringify(clean, null, 2));
await writeFile('film.html', html);
