# Studyspace

A Vercel-ready study timer with a liquid-glass interface, flip-clock display, Supabase email accounts, private study rooms, approval-based room membership, and privacy-controlled profiles.

## Local preview

```bash
npm install
npm run dev
```

Open the Vite URL shown in the terminal. `npm run build` creates the production bundle in `dist/`; Vercel is configured to build and serve that directory.

## Enable secure accounts and rooms

The auth and room UI is integrated with Supabase, but **it will remain disabled until a Supabase project is configured and the database migration is applied**.

1. Create a Supabase project.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the Supabase project settings. The anon/public key is expected to be in the browser; never use a `service_role` key here.
3. Run `supabase/migrations/202612130001_init_studyspace.sql` in the Supabase SQL editor.
4. In Supabase Auth settings, enable email/password, configure SMTP/email verification, and set the Site URL plus allowed redirect URLs to the local dev URL and the final Vercel domain.
5. In Vercel, add the same two `VITE_` variables to Development, Preview, and Production, then redeploy. If using a custom Supabase API domain, add only that exact HTTPS host to the `connect-src` directive in `vercel.json`.

Do not paste keys into source files, commit `.env.local`, or expose a Supabase service-role key in any `VITE_` variable. `vercel.json` sets a restrictive CSP and baseline security headers.

## Features

- Countdown, local clock, Pomodoro, and stopwatch; pause, resume, reset, and custom lengths
- Animated flip clock and compact/full-screen timer layouts (use **Exit mini mode** or press **Escape** to leave mini mode)
- Local task list, gentle timer sound, themes, and session counter
- Email sign-up with verification, sign-in, sign-out, and password reset
- Editable display name, username, bio, avatar accent, and profile visibility (private by default)
- Private rooms with high-entropy, expiring invites; each join request waits for host approval
- Host approval/decline, invite revocation, member lists, room leave, and room deletion

## Project structure

- `index.html`, `styles.css` — interface and responsive styling
- `app.js`, `timer-engine.js` — timer and browser features
- `accounts.js`, `rooms.js`, `supabase-client.js` — Supabase-backed account, profile, and room flows
- `supabase/migrations/` — RLS policies, constraints, and guarded room RPCs
- `vercel.json` — Vercel build, output directory, CSP, and security headers
- `tests/` — deterministic timer state-machine tests
