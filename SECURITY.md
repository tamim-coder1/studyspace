# Security review and deployment checklist

## Current state

This project is a browser app backed by Supabase. Auth, profiles, and private-room operations are wired to Supabase APIs; they are deliberately disabled unless `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are configured. The Supabase migration must also be applied. Until those steps are done, sign-in and room access are **not live**; the UI reports the setup requirement instead of pretending to secure data.

The browser receives only the Supabase anon/public key. It is not a secret. The service-role key must never be placed in a `VITE_` variable, browser bundle, source file, or chat.

## Authorization controls in the migration

- RLS is enabled for profiles, rooms, room memberships, and invite records.
- Profile visibility defaults to private. Public profiles are selectable only under the public visibility policy; room-member visibility uses approved shared membership.
- Direct room and membership writes are withheld from client roles. Mutations use authenticated `SECURITY DEFINER` RPCs with fixed search paths and explicit ownership checks. RLS helper functions live in a non-exposed `private` schema (granting only the schema/function access needed by authenticated policy evaluation).
- Private room rows are readable only by the owner or approved members; pending invite requests do not grant room access.
- Invites use 256-bit random tokens. Only SHA-256 hashes are stored; links expire after seven days, can be revoked, and cap at 50 requests. Joining records a pending request; the host explicitly approves or declines.
- UI rendering uses text nodes for user-provided content; browser code does not interpolate user content into HTML.

## Headers and browser surface

`vercel.json` adds a restrictive Content Security Policy, HTTPS, clickjacking, MIME-sniffing, referrer, opener, and permissions headers. The app makes no third-party font or script requests. The CSP `connect-src` permits Supabase's standard `*.supabase.co` API host; if you configure a custom Supabase domain, allow only that exact host.

## Must complete before production

1. Apply the SQL migration and inspect it in the actual Supabase project; migrations are not executed by Vercel.
2. Configure Supabase Auth email verification, SMTP, password policy, Site URL, and exact local/production redirect allowlists.
3. Add only the project URL and anon/public key to Vercel environment variables. Keep service-role credentials out of this app.
4. Test signup, verification, password reset, signout, profile visibility as anon/member/nonmember, invite expiry/revocation, pending requests, host approval/decline, leave, and deletion using separate test accounts.
5. Confirm database RLS in Supabase's policy tools and run tests against staging before real users. The repo's automated tests cover timer logic and static security invariants; they do not replace hosted integration tests.
6. Configure Supabase backups, abuse/rate limits, and an email provider appropriate for production. Consider adding server-side rate limiting for invite requests if room abuse becomes a concern.

Tasks, timer settings, and the small session counter remain local browser convenience data; do not store sensitive information in them. This review is a security-oriented implementation pass, not a formal penetration test or guarantee.
