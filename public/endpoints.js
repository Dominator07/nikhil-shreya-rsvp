import { supabaseFunction } from './hosting.js';

export const pageUrl = new URL('./', import.meta.url);
export const usesSupabase = Boolean(supabaseFunction);

export function apiUrl(route, query = '') {
  const base = supabaseFunction || new URL('api/', pageUrl);
  const url = new URL(route, base);
  url.search = query;
  return url;
}
