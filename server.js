import { randomBytes } from 'node:crypto';
import { createReadStream, mkdirSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Readable } from 'node:stream';
import { createApi } from './supabase/functions/wedding-rsvp/api.js';

const databaseDir = new URL('./.data/', import.meta.url);
mkdirSync(databaseDir, { recursive: true });
const database = new DatabaseSync(new URL('wedding-rsvps.sqlite', databaseDir));
database.exec('PRAGMA journal_mode = WAL; BEGIN IMMEDIATE');
const hasLegacyGuests = database.prepare('PRAGMA table_info(wedding_day_rsvps)').all()
  .some((column) => column.name === 'guests');
if (hasLegacyGuests) database.exec('ALTER TABLE wedding_day_rsvps RENAME TO wedding_day_rsvps_legacy');
database.exec(`
  CREATE TABLE IF NOT EXISTS wedding_day_rsvps (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    attendance TEXT NOT NULL CHECK (attendance IN ('attending', 'declined')),
    additional_guests INTEGER NOT NULL CHECK (additional_guests BETWEEN 0 AND 30),
    submitted_at TEXT NOT NULL,
    CHECK (attendance = 'attending' OR additional_guests = 0)
  );
`);
if (hasLegacyGuests) {
  database.exec(`
    INSERT INTO wedding_day_rsvps (id, full_name, attendance, additional_guests, submitted_at)
    SELECT id, full_name, attendance, json_array_length(guests), submitted_at
    FROM wedding_day_rsvps_legacy;
    DROP TABLE wedding_day_rsvps_legacy;
  `);
}
const columns = database.prepare('PRAGMA table_info(wedding_day_rsvps)').all();
for (const name of ['edit_key_hash', 'updated_at']) {
  if (!columns.some((column) => column.name === name)) {
    database.exec(`ALTER TABLE wedding_day_rsvps ADD COLUMN ${name} TEXT`);
  }
}
database.exec('COMMIT');
const responseFields = 'id, full_name, attendance, additional_guests, submitted_at, updated_at';
const insert = database.prepare(`
  INSERT INTO wedding_day_rsvps (id, full_name, attendance, additional_guests, submitted_at, edit_key_hash)
  VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING
`);
const select = database.prepare(`SELECT ${responseFields} FROM wedding_day_rsvps ORDER BY submitted_at DESC, id DESC`);
const find = database.prepare(`SELECT ${responseFields} FROM wedding_day_rsvps WHERE id = ? AND edit_key_hash = ?`);
const update = database.prepare(`
  UPDATE wedding_day_rsvps
  SET full_name = ?, attendance = ?, additional_guests = ?, updated_at = ?
  WHERE id = ? AND edit_key_hash = ?
  RETURNING ${responseFields}
`);
const clear = database.prepare('DELETE FROM wedding_day_rsvps');
const api = createApi({
  password: process.env.HOST_PASSWORD || 'wedding-preview',
  secret: process.env.SESSION_SECRET || randomBytes(32).toString('hex'),
  storage: {
    save(entry) {
      insert.run(entry.id, entry.full_name, entry.attendance, entry.additional_guests, new Date().toISOString(), entry.edit_key_hash);
      return find.get(entry.id, entry.edit_key_hash);
    },
    find(access) {
      return find.get(access.id, access.edit_key_hash);
    },
    update(access, entry) {
      return update.get(entry.full_name, entry.attendance, entry.additional_guests, entry.updated_at, access.id, access.edit_key_hash);
    },
    list() {
      return select.all();
    },
    clear() {
      clear.run();
    },
  },
});

const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
};
const pages = { '/': '/index.html', '/host': '/host.html' };
const apiRoutes = new Map([['/api/rsvps', 'rsvps'], ['/api/session', 'session']]);
const server = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const route = apiRoutes.get(pathname);
  if (route) {
    const options = { method: req.method, headers: req.headers };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      options.body = Readable.toWeb(req);
      options.duplex = 'half';
    }
    const response = await api(new Request(new URL(req.url, 'http://localhost'), options), route);
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(response.body ? Buffer.from(await response.arrayBuffer()) : undefined);
    return;
  }
  if (pathname === '/host/') {
    res.writeHead(308, { Location: '/host' }).end();
    return;
  }

  const path = pages[pathname] || pathname;
  const contentType = contentTypes[extname(path)];
  const file = new URL(`./public${path}`, import.meta.url);
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (pathname === '/host' || path === '/host.html') res.setHeader('Cache-Control', 'no-store');

  if (contentType && /^\/(?:images\/)?[\w-]+\.[a-z]+$/.test(path) && ['GET', 'HEAD'].includes(req.method)) {
    try {
      const { size } = await stat(file);
      res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': size });
      if (req.method === 'HEAD') res.end();
      else createReadStream(file).on('error', () => res.destroy()).pipe(res);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') console.error('Couldn’t serve preview file:', error.code);
    }
  }
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Page not found.');
});

const port = Number(process.env.PORT || 4317);
server.listen(port, '127.0.0.1', () => {
  console.log(`Wedding RSVP preview http://127.0.0.1:${server.address().port}/`);
  console.log(`Host dashboard http://127.0.0.1:${server.address().port}/host`);
});
