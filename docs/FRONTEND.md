# Frontend guide

How the OpenVTT client is organized and the conventions it follows. Visual language, tokens and accessibility rules live in [DESIGN.md](../DESIGN.md); planned features live in [ROADMAP.md](ROADMAP.md).

Components live in `packages/client/src/components/`: `ui/` for primitives, `table/` for table composites, `screens/` for full pages. `pnpm catalog` shows the primitives in Storybook.

Dependency policy: prefer a well-maintained library over hand-rolling. Weight is controlled by lazy-loading the heavy parts (map, 3D dice) and checked by `pnpm check:bundle`. Licenses must be compatible with AGPL-3.0.

## Principles

1. One primitive per job. A screen never styles a raw `<button>` or `<input>`; it uses the primitive.
2. Radix for behavior that is hard to get right (focus trapping, roving tabindex, dismissal, live regions) and for controls that must look the same in every browser (`Select`, `Slider`). Native elements where the platform already does it well.
3. Server state in TanStack Query, live table state in the WebSocket hook, table UI state in Zustand, everything else in local component state.
4. Primitives ship with a story, a behavior test and an axe check.
5. Accessibility is part of "done": 4.5:1 contrast in both themes, visible keyboard focus, correct roles, `prefers-reduced-motion` respected.
6. Players on phones are first-class: touch targets of at least 44 px, bottom sheet under 52rem, no hover-only information.
7. Nothing is copied from proprietary VTTs. Map formats are read from public specifications or sample files only.

## Technology stack

Each row stands until there is a reason to change it; changing it means updating this file.

| Area | Decision | Why | Not using |
|---|---|---|---|
| UI framework | React 19, Vite | No SSR needed (self-hosted SPA behind Fastify) | Next.js, Remix, TanStack Start |
| Routing | **TanStack Router**, code-based route tree, lazy table route | Typed params and search; the table chunk (Pixi, motion) stays out of the sign-in bundle. Five routes do not need the file-based plugin | React Router, file-based routing plugin |
| Server data | **TanStack Query** for `me`, worlds, systems, system info, mutations with invalidation | Replaces ad-hoc `useEffect` fetches and `useAction`; caching, retry, pending states for free | SWR, hand-rolled hooks |
| Live table state | `useWorldState` over WebSocket | Server-pushed state does not fit request/response caching | Putting the socket into Query |
| Client state | **Zustand** for table UI state (selected tool, selection, drawer, shortcuts); `useState` for local state | Avoids prop drilling between map, drawer and toolbar; works outside React (Pixi handlers) | Redux, Jotai |
| Forms | **TanStack Form** + **zod** (schemas shared with the server through `@openvtt/shared` where possible) | Typed fields, per-field validation and errors feeding `Field`; one schema validates both sides | React Hook Form, uncontrolled `FormData` for anything non-trivial |
| Styling | Tailwind v4, oklch tokens, `cva` + `clsx` + `tailwind-merge` (`cn` helper) | Variants stay readable and callers can safely override classes | CSS-in-JS |
| Accessible widgets | `radix-ui` | Behavior we should not hand-roll | Headless UI, Ark, MUI |
| Icons | **lucide-react** (per-icon imports) behind the `Icon` component; the d20 logo and any custom glyph stay in `icons.tsx` | Large consistent set, one stroke weight, no drawing each icon by hand | Icon fonts, mixing several icon sets |
| 2D animation | `motion` (UI), Pixi ticker (map), `canvas-confetti` (nat 20, lazy) | Already in use | GSAP, react-spring, Lottie |
| 3D dice | `three`, in a lazy chunk downloaded on the first 3D roll | Keeps the other routes light | Babylon, Unity-style engines |
| Map | Pixi v8 | | Canvas 2D by hand, Konva |
| i18n | i18next + react-i18next, `Intl` for dates and numbers via one `useFormat` hook | | A second formatting library |
| Unit and component tests | **Vitest** + `@testing-library/react` + `user-event` + `jsdom` | Same runner as the server; tests read like user behavior | Jest, Enzyme, snapshot tests of markup |
| Accessibility tests | `vitest-axe` in component tests; `@axe-core/playwright` in e2e | Catches roles, names and contrast regressions early (jsdom cannot compute contrast; e2e does) | Manual-only checks |
| End-to-end | **Playwright** against `pnpm start` with a temporary `OPENVTT_DB`, projects: desktop Chromium, Pixel-class mobile, dark scheme | Real browser, real server, real WebSocket | Cypress, mocking the API in e2e |
| Component catalog | **Storybook** (React + Vite), addons: a11y (axe), docs, interactions, viewport; light/dark toolbar toggle; one story file per component | Mature ecosystem, axe panel per story, interaction tests that run in CI, and the catalog doubles as living documentation | Ladle (lighter, but fewer addons) |
| Lint and format | **Biome** (lint, format, a11y rules), one config at the root | One fast tool instead of ESLint + Prettier + plugins | ESLint/Prettier stack |
| Types | TypeScript strict, shared DTOs from `@openvtt/shared` | | |
| Bundle and performance | `vite build` output checked by a small script against budgets (sign-in route JS gzip, table route JS gzip) in CI; `rollup-plugin-visualizer` on demand | A budget catches regressions; no extra service | Lighthouse CI, size-limit |
| Logging | None in the client beyond the dev console | | Third-party analytics or telemetry |

## UX rules for loading, empty and error states

Applied from the first screen that touches them.

- **Content-shaped waits get a skeleton** (lists, cards, sheets, chat history): same layout as the real content so nothing jumps when it arrives. Delay showing it by ~150 ms to avoid a flash on fast loads.
- **Short actions get inline pending state** on the control that triggered them (button spinner, `aria-busy`), never a full-page spinner.
- **Refetching keeps the old data visible**; show a subtle indicator, not a blank state.
- **Every empty list explains itself and offers the next step** (`EmptyState`).
- **Every failed load says what happened in plain words and offers a retry** (`ErrorState`); mutation errors appear next to the control that caused them.
- **Disconnected means read-only with a reason**, not silently broken.
- Skeletons and spinners respect `prefers-reduced-motion` (static placeholder).

## Definition of done for a component

- Props typed, no `any`; variants through `cva`; tokens only (no raw colors).
- Story covering every variant and state, visible in light and dark.
- Test of the behavior a user relies on (keyboard, disabled, error) and an axe check.
- Text through i18n (`en`, `pt-br`); `pnpm check:i18n` passes.
- Verified in the browser at desktop and 360 px width, light and dark, keyboard only once.
