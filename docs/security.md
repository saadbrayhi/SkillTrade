# Security checks

Run `npm run check:secrets` on the working tree before committing. `npm run check:secrets -- --history` also scans local Git objects reachable from refs. The pull-request workflow scans the checked-out files. Findings contain paths, commit identifiers where available, and masked values. Enable repository-side push protection and provider alerts for coverage beyond these local patterns.

The history scan flagged a Resend-looking key `re_[redacted]` in `debug-resend.ts`. The historical value matches the ignored local `.env` at audit time. Commit `4f49697` added its historical blob, and `2becf20` removed it from the tree. Revoke that key in the Resend dashboard, generate a replacement, update approved environment scopes, and review provider activity. The deletion commit leaves the original historical blob reachable.

Supabase authenticates users. Application-table reads and writes use scoped Prisma actions. Keep the Prisma role private and review direct data API access, including custom database objects. Public endpoints and actions validate their inputs on the server and limit public contact and chat traffic using PostgreSQL.
