import { writeFileSync } from 'node:fs';

const project = new URL(process.env.RSVP_SUPABASE_PROJECT_URL || 'https://siaaawqftyqfcrgjzdww.supabase.co');
if (project.protocol !== 'https:' || !/^[a-z0-9-]+\.supabase\.co$/.test(project.hostname)) {
  throw new Error('Set RSVP_SUPABASE_PROJECT_URL to the Supabase project HTTPS URL.');
}

const endpoint = new URL('/functions/v1/wedding-rsvp/', project);
const configFile = new URL('../public/hosting.js', import.meta.url);
writeFileSync(configFile, `export const supabaseFunction = ${JSON.stringify(endpoint.href)};\n`);
