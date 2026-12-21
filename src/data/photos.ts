/**
 * The photos on the Photos page, from photos.json next to this file. What is in it is
 * described in src/lib/photo-entry.ts; a mistake stops the build and says which entry.
 *
 * Photos not uploaded yet show while writing, with `npm run dev`, and are left out of the
 * site that is built.
 */
import path from 'node:path';
import { z } from 'astro/zod';
import { check } from '../lib/data';
import { byDate, entry } from '../lib/photo-entry';
import list from './photos.json';
import { site } from './site';

/** A photo as the page shows it. */
export interface Photo {
  /** Its number on the wall: "01", "02", ... */
  no: string;
  thumb: string;
  full: string;
  width: number;
  height: number;
  /** The photo blurred, as a data: URL, to show until it has loaded. */
  preview: string;
  year?: string;
  /** Under it on the wall: "Su Causeway, Hangzhou · Nov 2025", as far as it is known. */
  caption: string;
  /** Under it when it is opened: where, with what camera, on what film, when. */
  details: string;
}

const all = check(z.array(entry), list, 'src/data/photos.json');
const waiting = all.filter((p) => !p.uploaded).length;
if (!import.meta.env.DEV && waiting) console.warn(`photos.json: ${waiting} photo(s) are not uploaded yet and are left out (npm run photos:publish).`);

const drafts = `/@fs${path.resolve('.photos-draft')}`;
/** "2025-11" as "Nov 2025". */
const monthOf = (date: string) =>
  date && new Date(date).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const line = (...parts: string[]) => parts.filter(Boolean).join(' · ');

/** Newest first. Photos without a date go last; with equal dates the order is the file's. */
export const photos: Photo[] = all
  .filter((p) => p.uploaded || import.meta.env.DEV)
  .sort(byDate)
  .map(({ id, uploaded, place, date, camera, film, width, height, preview }, i) => {
    const base = uploaded ? site.photosBase : drafts;
    return {
      no: String(i + 1).padStart(2, '0'),
      thumb: `${base}/t/${id}.webp`,
      full: `${base}/l/${id}.webp`,
      width,
      height,
      preview,
      year: date.slice(0, 4) || undefined,
      caption: line(place, monthOf(date)),
      details: line(place, camera, film, monthOf(date)),
    };
  });
