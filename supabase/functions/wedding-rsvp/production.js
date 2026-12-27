
const pageSize = 500;
const responseFields = 'id,full_name,attendance,additional_guests,submitted_at,updated_at';

function ownedResponse(access) {
  return new URLSearchParams({
    select: responseFields,
    id: `eq.${access.id}`,
    edit_key_hash: `eq.${access.edit_key_hash}`,
  });
}

export function createStorage({ SUPABASE_URL: base, SUPABASE_SERVER_KEY: key }) {
  async function request(params, init) {
    if (!base || !key) throw new Error('The wedding RSVP database is not configured.');
    const url = new URL('/rest/v1/wedding_day_rsvps', base);
    url.search = params;
    const result = await fetch(url, {
      ...init,
      signal: AbortSignal.timeout(12_000),
      headers: {
        apikey: key,
        ...(key.startsWith('sb_secret_') ? {} : { Authorization: `Bearer ${key}` }),
        ...init?.headers,
      },
    });
    if (!result.ok) throw new Error(`The wedding RSVP database returned HTTP ${result.status}.`);
    return result;
  }

  async function find(access) {
    const [response] = await (await request(ownedResponse(access))).json();
    return response;
  }

  return {
    async save(entry) {
      await request('on_conflict=id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify(entry),
      });
      return find(entry);
    },
    find,
    async update(access, entry) {
      const [response] = await (await request(ownedResponse(access), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify(entry),
      })).json();
      return response;
    },
    async clear() {
      await request('id=not.is.null', {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
    },
    async list() {
      const params = new URLSearchParams({
        select: responseFields,
        order: 'id.asc',
        limit: String(pageSize),
      });
      const responses = [];
      while (true) {
        const page = await (await request(params)).json();
        if (page.length === 0) break;
        responses.push(...page);
        params.set('id', `gt.${page.at(-1).id}`);
      }
      return responses.sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at));
    },
  };
}
