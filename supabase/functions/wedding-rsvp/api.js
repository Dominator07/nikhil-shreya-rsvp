import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { createWorkbook } from './workbook.js';

const sessionDuration = 8 * 60 * 60;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const forbiddenNameCharacters = /[\p{Cc}\p{Cs}\ufffe\uffff]/u;
const sizeLimit = 32_768;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function jsonBody(req) {
  if (req.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new RequestError(415, 'Please submit the form again.');
  }
  if (Number(req.headers.get('content-length')) > sizeLimit) {
    throw new RequestError(413, 'That reply is too large.');
  }
  const chunks = [];
  let size = 0;
  try {
    if (!req.body) throw new Error('Missing body');
    for await (const chunk of req.body) {
      size += chunk.length;
      if (size > sizeLimit) throw new RequestError(413, 'That reply is too large.');
      chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(400, 'Please submit the form again.');
  }
}

function readResponse(body) {
  const { fullName, attendance, additionalGuests } = body ?? {};
  if (!['attending', 'declined'].includes(attendance)) {
    throw new RequestError(400, 'Please select an attendance option and try again.');
  }
  if (!Number.isInteger(additionalGuests) || additionalGuests < 0 || additionalGuests > 30
      || (attendance === 'declined' && additionalGuests !== 0)) {
    throw new RequestError(400, 'Please enter a whole number from 0 to 30 for additional guests.');
  }
  const name = typeof fullName === 'string' ? fullName.trim() : '';
  if (!name || name.length > 120 || forbiddenNameCharacters.test(name)) {
    throw new RequestError(400, 'Please enter a valid full name.');
  }
  return { full_name: name, attendance, additional_guests: additionalGuests };
}

const digest = (text) => createHash('sha256').update(text).digest();
const sameValue = (first, second) => timingSafeEqual(digest(first), digest(second));

function guestAccess(req) {
  const credential = req.headers.get('authorization')?.match(/^Bearer ([0-9a-f-]+)\.([0-9a-f]{64})$/i);
  if (!credential || !uuidPattern.test(credential[1])) {
    throw new RequestError(401, 'This browser doesn’t have access to that RSVP.');
  }
  return { id: credential[1].toLowerCase(), edit_key_hash: digest(credential[2].toLowerCase()).toString('hex') };
}

export function createApi({ storage, password, secret, browserOrigin, requireOrigin = false }) {
  const allowedOrigins = new Set((browserOrigin ?? '').split(',').map((value) => value.trim()).filter(Boolean));
  const configured = typeof password === 'string' && password.length >= (requireOrigin ? 20 : 1)
    && typeof secret === 'string' && secret.length >= 32;
  const sign = (value) => createHmac('sha256', secret).update(value).digest('base64url');
  const cookieName = 'wedding_preview_session';
  const cookie = (value, maxAge) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}`;

  function signedIn(req) {
    if (!configured) return false;
    const value = requireOrigin
      ? req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
      : req.headers.get('cookie')?.match(new RegExp(`(?:^|;\\s*)${cookieName}=([^;]*)`))?.[1];
    const parts = value?.match(/^(\d{10})\.([\w-]{43})$/);
    return Boolean(parts && Number(parts[1]) > Date.now() / 1000 && sameValue(sign(parts[1]), parts[2]));
  }

  return async function handleApi(req, route) {
    const headers = new Headers({
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow, noarchive',
      'X-Content-Type-Options': 'nosniff',
    });
    const empty = (status) => new Response(null, { status, headers });
    const json = (status, value) => {
      headers.set('Content-Type', 'application/json; charset=utf-8');
      return new Response(JSON.stringify(value), { status, headers });
    };
    const origin = req.headers.get('origin');

    try {
      if (requireOrigin) {
        headers.set('Vary', 'Origin');
        if (!allowedOrigins.has(origin)) throw new RequestError(403, 'Open the official RSVP page.');
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
        if (req.method === 'OPTIONS') return empty(204);
      } else if (req.method !== 'GET' && req.headers.get('sec-fetch-site') === 'cross-site') {
        throw new RequestError(403, 'Please open the RSVP page directly.');
      }

      if (route === 'session' && req.method === 'DELETE') {
        if (!requireOrigin) headers.set('Set-Cookie', cookie('', 0));
        return empty(204);
      }
      if (route === 'session' && req.method === 'POST') {
        if (!configured) throw new RequestError(503, 'Host sign-in is unavailable.');
        const body = await jsonBody(req);
        if (typeof body?.password !== 'string' || !sameValue(body.password, password)) {
          throw new RequestError(401, 'That password didn’t match.');
        }
        const expires = String(Math.floor(Date.now() / 1000) + sessionDuration);
        const token = `${expires}.${sign(expires)}`;
        if (requireOrigin) return json(200, { token });
        headers.set('Set-Cookie', cookie(token, sessionDuration));
        return empty(204);
      }
      if (route === 'rsvps' && req.method === 'POST') {
        const access = guestAccess(req);
        const response = readResponse(await jsonBody(req));
        const saved = await storage.save({ ...access, ...response });
        if (!saved) throw new RequestError(409, 'This RSVP couldn’t be saved. Please reload and try again.');
        return json(201, { response: saved });
      }
      if (route === 'rsvps' && req.method === 'PATCH') {
        const access = guestAccess(req);
        const response = readResponse(await jsonBody(req));
        const saved = await storage.update(access, { ...response, updated_at: new Date().toISOString() });
        if (!saved) throw new RequestError(404, 'This RSVP is no longer on the list. Reload the page to send a new one.');
        return json(200, { response: saved });
      }
      if (route === 'rsvps' && req.method === 'DELETE') {
        if (!signedIn(req)) throw new RequestError(401, 'Please sign in.');
        const body = await jsonBody(req);
        if (body?.confirmReset !== true) throw new RequestError(400, 'Please confirm that you want to delete all responses.');
        await storage.clear();
        return empty(204);
      }
      if (route === 'rsvps' && req.method === 'GET') {
        const params = new URL(req.url).searchParams;
        if (params.get('mine') === '1') {
          const response = await storage.find(guestAccess(req));
          if (!response) throw new RequestError(404, 'There’s no saved RSVP for this browser.');
          return json(200, { response });
        }
        if (!signedIn(req)) throw new RequestError(401, 'Please sign in.');
        const responses = await storage.list();
        if (params.get('download') === 'xlsx') {
          headers.set('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          headers.set('Content-Disposition', 'attachment; filename="wedding-rsvps.xlsx"');
          return new Response(createWorkbook(responses), { headers });
        }
        return json(200, { responses });
      }
      headers.set('Allow', route === 'session' ? 'POST, DELETE' : 'GET, POST, PATCH, DELETE');
      throw new RequestError(405, 'Method not allowed.');
    } catch (error) {
      if (error instanceof RequestError) return json(error.status, { error: error.message });
      console.error('Wedding RSVP request failed:', error.message);
      return json(503, { error: 'Wedding RSVPs are temporarily unavailable. Please try again.' });
    }
  };
}
