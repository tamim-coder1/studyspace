import { createClient } from '@supabase/supabase-js';

const projectUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

function validProjectUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname));
  } catch {
    return false;
  }
}

export const supabaseConfigured = Boolean(
  validProjectUrl(projectUrl) && anonKey.length > 20 && !anonKey.includes('YOUR_') && !projectUrl.includes('YOUR_PROJECT'),
);
export const supabase = supabaseConfigured
  ? createClient(projectUrl, anonKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
        persistSession: true,
      },
      global: {
        headers: { 'X-Client-Info': 'studyspace-web' },
      },
    })
  : null;

export const setupMessage = 'Secure accounts and rooms are not connected yet. Add your Supabase project URL and anon key to the local environment, then apply the included SQL migration.';
