# Deploying SkillTrade to Vercel

Use the Next.js preset and Node.js 24. The install hook generates Prisma Client. Set the public environment variables before building so the browser and server use the same configuration. Run lint, typecheck, tests, the secret scanner, and a production build before promoting an environment.

## Environment variables

| Variable | Usage |
| --- | --- |
| `DATABASE_URL` | Prisma runtime connection. Use a private PostgreSQL role with explicit application-table privileges. On Vercel, use the Supabase transaction pooler with TLS and Prisma pooler parameters. |
| `DIRECT_URL` | Direct or Supabase session-pooler connection for Prisma tooling. Use a schema owner or approved migration role. |
| `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project URL and public client key. Use separate staging settings. |
| `NEXT_PUBLIC_APP_URL` | Approved HTTPS origin for this deployment, including Preview. Provide only scheme and host with an optional port. Local development defaults to `http://localhost:3000`. |
| `RESEND_API_KEY` and `RESEND_FROM_EMAIL` | A server-only sending key and the bare From address on a verified Resend domain. Leave SDK debug logging disabled. |
| `CONTACT_EMAIL` | Recipient mailbox for contact submissions. |
| `CRON_SECRET` | Random server-only bearer credential for the scheduled function. Use at least 32 random characters. |
| `RATE_LIMIT_SECRET` | Separate server-only secret of at least 32 characters. Used to hash contact and chat rate-limit identifiers. |
| `NEXT_PUBLIC_SUPPORT_EMAIL` | Optional public mailbox for report links. The contact form is the fallback. |
| `UNSPLASH_ACCESS_KEY` | Server-side key for proposal image search. |

Use [.env.example](.env.example) for local settings. Configure each approved origin and its `/api/auth/callback` path in Supabase Auth. Open the application on that same origin when testing signup so PKCE cookies are available at the callback. Keep production credentials outside local tests. [Supabase Prisma setup](https://supabase.com/docs/guides/database/prisma)

## Database

Prisma CLI and Client are pinned to 5.22.0. Keep `url` and `directUrl` in the datasource block. The VS Code workspace pins Prisma's schema-compatible v6 language server. Validate with the project's CLI.

1. Back up staging and confirm that the database URLs point to staging. On an empty database, run `npx prisma migrate deploy`. On a pre-existing database without migration history, compare the live application schema to `0_init` before using `npx prisma migrate resolve --applied 0_init`. Apply or baseline the earlier reminder delivery migration according to observed schema state. [Prisma baselining](https://www.prisma.io/docs/orm/prisma-migrate/workflows/baselining)
2. Check for duplicate active swaps grouped by proposal ID and duplicate reviews grouped by swap ID and author ID before applying the integrity migration. That migration stops on duplicates and leaves existing rows intact. Investigate and resolve those rows on staging with a business-approved correction. Also review existing self-swaps and out-of-range reviews before validating the new check constraints against historical rows.
3. The migration revokes direct app-table access from `PUBLIC`, Supabase `anon`, and `authenticated`. Verify the runtime PostgreSQL role still has explicit privileges and test the Supabase Data API, including custom grants, views, and functions outside the Prisma schema. The application uses Supabase Auth and accesses app tables through Prisma.
4. Apply migrations before enabling the scheduler. Inspect pending unread counts and prior reminder delivery before turning it on. The migration preserves any recorded sent timestamps, while older deliveries without a timestamp may still be eligible.
5. For an application rollback, pause the scheduler and allow active requests to finish. Keep the additive tables, claims and sent timestamps while rolling the application back. Review the prior release’s notification behavior before re-enabling jobs. Restore from an approved backup or use a reviewed corrective migration if database rollback is necessary. Record existing grants before rollout and review any grant restoration explicitly.

For automated integration checks, create a disposable loopback database named `skilltrade_*test`, apply the migrations there, then run `TEST_DATABASE_URL=<local-test-connection-string> npm test`. The suite refuses a non-loopback or differently named database. It mocks Resend and uses generated test identities.

## Domains and email DNS

The canonical domain decision is pending. The existing CNAME is preserved. Set `NEXT_PUBLIC_APP_URL` to the approved origin and configure the matching Vercel domain, Supabase callback allowlist, and Resend sender verification. Verify the From domain and required DNS records in the Resend dashboard. [Resend domain verification](https://resend.com/docs/dashboard/domains/introduction)

Both robots files are retained. The static `public/robots.txt` currently wins and omits a sitemap directive. After selecting the canonical domain, remove the static file with approval so the application can advertise the configured sitemap, or explicitly set the same canonical sitemap URL in the retained static file. The sitemap contains public pages and excludes dashboards and profiles.

## Scheduled email

The checked-in Vercel cron runs every ten minutes. This legacy cron configuration requires Pro or Enterprise. Hobby legacy Cron Jobs support daily execution, and Hobby Vercel Schedules have a fifteen-minute minimum with jitter. Verify the project plan before deploying. For a plan that cannot run this schedule, omit the `crons` entry from that deployment and use an external scheduler that invokes the same HTTPS route every ten minutes with an Authorization bearer header. Store `CRON_SECRET` in the scheduler's secret store. Keep a single scheduler enabled per environment. [Vercel Cron limits](https://vercel.com/docs/schedules/cron-jobs/usage-and-pricing), [Vercel Schedules limits](https://vercel.com/docs/schedules/limits)

See the [email operations guide](docs/email.md) for retry behavior and verification. Run two-account staging checks for registration, proposals, applications, swaps, chat and notification visibility before launch.
