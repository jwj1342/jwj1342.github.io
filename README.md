# wenjia.me

Personal site of Wenjia Jiang: homepage, publications, blog and photo wall.
Built with [Astro](https://astro.build), deployed to Cloudflare Workers as static assets.
The only server-side code is a small Worker behind `/api/*` (`worker/index.ts`) that keeps
the visitor log in a D1 database.

## Develop

```bash
npm install
npm run dev        # http://localhost:4321
npm run check      # type and template check
npm run build      # production build into dist/
```

Requires Node 22.12 or newer.

## Edit content

| What | Where |
| --- | --- |
| Name, headline, links | `src/data/site.ts` |
| Homepage intro paragraph | `src/pages/index.astro` |
| Publications | `src/content/publications/*.md` (set `featured: true` to show one on the homepage) |
| Blog posts | `src/content/blog/*.md` or `.mdx` |
| Misc page | `src/content/pages/misc.md` (plain Markdown) |
| Career timeline (homepage) | `src/data/career.ts` |
| Life achievements (Misc) | `src/data/achievements.json`; icons in `src/data/pixel-icons.ts` |
| Footprints globe (Misc) | `src/data/footprints.json`: one line per place |
| Photos | `src/data/photos.json`; see "Add photos" below |
| Visitor map (homepage) | drawn from the visitor log; nothing to edit. See "Visitors and logs" below |
| Pop Cat (chat in the corner) | `src/data/popcat.ts`: model, one-tap questions, extra facts, pronouns |
| CV | `public/files/CV_Wenjia_Jiang.pdf` (keep the file name; it is linked from outside) |

### Write a blog post

Create `src/content/blog/my-post.md`:

```md
---
title: My post
description: One sentence for the list page and link previews.
date: 2026-12-01
lang: en        # or zh
draft: true     # visible in `npm run dev` only; remove to publish
---

Markdown here. Code blocks, tables and LaTeX math ($inline$ and $$display$$) work.
```

A code block marked `mermaid` is drawn as a diagram (flowcharts and the like, in the
site's colours; see `src/scripts/mermaid-blocks.ts`). Raw HTML works too, and two small
helpers are styled in `src/styles/prose.css`: `<div class="swatches">` for a row of colour
chips and `<div class="specimen">` for typeface samples. `building-this-site.md` uses all
three.

### Translate posts (中文 ↔ English)

Write each post once, in either language, and set `lang: zh` or `lang: en`. Then run:

```bash
npm run translate                 # every post that is new or has changed
npm run translate -- my-post      # just one post
npm run translate -- --force      # redo even if the source is unchanged
```

This writes the other-language version to `src/content/blog-i18n/` using Cloudflare
Workers AI (it reuses your `npx wrangler login`). Readers switch with the 中文 / EN control
on the blog; the site remembers their choice. A post without a translation is simply shown
in its own language.

Translations are plain Markdown: review them, fix anything that reads badly, and commit.
Add `locked: true` to a translation's front matter to stop the script from overwriting
your edits when the source post changes.

### Footprints and achievements

Both are plain JSON files; no code needs to be touched. The build checks them, and a
mistake (a missing field, a kind or icon that does not exist) stops it with a message
that names the entry.

A place on the globe is one line in `src/data/footprints.json`, newest first:

```json
{"place": "Singapore", "country": "Singapore", "lat": 1.3521, "lon": 103.8198, "when": "2026", "kind": "base", "purpose": "Working"}
```

`kind` is `conference`, `base` (lived, studied or worked) or `trip`; `when` and `photo`
are optional. Look the coordinates up on any map (north and east are positive). The list
beside the globe scrolls inside itself once it is taller than the globe.

`src/data/achievements.json` has the same shape as the board: `story` is the main line
and `sideQuests` the rest, and achievements unlocked from another are nested in its
`children`.

```json
{
  "title": "First preprint",
  "description": "Put a first-author paper on arXiv.",
  "when": "2024",
  "done": true,
  "icon": "scroll",
  "children": []
}
```

`done: false` shows it as locked; `secret: true` hides a locked one's text; `xp` is what
it is worth (100 if left out). `icon` is one of pickaxe, axe, sword, book, gem, star, cap,
cup, map, mic, note, news, scroll. The fields are described in full at the top of
`src/data/footprints.ts` and `src/data/achievements.ts`.

### Add photos

Photos live in the R2 bucket `wenjia-photos` (served from `photos.wenjia.me`), not in git.
Putting some on the wall takes three steps:

```bash
npm run photos:add -- ~/Pictures/some-folder    # 1. prepare them as drafts; uploads nothing
npm run dev                                     # 2. see them on the wall, write titles and texts
npm run photos:publish                          # 3. upload them, then commit and push
```

1. `photos:add` takes files and folders, also as Windows paths in quotes, and reads JPEG,
   PNG, WebP, TIFF, AVIF and HEIC (iPhone). It makes a thumbnail and a large WebP of each,
   without the location data, and fills in what the photo knows: date, camera, and the title
   and description given in a photo app. A file with a name of its own ("River in fog.jpg")
   gets that as its title. `--title "Caption"` and `--date 2026-07` set them for all.
2. The drafts are in `.photos-draft/` (not committed). Edit `title`, `text` and `date` in
   its `photos.json`; the page reloads when you save. To drop a draft, delete its entry.
3. `photos:publish` asks first, as uploaded photos are public. It moves the entries to
   `src/data/photos.json`; if it is interrupted, run it again. It needs
   `npx wrangler login` once.

An entry looks like this; `src/data/photos.ts` describes every field and checks them when
the site is built. `title`, `text` and `date` are yours to change at any time, also after publishing:

```json
{
  "id": "bdb25069ad6b",
  "title": "Harbour at dawn",
  "text": ["One paragraph.", "And another; for a single one the list is not needed."],
  "date": "2025-12-01T05:00",
  "camera": "FUJIFILM X-T5",
  "settings": "35mm f/2 1/500s ISO 200",
  "width": 2400,
  "height": 1600,
  "color": "#486888"
}
```

To take photos down again:

```bash
npm run photos:remove -- <id>                    # ids are in src/data/photos.json
npm run photos:remove -- --title "Placeholder"   # every photo with that title
```

The wall has two arrangements of the same photos: Surf, which loops without end, and
Timeline (`/photos/#timeline` opens it directly), which runs from the newest photo to the
oldest. The page does not scroll and has no footer. Where things are:

- `src/components/PhotoWall.astro`: the wall's markup and looks (`--card` is the size of a
  photo); `src/scripts/photo-wall.ts` moves it, `photo-ruler.ts` is the ruler under Timeline
- `src/components/PhotoViewer.astro` and `src/scripts/photo-viewer.ts`: the window
- `src/pages/photos.astro`: connects the two

### Pop Cat

The cat in the bottom-left corner opens a chat with a small language model that runs in
the visitor's own browser (WebLLM on WebGPU). There is no AI server and no API key; the
questions and answers are written to the visitor log (the chat panel says so). Nothing
is downloaded until the visitor sends a first question; the weights (about 430 MB) then
come from our own R2 bucket at `models.wenjia.me` and stay in that browser's cache, so
each visitor downloads them once. Phones and tablets can be given a different model
(`phoneModel`); at present it is the same one.

What the cat knows is generated at build time from the site's own data
(`src/pages/chat-profile.json.ts`), so editing your career, papers or achievements updates
the cat too.

To change the model, pick ids from WebLLM's model list, copy them to the bucket, then set
them in `src/data/popcat.ts`:

```bash
npm run model:mirror -- <model id> <fallback model id>
```

To try a model without copying or editing anything, open a page with
`?popcat-model=<WebLLM model id>` added to its address (it is then fetched from Hugging Face).

## Visitors and logs

Every page reports to the site's own server that it was opened (`src/scripts/track.ts`
sends to `/api/log`, handled by `worker/index.ts`), and Pop Cat reports each question and
its answer. It is all stored in the D1 database `wenjia-me`; nothing goes to another
company, no cookie is set and no IP address is kept. The location is the city that
Cloudflare reports for the request.

`/api/*` accepts requests only from the site's own pages, and about 60 a minute from one
visitor (the `ratelimits` entry in `wrangler.jsonc`); beyond that it answers 429 and
records nothing. Cloudflare enforces that limit loosely, so it slows a flood down rather
than stopping it.

### When the log needs attention

Once a day (09:00 in Beijing) the Worker checks the database, and emails the address in
`src/data/site.ts` if it is more than 80% full (the free plan allows 500 MB) or if more
than 5,000 log lines were written in the last 24 hours. The thresholds are at the top of
the daily check in `worker/index.ts`. When that email arrives:

```bash
npm run logs:export     # save everything to logs-backup.sql (not committed)
npx wrangler d1 execute wenjia-me --remote --command "DELETE FROM events WHERE ts < '2026-01-01'"   # then delete what is older than a date
```

If the free plan's daily write limit (100,000 rows) is ever reached, nothing more is
logged until 00:00 UTC; the site itself is not affected.

The email is sent with Cloudflare Email Service: wenjia.me must be onboarded there and
the recipient address verified (dashboard: Compute > Email Service > Email Routing).

| Table | What is in it |
| --- | --- |
| `page_views` | time (UTC), city, country, page, seconds on screen, where the visitor came from, phone or desktop, browser language, session |
| `chat_log` | time, city, country, question, answer, page, model, session |
| `places` | one row per city with its number of visits; the homepage map is drawn from this |

`session` is a random id that lasts as long as one browser tab: rows with the same
session are one visit, so sorting by time shows the path a visitor took.

To read the log, open the Cloudflare dashboard, go to Storage & databases > D1 >
`wenjia-me`, and pick a table. Or from here:

```bash
npm run logs:views    # the 50 latest page views
npm run logs:chat     # the 50 latest questions to Pop Cat
npx wrangler d1 execute wenjia-me --remote --command "SELECT path, COUNT(*) AS views FROM page_views GROUP BY path ORDER BY views DESC"
```

To keep your own visits out of it, open any page once with `?track=off` added to its
address, in each browser you use (`?track=on` undoes it).

The tables are defined in `migrations/`. After adding a migration file there, run
`npm run db:migrate` before pushing the code that needs it.

To try the server-side part on your own computer (`npm run dev` does not run it):

```bash
npx wrangler d1 migrations apply wenjia-me --local   # once
npm run build && npx wrangler dev                     # http://localhost:8787, with a local test database
```

## Deploy

Pushing to `master` on GitHub deploys the site: Cloudflare (Workers Builds, set up on the
Worker under Settings > Builds) checks out the commit, runs `npm run build`, then
`npx wrangler deploy`. The Node version it builds with is the one in `.nvmrc`.

To deploy from your own computer instead, without waiting for a push:

```bash
npm run deploy     # astro build && wrangler deploy
```

This publishes to https://wenjia.me straight away. To try a change on a separate address
first, without touching the live site:

```bash
npm run build && npx wrangler versions upload --preview-alias try
```

and open `https://try-wenjia-me.<account>.workers.dev`. `www.wenjia.me` is redirected to
`wenjia.me` by a redirect rule on the Cloudflare zone.

The life achievements board on the Misc page borrows its idea and part of its code from
He Geng's [life-achievements](https://github.com/genghe02/life-achievements), with thanks.

Old Jekyll URLs are redirected by `public/_redirects`. The previous Jekyll site is kept on
the `legacy-jekyll` branch.

The old address https://jwj1342.github.io is served by GitHub Pages from the
`github-pages-redirect` branch, which holds only two pages that send visitors to the same
address on wenjia.me.
