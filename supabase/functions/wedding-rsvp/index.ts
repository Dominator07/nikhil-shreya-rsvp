import { createApi } from './api.js';
import { createStorage } from './production.js';

const secretKeys = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}');
const api = createApi({
  storage: createStorage({
    SUPABASE_URL: Deno.env.get('SUPABASE_URL'),
    SUPABASE_SERVER_KEY: secretKeys.default || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),
  }),
  password: Deno.env.get('RSVP_HOST_PASSWORD'),
  secret: Deno.env.get('RSVP_SESSION_SECRET'),
  browserOrigin: Deno.env.get('RSVP_SITE_ORIGIN'),
  requireOrigin: true,
});

Deno.serve((request) => {
  const route = new URL(request.url).pathname.split('/').at(-1);
  if (route !== 'session' && route !== 'rsvps') return new Response('Page not found.', { status: 404 });
  return api(request, route);
});
