#!/usr/bin/env node
/**
 * The photos on the photo wall, from a folder on your computer to the site. They are listed
 * in src/data/photos.json (described in src/lib/photo-entry.ts), which this script and the
 * photo editor write; what it says is what the site shows.
 *
 *   npm run photos:add -- <file-or-folder> [more...] [--place "Hangzhou"] [--date 2026-07] [--camera "Kodak Snap Sights A1"]
 *       Prepares them in .photos-draft/ and adds them to photos.json. Nothing leaves your computer.
 *       With --again, photos already added but not uploaded are prepared anew (after a change
 *       to THUMB or LARGE), and what was written about them stays.
 *   npm run dev, then open /photos/edit/
 *       A form for each photo, for its place, month, camera and film; what you write is saved as
 *       you go, and /photos/ shows it.
 *   npm run photos:publish
 *       Uploads the ones not uploaded yet to the R2 bucket, which makes them public.
 *       Commit photos.json and push to show them.
 *   npm run photos:remove -- <id or file name> [more...]
 *       Takes photos off: out of photos.json, the bucket and the drafts.
 *
 * Preparing a photo makes two WebP versions of it (a thumbnail and a large view), upright
 * and without its metadata, so without its location. Originals are never uploaded or
 * committed. What the photo says about itself is filled in: the month it was taken, the
 * camera (by the name in CAMERAS).
 *
 * A photo's id is a hash of its file, so adding the same file twice does nothing, and
 * publishing can be run again if it was interrupted.
 */
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import exifr from 'exifr';
import sharp from 'sharp';

const BUCKET = 'wenjia-photos';
/**
 * The two versions of a photo: no longer than `edge` px either way (a photo is never made
 * larger), and at most `budget` bytes, so that the page comes quickly also on a slow
 * connection. A photo that fits at `quality` is left at that; a larger one is made smaller
 * step by step, down to `floor`. The wall shows thumbnails up to about 400 css px wide, so
 * 800 px for a sharp screen; the window shows a photo up to about 1000 css px.
 */
const THUMB = { edge: 800, quality: 75, floor: 55, budget: 100_000 };
const LARGE = { edge: 2048, quality: 80, floor: 60, budget: 500_000 };
/** The blurred preview that stands in the page until the thumbnail has come: a few hundred bytes. */
const PREVIEW_EDGE = 20;
/** What to call a camera, by the model its photos give; any other is called by make and model. */
const CAMERAS = { 'ILCE-7M3': 'Sony A7 III' };
const HEIC = new Set(['.heic', '.heif']);
const EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif', ...HEIC]);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const listFile = path.join(root, 'src/data/photos.json');
const draftDir = path.join(root, '.photos-draft');
/** The two versions of a photo: the same path in the bucket and in the drafts folder. */
const versions = (id) => [`t/${id}.webp`, `l/${id}.webp`];

/** photos.json as it is now; the editor may have changed it while a command runs. */
const read = async () => (existsSync(listFile) ? JSON.parse(await readFile(listFile, 'utf8')) : []);
const write = (photos) => writeFile(listFile, JSON.stringify(photos, null, 2) + '\n');
const wrangler = (...args) => promisify(execFile)('npx', ['wrangler', 'r2', 'object', ...args, '--remote'], { cwd: root });

function fail(message) {
  console.error(message);
  process.exit(1);
}

/* ---- add ---- */
async function add(inputs, { place = '', date, camera, again }) {
  if (inputs.length === 0) fail('Which photos? npm run photos:add -- <file-or-folder> [more...] [--place "Hangzhou"] [--date 2026-07] [--camera "Its name"]');
  if (date && !/^\d{4}-(0[1-9]|1[0-2])$/.test(date)) fail('--date is a month: 2026-07');

  const listed = new Map((await read()).map((p) => [p.id, p]));
  const known = new Set(listed.keys());
  for (const dir of ['t', 'l']) await mkdir(path.join(draftDir, dir), { recursive: true });

  // first what each photo says about itself, to add them newest first, as on the wall
  const found = [];
  const redo = [];
  for (const file of (await Promise.all(inputs.map(collect))).flat()) {
    const name = path.basename(file);
    const original = await readFile(file);
    const id = createHash('sha256').update(original).digest('hex').slice(0, 12);
    if (known.has(id)) {
      // --again: make its versions anew, as when the sizes above have changed
      if (again && !listed.get(id).uploaded) redo.push({ file, name, id });
      else console.log(`skip    ${name} (already in photos.json${listed.get(id)?.uploaded ? ', uploaded' : ''})`);
    } else found.push({ file, name, id, own: await describe(original) });
    known.add(id);
  }
  found.sort((a, b) => (b.own.taken ?? '').localeCompare(a.own.taken ?? ''));

  for (const { file, name, id } of redo) {
    const picture = await prepare(file, id);
    // what was written about it, and its place in the list, stay as they are
    await write((await read()).map((p) => (p.id === id ? { ...p, ...picture } : p)));
    console.log(`again   ${name}`);
  }

  let added = 0;
  for (const { file, name, id, own } of found) {
    let photo;
    try {
      const facts = { place, date: date ?? own.taken?.slice(0, 7) ?? '', camera: camera ?? own.camera ?? '', film: '' };
      photo = { id, file: name, uploaded: false, ...facts, ...(await prepare(file, id)) };
    } catch (error) {
      console.error(`failed  ${name}: ${error.message}`); // and on with the others
      process.exitCode = 1;
      continue;
    }
    await write([...(await read()), photo]);
    added++;
    console.log(`added   ${name}${photo.date ? '' : '  (it does not say when it was taken: give it a month in the editor)'}`);
  }
  console.log(`\n${added} photo(s) added to src/data/photos.json; nothing is uploaded yet.`);
  if (added) console.log('Write about them: `npm run dev`, then http://localhost:4321/photos/edit/. Then `npm run photos:publish`.');
}

/** The pictures in a file or folder. A Windows path, as pasted from Explorer, works under WSL. */
async function collect(input) {
  const windows = process.platform === 'linux' && /^([a-z]:|\\\\)/i.test(input);
  const p = windows ? execFileSync('wslpath', [input], { encoding: 'utf8' }).trim() : input;
  if (!existsSync(p)) fail(`There is no ${p}`);
  if ((await stat(p)).isFile()) return EXTENSIONS.has(path.extname(p).toLowerCase()) ? [p] : [];
  const entries = (await readdir(p)).filter((entry) => !entry.startsWith('.')).sort();
  return (await Promise.all(entries.map((entry) => collect(path.join(p, entry))))).flat();
}

/** Write the two versions to the drafts folder, and make the blurred preview. */
async function prepare(file, id) {
  const original = await readFile(file);
  // sharp cannot read the HEIC photos of an iPhone
  const readable = HEIC.has(path.extname(file).toLowerCase())
    ? Buffer.from(await (await import('heic-convert')).default({ buffer: original, format: 'JPEG', quality: 1 }))
    : original;
  const upright = sharp(readable, { failOn: 'none' }).rotate();
  const [thumbFile, fullFile] = versions(id).map((version) => path.join(draftDir, version));
  await encode(upright, THUMB, thumbFile);
  const { width, height } = await encode(upright, LARGE, fullFile);
  const tiny = await upright.clone().resize(PREVIEW_EDGE, PREVIEW_EDGE, { fit: 'inside' }).webp({ quality: 40 }).toBuffer();
  return { width, height, preview: `data:image/webp;base64,${tiny.toString('base64')}` };
}

async function encode(image, { edge, quality, floor, budget }, file) {
  const resized = image.clone().resize(edge, edge, { fit: 'inside', withoutEnlargement: true });
  for (let q = quality; ; q -= 5) {
    const { data, info } = await resized.clone().webp({ quality: q }).toBuffer({ resolveWithObject: true });
    if (data.length <= budget || q - 5 < floor) {
      await writeFile(file, data);
      return info;
    }
  }
}

/** What the photo says about itself. */
async function describe(original) {
  const meta = (await exifr.parse(original, { gps: false, reviveValues: false }).catch(() => null)) ?? {};
  // "2025:12:01 05:00:00" is the time where the photo was taken; keep it as it is written
  const taken = /^\d{4}:\d{2}:\d{2} \d{2}:\d{2}/.exec(meta.DateTimeOriginal ?? '')?.[0].replace(/:/, '-').replace(/:/, '-');
  const model = meta.Model?.trim();
  return {
    taken,
    camera: model && (CAMERAS[model] ?? (meta.Make && !model.startsWith(meta.Make) ? `${meta.Make} ${model}` : model)),
  };
}

/* ---- publish ---- */
async function publish({ yes }) {
  const drafts = (await read()).filter((p) => !p.uploaded);
  if (drafts.length === 0) fail('Every photo in photos.json is uploaded. Add more with: npm run photos:add -- <file-or-folder>');
  const missing = drafts.find((p) => versions(p.id).some((version) => !existsSync(path.join(draftDir, version))));
  if (missing) fail(`The files of ${missing.file} are not in .photos-draft/ any more: add it again, or remove it (npm run photos:remove -- ${missing.id}).`);
  for (const p of drafts) console.log(`  ${p.date || 'no date'}\t${p.file}`);
  if (!yes) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await ask.question(`\nUpload these ${drafts.length} photo(s)? Anyone can see them from then on. [y/N] `);
    ask.close();
    if (!/^y(es)?$/i.test(answer.trim())) fail('Nothing uploaded.');
  }

  for (const [n, p] of drafts.entries()) {
    await Promise.all(
      versions(p.id).map((version) =>
        wrangler('put', `${BUCKET}/${version}`, '--file', path.join(draftDir, version), '--content-type', 'image/webp',
          '--cache-control', 'public, max-age=31536000, immutable'),
      ),
    ).catch((error) => fail(`${error.stderr || error.message}\nStopped at ${p.file}; run this again to go on from there.`));
    // one at a time, so that after an interruption photos.json still tells what is where
    const photos = await read();
    for (const q of photos) if (q.id === p.id) q.uploaded = true;
    await write(photos);
    console.log(`${n + 1}/${drafts.length}  ${p.file}`);
  }
  await rm(draftDir, { recursive: true });
  console.log('\nUploaded. Commit src/data/photos.json and push to show them on the site.');
}

/* ---- remove ---- */
async function remove(names) {
  const gone = (await read()).filter((p) => names.includes(p.id) || names.includes(p.file));
  if (gone.length === 0) fail('Nothing matched. Pass the photos\' file names, as the editor shows them, or their ids.');
  for (const p of gone) {
    for (const version of versions(p.id)) {
      if (p.uploaded) await wrangler('delete', `${BUCKET}/${version}`);
      await rm(path.join(draftDir, version), { force: true });
    }
    console.log(`removed  ${p.file}`);
  }
  await write((await read()).filter((p) => !gone.some((g) => g.id === p.id)));
  console.log(`\n${gone.length} photo(s) removed. Commit src/data/photos.json and push.`);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    place: { type: 'string' },
    date: { type: 'string' },
    camera: { type: 'string' },
    again: { type: 'boolean' },
    yes: { type: 'boolean' },
  },
});
const [command, ...rest] = positionals;
const commands = { add, remove, publish: () => publish(values) };
if (!commands[command]) fail('Use npm run photos:add, photos:publish or photos:remove.');
await commands[command](rest, values);
