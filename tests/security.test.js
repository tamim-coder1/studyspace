import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('browser UI avoids HTML-string insertion and inline handlers', async () => {
  const [app, accounts, rooms, html] = await Promise.all([
    read('app.js'), read('accounts.js'), read('rooms.js'), read('index.html'),
  ]);
  for (const source of [app, accounts, rooms]) {
    assert.doesNotMatch(source, /\.innerHTML\s*=/);
    assert.doesNotMatch(source, /\beval\s*\(/);
  }
  assert.doesNotMatch(html, /\bon(?:click|load|error)\s*=/i);
});

test('database migration applies RLS and guarded invite/approval RPCs', async () => {
  const sql = await read('supabase/migrations/202612130001_init_studyspace.sql');
  for (const table of ['profiles', 'rooms', 'room_members', 'room_invites']) {
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`, 'i'));
  }
  for (const fn of ['create_private_room', 'create_room_invite', 'request_room_access', 'review_room_request', 'revoke_room_invite', 'leave_private_room', 'delete_private_room']) {
    assert.match(sql, new RegExp(`function public\\.${fn}\\(`, 'i'));
  }
  assert.match(sql, /token_hash text not null unique/i);
  assert.match(sql, /gen_random_bytes\(32\)/i);
  assert.match(sql, /expires_at > now\(\)/i);
  assert.match(sql, /status = 'pending'/i);
  assert.match(sql, /visibility text not null default 'private'/i);
});

test('Vercel config sets restrictive response headers and env examples do not contain service keys', async () => {
  const vercel = JSON.parse(await read('vercel.json'));
  const headers = vercel.headers[0].headers;
  const csp = headers.find((header) => header.key === 'Content-Security-Policy')?.value || '';
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.ok(headers.some((header) => header.key === 'X-Content-Type-Options'));
  const env = await read('.env.example');
  assert.match(env, /VITE_SUPABASE_ANON_KEY/);
  assert.doesNotMatch(env, /service_role|SERVICE_ROLE/i);
});
