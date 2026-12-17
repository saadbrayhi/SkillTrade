# UI implementation notes

- The landing page uses scoped styles in `Landing.module.css`, with layout and motion under `src/components/landing/`. Shared tokens and animation primitives live in `src/app/globals.css`.
- The dashboard route owns its page and state. The tab implementations for browsing, proposals, active swaps, and the leaderboard live in `src/components/features/dashboard/`. Check active swap cards with long titles and messages across mobile and desktop. Format dates consistently when values cross the server/client boundary.
- The profile uses `Profile.module.css` with an editable identity sidebar, skills, and reviews. When changing its layout, check the long-content and mobile states, avatar and phone input, sticky positioning, and reduced-motion behavior.
- See the [design manifesto](design-manifesto.md) for the product’s design principles. Validate visual and performance changes on the actual routes and device sizes they affect.
