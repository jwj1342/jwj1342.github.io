#!/usr/bin/env node
/**
 * The photos on the photo wall, from a folder on your computer to the site.
 *
 *   npm run photos:add -- <file-or-folder> [more...] [--title "Caption"] [--date 2026-07]
 *       Prepares them as drafts in .photos-draft/. Nothing leaves your computer.
 *   npm run dev
 *       Shows the drafts on the wall, among the published photos. Write their titles and
 *       texts in .photos-draft/photos.json; the page reloads when you save.
 *   npm run photos:publish
 *       Uploads the drafts to the R2 bucket, which makes them public, and moves their
 *       entries to src/data/photos.json. Commit that file and push to show them.
 *   npm run photos:remove -- <id> [more ids...]   or   --title "Caption" for all with that title
 *       Takes photos down again. The ids are in src/data/photos.json.
 *
 * Preparing a photo makes two WebP versions of it (a thumbnail and a large view), upright
 * and without its metadata, so without its location. Originals are never uploaded or
 * committed. What an entry looks like is described in src/data/photos.ts. It is filled in
 * from the photo: the date it was taken, the camera, and the title and description if you
 * gave it those in a photo app, or a title if you named the file ("River in fog.jpg").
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
const THUMB_WIDTH = 800;
const FULL_LONG_EDGE = 2400;
const HEIC = new Set(['.heic', '.heif']);
const EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.tif', '.tiff', '.avif', ...HEIC]);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const publishedFile = path.join(root, 'src/data/photos.json');
const draftDir = path.join(root, '.photos-draft');
const draftFile = path.join(draftDir, 'photos.json');
/** The two versions of a photo: the same path in the bucket and in the drafts folder. */
const versions = (id) => [`t/${id}.webp`, `l/${id}.webp`];

const read = async (file) => (existsSync(file) ? JSON.parse(await readFile(file, 'utf8')) : []);
const write = (file, entries) => writeFile(file, JSON.stringify(entries, null, 2) + '\n');
const wrangler = (...args) => promisify(execFile)('npx', ['wrangler', 'r2', 'object', ...args, '--remote'], { cwd: root });

function fail(message) {
  console.error(message);
  process.exit(1);
}

/* ---- add ---- */
async function add(inputs, { title, date }) {
  if (inputs.length === 0) fail('Which photos? npm run photos:add -- <file-or-folder> [more...] [--title "Caption"] [--date 2026-07]');
  if (date && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(date)) fail('--date is a year, month or day: 2026, 2026-07 or 2026-07-15');

  const drafts = await read(draftFile);
  const known = new Set([...(await read(publishedFile)), ...drafts].map((p) => p.id));
  for (const dir of ['t', 'l']) await mkdir(path.join(draftDir, dir), { recursive: true });

  let added = 0;
  for (const file of (await Promise.all(inputs.map(collect))).flat()) {
    const name = path.basename(file);
    const original = await readFile(file);
    const id = createHash('sha256').update(original).digest('hex').slice(0, 12);
    if (known.has(id)) {
      console.log(`skip    ${name} (already added)`);
      continue;
    }
    try {
      const own = await describe(original, name);
      const picture = await prepare(original, file, id);
      drafts.push({ id, title: title ?? own.title ?? '', text: own.text ?? '', date: date ?? own.date, ...own.gear, ...picture });
    } catch (error) {
      console.error(`failed  ${name}: ${error.message}`); // and on with the others
      process.exitCode = 1;
      continue;
    }
    await write(draftFile, drafts);
    known.add(id);
    added++;
    console.log(`added   ${name}${drafts.at(-1).date ? '' : '  (it does not say when it was taken: give it a "date")'}`);
  }
  console.log(`\n${added} photo(s) added to the drafts, ${drafts.length} in all; nothing is uploaded yet.`);
  if (drafts.length) console.log('See them with `npm run dev`, write titles in .photos-draft/photos.json, then `npm run photos:publish`.');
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

/** Write the two versions to the drafts folder. */
async function prepare(original, file, id) {
  // sharp cannot read the HEIC photos of an iPhone
  const readable = HEIC.has(path.extname(file).toLowerCase())
    ? Buffer.from(await (await import('heic-convert')).default({ buffer: original, format: 'JPEG', quality: 1 }))
    : original;
  const upright = sharp(readable, { failOn: 'none' }).rotate();
  const [thumbFile, fullFile] = versions(id).map((version) => path.join(draftDir, version));
  await upright.clone().resize({ width: THUMB_WIDTH, withoutEnlargement: true }).webp({ quality: 78 }).toFile(thumbFile);
  const { width, height } = await upright
    .clone()
    .resize({ width: FULL_LONG_EDGE, height: FULL_LONG_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 84 })
    .toFile(fullFile);
  const { dominant } = await sharp(thumbFile).stats();
  const color = '#' + [dominant.r, dominant.g, dominant.b].map((v) => v.toString(16).padStart(2, '0')).join('');
  return { width, height, color };
}

/** What the photo says about itself. */
async function describe(original, name) {
  const meta = (await exifr.parse(original, { xmp: true, iptc: true, gps: false, reviveValues: false }).catch(() => null)) ?? {};
  const words = (value) => (typeof value === 'object' ? value?.value : value)?.trim() || undefined;
  const stem = path.parse(name).name;
  // "2025:12:01 05:00:00" is the time where the photo was taken; keep it as it is written
  const [, day, time] = /^(\d{4}:\d{2}:\d{2}) (\d{2}:\d{2})/.exec(meta.DateTimeOriginal ?? '') ?? [];
  return {
    // three digits in a row are a camera's or an app's doing: IMG_2041, DSC_0001, mmexport17…
    title: words(meta.title) ?? words(meta.ObjectName) ?? (/\d{3}/.test(stem) ? undefined : stem),
    text: words(meta.description) ?? words(meta.Caption),
    date: day && `${day.replaceAll(':', '-')}T${time}`,
    gear: {
      camera: meta.Model && (meta.Make && !meta.Model.startsWith(meta.Make) ? `${meta.Make} ${meta.Model}` : meta.Model),
      lens: meta.LensModel || undefined,
      settings: settings(meta),
    },
  };
}

function settings({ FocalLength, FNumber, ExposureTime, ISO }) {
  return (
    [
      FocalLength && `${Math.round(FocalLength)}mm`,
      FNumber && `f/${FNumber}`,
      ExposureTime && (ExposureTime >= 1 ? `${ExposureTime}s` : `1/${Math.round(1 / ExposureTime)}s`),
      ISO && `ISO ${ISO}`,
    ]
      .filter(Boolean)
      .join(' ') || undefined
  );
}

/* ---- publish ---- */
async function publish({ yes }) {
  const drafts = await read(draftFile);
  if (drafts.length === 0) fail('There are no drafts. Start with: npm run photos:add -- <file-or-folder>');
  for (const p of drafts) console.log(`  ${p.id}  ${p.date?.slice(0, 10) ?? 'no date'}  ${p.title || '(no title)'}`);
  if (!yes) {
    const ask = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await ask.question(`\nUpload these ${drafts.length} photo(s)? Anyone can see them from then on. [y/N] `);
    ask.close();
    if (!/^y(es)?$/i.test(answer.trim())) fail('Nothing uploaded.');
  }

  const published = await read(publishedFile);
  const total = drafts.length;
  while (drafts.length) {
    const entry = drafts[0];
    await Promise.all(
      versions(entry.id).map((version) =>
        wrangler('put', `${BUCKET}/${version}`, '--file', path.join(draftDir, version), '--content-type', 'image/webp',
          '--cache-control', 'public, max-age=31536000, immutable'),
      ),
    ).catch((error) => fail(`${error.stderr || error.message}\nStopped at ${entry.title || entry.id}; run this again to go on from there.`));
    // one at a time, so that after an interruption both files still tell what is where
    published.push(entry);
    await write(publishedFile, published);
    drafts.shift();
    await write(draftFile, drafts);
    console.log(`${total - drafts.length}/${total}  ${entry.title || entry.id}`);
  }
  await rm(draftDir, { recursive: true });
  console.log('\nUploaded. Commit src/data/photos.json and push to show them on the site.');
}

/* ---- remove ---- */
async function remove(ids, { title }) {
  const published = await read(publishedFile);
  const gone = published.filter((p) => ids.includes(p.id) || (title !== undefined && p.title === title));
  if (gone.length === 0) fail('Nothing matched. Pass ids from src/data/photos.json, or --title "Caption".');
  for (const p of gone) {
    for (const version of versions(p.id)) await wrangler('delete', `${BUCKET}/${version}`);
    console.log(`removed  ${p.id}  ${p.title ?? ''}`);
  }
  await write(publishedFile, published.filter((p) => !gone.includes(p)));
  console.log(`\n${gone.length} photo(s) removed. Commit src/data/photos.json and push.`);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { title: { type: 'string' }, date: { type: 'string' }, yes: { type: 'boolean' } },
});
const [command, ...rest] = positionals;
const commands = { add, remove, publish: () => publish(values) };
if (!commands[command]) fail('Use npm run photos:add, photos:publish or photos:remove.');
await commands[command](rest, values);
