/**
 * The photos on the Photos page.
 *
 * The photos themselves are in photos.json, next to this file, one entry for each. The
 * entries are written by `npm run photos:add` (README, "Add photos"). These fields are
 * yours to fill in or change by hand:
 *
 *   title   optional: shown under the photo, and as the heading beside it when it is opened
 *   text    optional: a few words about it, shown beside it. For several paragraphs write
 *           a list: ["The first.", "The second."]
 *   date    when it was taken, as precisely as you know: "2025", "2025-11", "2025-11-30"
 *           or "2025-11-30T17:20". It decides the photo's place on the wall, newest first.
 *
 * and these come from the photo:
 *
 *   id                      names its two files in the bucket: t/<id>.webp, the thumbnail,
 *                           and l/<id>.webp, the large one
 *   camera, lens, settings  optional: shown in small print under the text
 *   width, height           of the large one
 *   color                   fills its place until it has loaded
 *
 * A mistake in the file (a missing field, a date that is not one) stops the build and says
 * which entry.
 */
import path from 'node:path';
import { z } from 'astro/zod';
import { check } from '../lib/data';
import published from './photos.json';
import { site } from './site';

const entry = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  text: z
    .union([z.string(), z.array(z.string())])
    .default([])
    .transform((text) => [text].flat().filter(Boolean)),
  // a year may be written with or without quotes
  date: z
    .union([z.string(), z.number()])
    .transform((value) => String(value))
    .refine((date) => /^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2})?)?)?$/.test(date) && !Number.isNaN(Date.parse(date)), {
      error: 'not a date like "2025", "2025-11" or "2025-11-30"',
    })
    .optional(),
  camera: z.string().optional(),
  lens: z.string().optional(),
  settings: z.string().optional(),
  width: z.number().positive(),
  height: z.number().positive(),
  color: z.string(),
});

/** A photo as the page shows it. */
export interface Photo {
  /** Its number on the wall: "01", "02", ... */
  no: string;
  thumb: string;
  full: string;
  width: number;
  height: number;
  color: string;
  title?: string;
  text: string[];
  year?: string;
  month?: string;
  /** One line for under the photo: its title and date, as far as they are known. */
  caption: string;
  /** Camera, lens and settings. */
  gear: string[];
}

const load = (data: unknown, file: string, base: string) => check(z.array(entry), data, file).map((p) => ({ ...p, base }));

// While writing, photos that are not uploaded yet hang on the wall too.
const draftFiles = import.meta.env.DEV ? import.meta.glob('/.photos-draft/photos.json', { eager: true, import: 'default', exhaustive: true }) : {};
const drafts = Object.values(draftFiles).flatMap((data) => load(data, '.photos-draft/photos.json', `/@fs${path.resolve('.photos-draft')}`));

const monthOf = (date: string, style: 'long' | 'short') =>
  new Date(date.slice(0, 7)).toLocaleDateString('en-US', { month: style, timeZone: 'UTC' });

/** Newest first. Photos without a date go last; with equal dates the order is the file's. */
export const photos: Photo[] = [...drafts, ...load(published, 'src/data/photos.json', site.photosBase)]
  .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  .map(({ id, base, date = '', title, text, camera, lens, settings, width, height, color }, i) => {
    const year = date.slice(0, 4) || undefined;
    const hasMonth = date.length > 4;
    const when = [hasMonth && monthOf(date, 'short'), year].filter(Boolean).join(' ');
    return {
      no: String(i + 1).padStart(2, '0'),
      thumb: `${base}/t/${id}.webp`,
      full: `${base}/l/${id}.webp`,
      width,
      height,
      color,
      title,
      text,
      year,
      month: hasMonth ? monthOf(date, 'long') : undefined,
      caption: [title, when].filter(Boolean).join(' · '),
      gear: [camera, lens, settings].filter((g) => g !== undefined),
    };
  });
