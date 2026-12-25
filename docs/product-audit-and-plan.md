# TRELQO Product Audit and Transformation Plan

## Audit snapshot

This audit is based on the current working tree. The tree already contains substantial uncommitted product work, including migrations 028–033 and UI changes; those changes are user work and must be preserved.

### Architecture and data

- Next.js 15 App Router, React 19, TypeScript strict mode, Supabase Auth/Postgres/Storage/Realtime, plus a separate Python recommendation service.
- `app/page.tsx` is about 8,900 lines and owns the route switch, much of the authentication/session lifecycle, data loading, social interactions, Reels, messaging, dialogs, and settings. This concentrates unrelated state and makes regressions difficult to isolate.
- Standalone feature components exist for marketplace, services, jobs, notifications, saved content, admin, rewards, support, and leaderboard. They use real Supabase queries/RPCs rather than a mock data layer.
- The app has a substantial SQL security model: base SQL files plus ordered migrations 001–033. Post ownership uses `posts.owner`; reads use visibility rules; writes are owner and account-status constrained. The app uses the public Supabase key, not a service-role key.
- The database cannot be fully audited from source alone. Hosted migration state, live policies, and real account workflows need a connected Supabase database and test accounts.

### Screens and real interactions found

- Home/feed, Reels, Explore/Search, profiles, Stories, messaging, notifications, settings/privacy, saved items, drafts, marketplace, services, jobs, ads, communities/events/business, support, rewards, leaderboard, and admin.
- Source includes real auth/session restoration, signed media URLs and uploads, likes/comments/reposts/follows, Supabase realtime chat, receipts/reactions, notifications, account switching, settings, and server RPC-backed marketplace/service/admin operations.
- The source scan found no explicit mock-data or empty-handler markers. That does not prove every interaction works; service/database verification is still needed. Some interactions use browser prompts/alerts and need a usability pass.

### Product/design findings

- The requested navy/black/white/electric-blue identity is not currently consistent. The root token palette and brand mark use metallic gold, while multiple earlier and later rules use blue/purple. Reward and verification gold also share visual space with general navigation accents.
- `app/style.css` is about 2,270 lines with repeated selectors and multiple appended responsive overrides. This makes it hard to know which rule wins and contributes to mobile regressions.
- `Icon.tsx` provides a consistent SVG icon layer, but several controls still use Unicode symbols or text glyphs. Typography and control sizing vary by screen.
- Responsive behavior exists across many breakpoints, but is mostly an accumulation of local overrides. There is no in-repo automated desktop/mobile visual test setup, and real device coverage cannot be claimed from static inspection.
- `README.md` migration instructions stop at 031 even though 032 and 033 exist. The documented manual checklist is useful but does not replace automated or live-account testing.
- `next.config.mjs` already separates production `.next-build` output from dev `.next`, an important safeguard after the recent stale-chunk preview failure.

## Implementation plan

### Phase 1 — Design foundations

- Define a compact TRELQO token set for navy/black surfaces, white text, electric-blue actions, restrained borders, status colors, type scale, spacing, and focus rings.
- Separate semantic accent use from reward/verification gold so status meaning remains intact.
- Align brand mark, buttons, fields, cards, navigation, and icon sizes without changing data or interaction behavior.
- Validate with typecheck/build and a visual desktop/mobile review of the shared shell.

### Phase 2 — App shell and responsive navigation

- Consolidate duplicate shell/sidebar/mobile-nav CSS into one authoritative rule set.
- Verify touch targets, safe-area spacing, viewport behavior, active states, and back/navigation behavior at desktop, laptop, tablet, and phone widths.
- Keep each screen's layout distinct while sharing only useful primitives.

### Phase 3 — Screen-by-screen product pass

- Work in cohorts: Home/Explore/Search; Reels/Stories/media viewer; Profiles/Saved/Notifications; Messaging; Marketplace/Services/Jobs; Settings/Rewards/Account management; Admin/Support.
- For each screen, inspect loading, error, empty, and success states and preserve all existing data paths and permissions.
- Replace browser-native prompts with accessible in-app dialogs where the workflow warrants it; remove no feature without evidence it is unused.

### Phase 4 — Reliability and performance

- Audit request cancellation/timeouts, unhandled errors, duplicate queries, signed-media lifetimes, upload progress, and realtime subscription cleanup.
- Add focused tests only around corrected behavior; keep database RLS/RPC checks server-authoritative.
- Update migration/setup documentation to match the actual sequence.

### Phase 5 — Verification and release checklist

- Run typecheck, production build, and existing tests after each meaningful slice.
- Exercise real Supabase workflows only when the connected project and suitable test accounts are available.
- Review desktop/laptop/tablet/phone layouts at representative widths. Report which checks were automated, manually inspected, or blocked by unavailable devices/accounts.

## Proposed first slice

Start with Phase 1 only: establish the semantic color/type/spacing tokens and align the global shell controls. Keep the screen structure, Supabase calls, migrations, and existing user data untouched. Review the shared shell before proceeding to the larger screen cohorts.

## Progress

### Phase 1 — Design foundations (implemented; visual review pending)

- Added dark navy/black and light neutral surfaces with electric-blue semantic accents, shared surface/radius/shadow/spacing/type tokens, and Manrope as the declared UI font (already loaded by the app shell).
- Aligned the shared brand mark, primary/outline buttons, form fields, active navigation, chat bubbles, modal surfaces, and focus rings. Reward/verification gold remains reserved for those meanings.
- Saved reel volume and mute changes immediately so fast reel navigation does not lose the selected level.
- Set an explicit device-width, safe-area viewport and added common mobile width/tab/table handling.
- Verified TypeScript, production build, and all existing media and pagination/location tests. The final CSS surface pass also compiled in the production build.
- Automated desktop/mobile browser tooling is not installed in this workspace, so visual device checks remain outstanding; the responsive rules were reviewed statically.

### Next

Consolidate the app-shell/sidebar/mobile-nav responsive rules, then review Home/Explore/Search and Reels as separate screen cohorts. Keep real backend operations and RLS unchanged during visual work.
