# Backend architecture

## Identity and data access

Supabase Auth provides sessions. `src/proxy.ts` refreshes session cookies. Protected reads and writes resolve the current user through `src/lib/auth.ts`, which verifies the session with Supabase and provisions the corresponding Prisma user on first access. Prisma connects to PostgreSQL from the server.

Public proposal listings and reviews use selected fields. Profiles show private contact details and hidden skills to the profile owner. Keep filtering at the server boundary. Audit Supabase grants and RLS in each environment, because Prisma's server connection uses its own database role.

## Exchange lifecycle

- `proposal-actions.ts` handles the dashboard proposal form and owner edits and deletion. `proposals.ts` implements public search and proposal queries.
- `applications.ts` creates and tracks applications. Proposal owners can accept a participant through `createSwapFromApplication` in `swaps.ts`.
- Swap actions check participation before updating progress or cancelling. When both participants mark a swap complete it becomes reviewable.
- `messages.ts` checks swap participation before reading or sending messages. Notification actions scope reads and read-status updates to the signed-in user.
- `reviews.ts` handles reviews and reputation. `skills.ts` handles profile skill management.

The landing chat assistant uses local rules and selected database lookups. User messaging in a swap is a separate feature.

## Caching and operations

Public proposals, leaderboard entries, profiles, and public reviews have distinct cache lifetimes. Keep authorization outside shared cache callbacks and invalidate the relevant cache when a write changes cached data. Use observed query times and payload sizes to guide performance changes. Keep large avatar data out of shared aggregate caches.

See the [deployment guide](../DEPLOYMENT.md#database) for schema setup and the [email guide](email.md) for notification delivery.
