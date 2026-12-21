/**
 * One photo in src/data/photos.json, the list of photos on the Photos page. The file is
 * written by scripts/photos.mjs and by the photo editor (npm run dev, then /photos/edit/),
 * so it need not be opened by hand. These fields are written in the editor:
 *
 *   place   where it was taken, in English: "Su Causeway, Hangzhou"; "" if it need not say
 *   date    the month it was taken, "2025-11", or "" if not known. Puts it in its place on the wall.
 *   camera  what it was taken with, "" if not known
 *   film    the film, for a photo taken on film; else ""
 *
 * and these come from the photo:
 *
 *   id             names its two files: t/<id>.webp, the thumbnail, and l/<id>.webp, the large one
 *   file           the name of the file it was made from, to know it by
 *   uploaded       whether its files are in the bucket yet, or still in .photos-draft/
 *   width, height  of the large one
 *   preview        the photo blurred to 20 px, a few hundred bytes in the page itself, which
 *                  stands in its place until it has loaded
 */
import { z } from 'astro/zod';

export const entry = z.object({
  id: z.string().regex(/^[0-9a-f]{12}$/),
  file: z.string(),
  uploaded: z.boolean(),
  place: z.string(),
  date: z.string().regex(/^(\d{4}-(0[1-9]|1[0-2]))?$/, { error: 'not a month like 2025-11' }),
  camera: z.string(),
  film: z.string(),
  width: z.number().positive(),
  height: z.number().positive(),
  preview: z.string().startsWith('data:image/webp;base64,'),
});

export type Entry = z.infer<typeof entry>;

/** What the editor changes: only the fields that were changed, so as not to undo a change made elsewhere. */
export const edit = entry.pick({ place: true, date: true, camera: true, film: true }).partial();

/** Newest first; without a date last. */
export const byDate = (a: Entry, b: Entry) => b.date.localeCompare(a.date);
