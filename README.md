# SkillTrade

SkillTrade is a peer-to-peer skill exchange. Members publish what they can teach and what they want to learn, browse proposals, apply to exchanges, and manage accepted swaps. Swap participants can message each other, mark a swap complete, and leave a review.

The app uses the Next.js App Router, React, TypeScript, Tailwind CSS, Supabase Auth and PostgreSQL, Prisma, and Resend. Motion and interface components use GSAP, Framer Motion, and Radix UI.

## Local development

Use Node.js 24 and npm. Set up a development Supabase project and use its credentials in a local environment file.

```sh
cp -n .env.example .env
npm ci
```

Configure Supabase Auth to allow the local callback URL at `http://localhost:3000/api/auth/callback`. On an empty development database, apply the tracked migrations using `npx prisma migrate deploy` before starting the app. For a database that already contains SkillTrade tables, follow the [database setup notes](DEPLOYMENT.md#database) first.

```sh
npm run dev
```

Open http://localhost:3000. Run the following checks before proposing a change.

```sh
npm run lint
npm run typecheck
npm test
npm run check:secrets
npm run build
```

The PostgreSQL integration tests require a disposable loopback database with the migrations applied. See the [deployment guide](DEPLOYMENT.md#database) for the test database guard and commands.

## Repository layout

| Path | Responsibility |
| --- | --- |
| `src/app/` | Routes, layouts, API handlers, and metadata |
| `src/actions/` | Server actions for profiles, proposals, applications, swaps, and messages |
| `src/components/` | Landing, dashboard, search, and shared UI |
| `src/context/`, `src/hooks/` | Client-side state and reusable hooks |
| `src/lib/` | Auth, database, email, validation, and shared utilities |
| `src/types/`, `src/workers/` | Shared types and worker code |
| `prisma/` | Database schema and migration history |
| `public/` | Static assets |

## Documentation

- [Contributing](CONTRIBUTING.md)
- [Vercel deployment](DEPLOYMENT.md)
- [Backend architecture](docs/backend.md)
- [Email and notification operations](docs/email.md)
- [Security checks](docs/security.md)
- [UI implementation notes](docs/ui.md)
- [Design manifesto](docs/design-manifesto.md) and [Design Doc](Design%20Doc.pdf)
