# Contributing to SkillTrade

Follow the [local setup](README.md#local-development). Use a development Supabase project and dedicated test accounts, and keep credentials in ignored environment files.

Keep route entry points in `src/app/`, server data access in actions and server utilities, and browser-only logic in client components. Treat server action arguments as untrusted and check ownership or participation before reading private records or updating them. Keep the lockfile in sync whenever dependencies change.

Before requesting review, run lint, typecheck, and the production build. For changes involving auth, proposals, applications, swaps, or messages, exercise the affected flow with the appropriate roles and a separate account. Describe the behavior change and validation in the pull request, including any database or environment requirements.
