/**
 * The photo editor: while `npm run dev` runs, /photos/edit/ lists the photos in
 * src/data/photos.json with a form for each, and saves what is written there to the file.
 * It is not part of the built site. The page is photo-editor.html, next to this file.
 *
 *   GET  /photos/edit/           the page
 *   GET  /photos/edit/photos     the photos, newest first, each with `thumb`, where its thumbnail is
 *   PUT  /photos/edit/photos/<id>   the fields of that photo that were changed: place, date, camera, film
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import type { AstroIntegration } from 'astro';
import { z } from 'astro/zod';
import { byDate, edit, entry } from '../lib/photo-entry';
import { site } from '../data/site';

const PAGE = new URL('./photo-editor.html', import.meta.url);
const FILE = path.resolve('src/data/photos.json');

const read = () => z.array(entry).parse(JSON.parse(readFileSync(FILE, 'utf8')));

function send(res: ServerResponse, status: number, body: string, type = 'application/json') {
  res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
  res.end(body);
}

async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const url = new URL(req.url ?? '/', 'http://localhost').pathname;
  if (url === '/photos/edit') {
    res.writeHead(301, { location: '/photos/edit/' });
    return res.end();
  }
  if (req.method === 'GET' && url === '/photos/edit/') return send(res, 200, readFileSync(PAGE, 'utf8'), 'text/html');

  if (req.method === 'GET' && url === '/photos/edit/photos') {
    const drafts = `/@fs${path.resolve('.photos-draft')}`;
    const photos = read()
      .sort(byDate)
      .map((p) => ({ ...p, thumb: `${p.uploaded ? site.photosBase : drafts}/t/${p.id}.webp` }));
    return send(res, 200, JSON.stringify(photos));
  }

  const id = /^\/photos\/edit\/photos\/([0-9a-f]{12})$/.exec(url)?.[1];
  if (req.method === 'PUT' && id) {
    let body = '';
    for await (const chunk of req) body += chunk;
    const change = edit.safeParse(JSON.parse(body || '{}'));
    const issue = change.error?.issues[0];
    if (issue) return send(res, 400, JSON.stringify({ error: `${issue.path.join('.')}: ${issue.message}` }));
    // read again just before writing: `npm run photos:add` may have added photos meanwhile
    const photos = read();
    const photo = photos.find((p) => p.id === id);
    if (!photo) return send(res, 404, JSON.stringify({ error: 'This photo is not in photos.json any more; reload the page.' }));
    Object.assign(photo, change.data!);
    writeFileSync(FILE, JSON.stringify(photos, null, 2) + '\n');
    return send(res, 200, '{}');
  }
  next();
}

export default function photoEditor(): AstroIntegration {
  return {
    name: 'photo-editor',
    hooks: {
      'astro:config:setup': ({ command, updateConfig, logger }) => {
        if (command !== 'dev') return;
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'photo-editor',
                configureServer(server) {
                  server.middlewares.use((req, res, next) => void handle(req, res, next).catch(next));
                },
              },
            ],
          },
        });
        logger.info('Write about the photos at /photos/edit/');
      },
    },
  };
}
