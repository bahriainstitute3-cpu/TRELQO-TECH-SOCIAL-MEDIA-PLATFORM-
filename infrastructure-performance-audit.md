# TRELQO infrastructure and performance audit

**Scope:** repository-only review of the checked-out source, migrations, and configuration. No files were edited during analysis; this report is the only new file. No credentials or environment values are included.

## Executive summary

TRELQO is a React 19 / Next.js 15 client-heavy application. Nearly all product screens and data access live in the very large `app/page.tsx`; browser code uses `@supabase/supabase-js` directly for Auth, Postgres/PostgREST, Storage and Realtime. The Next config uses `output: 'export'`, so there are no implemented Next API routes and no server runtime at Vercel for authenticated application APIs. Supabase Edge Functions provide a small separate server-side boundary for support mail, exports and push delivery. A standalone recommendation service exists under `services/recommendation`.

The strongest performance concerns visible in source are the initial workspace fan-out (many parallel queries, followed by conversation queries), broad `select('*')` reads including unbounded interaction tables, one-shot 2,000-message retrieval, duplicated home/reel/profile post loading, and per-media signed URL work. Video playback has `preload="none"` in several places and explicit next-reel metadata preloading, but signing and rendering may still delay first frame. Static export also precludes conventional Next image optimization and route handlers.

The SQL history defines multiple private media buckets and a public catalog bucket. Source code still writes and reads legacy objects through `trelqo-media` and DM objects through `trelqo-dm`; the latter bucket is not defined by the migrations found in this repository. Confirm the deployed bucket inventory and policies directly before planning migration. Existing profile/post media can be private and visibility-aware through SQL policy functions, while catalog media is intentionally public. `getPublicUrl()` is used for some private-bucket objects, and consumers then attempt to sign the URL; this works only while the source bucket/policy permits the signed URL request and creates an awkward mixed URL contract.

## 1. Existing architecture

- **Frontend/runtime:** Next.js 15, React 19, TypeScript, Tailwind CSS. `app/page.tsx` is the main application shell and client-side view router. `/admin/login` and `/admin/dashboard` exist as app routes, with account-confirmation and shared layout routes.
- **Deployment mode:** `next.config.mjs` sets `output: 'export'`, `trailingSlash: true`, and separate production build output. This is a static-site deployment model, not a request-serving Next.js deployment. The checked-in `app` tree contains no `app/api/**/route.ts` or Pages Router API handlers.
- **Data and identity:** `lib/supabase.ts` creates browser Supabase clients using a public/publishable key and browser persistence. UI features issue direct Supabase `.from()` and `.rpc()` calls. SQL migrations hold RLS, security-definer RPCs, schema evolution, and indexes.
- **Storage:** Browser-side Supabase Storage uploads and signed URL creation happen in `app/page.tsx` and selected components. Upload >6 MiB uses `tus-js-client` resumable upload; smaller uploads use Supabase Storage upload with retry.
- **Other backend:** Supabase Edge Functions: `send-support-email`, `process-account-export`, `dispatch-follow-push`. `services/recommendation` contains a Python API and ranking/training code, separate from Next. There is no FastAPI video-processing implementation in the current app.
- **Build tooling:** `package.json` includes build/typecheck and focused media/pagination test scripts. `README.md` documents static export.

## 2. Storage buckets and upload implementations

### Buckets defined by repository migrations

| Bucket | Declared behavior | Evidence |
|---|---|---|
| `avatars` | Private; max 10 MiB; JPEG/PNG/WebP; read only when linked to accessible profile/post/story; writes scoped to the authenticated user's first path segment | `supabase/migrations/016_media_storage.sql` |
| `posts` | Private; max 40 MiB; JPEG/PNG/WebP/GIF; same ownership and linked-content visibility design | `016_media_storage.sql` |
| `videos` | Private; max 50 MiB; MP4/WebM; same ownership and linked-content visibility design | `016_media_storage.sql` |
| `trelqo-catalog` | Public reads; max 50 MiB; images, MP4/WebM, PDF; authenticated admin writes | `007_catalog_media_uploads.sql`, refined owner/admin policies in `029_marketplace_service_owner_workflows.sql` |
| `support-attachments` | Private; max 10 MiB; JPEG/PNG/WebP; owner upload, owner/admin read; component uses short-lived signed URL to open | `017_global_settings_rewards_support.sql`, `components/SupportCenter.tsx` |
| `account-exports` | Private; max 50 MiB JSON; browser roles are revoked from storage object access; Edge Function returns a signed download link | `042_account_security_controls.sql`, `supabase/functions/process-account-export/index.ts` |
| `trelqo-media` | Migration references and makes existing bucket private, with access mediated by `can_access_media`; this repo does not declare its create-time limits/MIME configuration | `001_privacy_security.sql`, `011_stories_camera.sql`, `016_media_storage.sql`, `038_story_audio_storage_policy.sql` |

`trelqo-dm` is used by the UI for message attachment upload, removal and signed reads (`app/page.tsx`), but no migration in this repository declares that bucket or its policies. Treat that as a deployment/configuration gap to verify, not proof that the live bucket is absent. The migration-defined inventory also cannot prove which objects or bucket settings exist in the live Supabase project.

### Upload paths in source

- `app/page.tsx` centralizes image/video file upload with a 6 MiB threshold: TUS resumable upload for larger files and normal upload with up to three attempts for smaller files. Paths are bucket/user scoped; image variants are generated client-side via `lib/media-variants.ts` at target widths 320/720/1080, encoded WebP, and used only when smaller than the source.
- Post/story/profile media flows in `app/page.tsx` use bucket/path helpers and `getPublicUrl()` when persisting URLs; storage bucket choice depends on media type and flow. Existing and new assets are mixed in legacy and dedicated buckets.
- DM attachments use `trelqo-dm` from `app/page.tsx`; support screenshots use `support-attachments` from `components/SupportCenter.tsx`; company logos use `trelqo-catalog` in `components/JobsSection.tsx`.
- Marketplace/service/catalog UI mostly stores URLs in database fields and renders them directly; catalog media upload paths are not centralized in one dedicated uploader component in the observed client code.

### R2 migration requirements

Before cutover, inventory all DB URL/path shapes and actual Storage objects, including `trelqo-media`, `trelqo-dm`, `avatars`, `posts`, `videos`, `trelqo-catalog`, support attachments, and exports. Map object path to row references, public/private visibility, owner, MIME, size, variants, thumbnails and retention. R2 is not Supabase Storage: replace browser Supabase Storage authorization with a controlled upload/download API or short-lived presigned URLs, preserve private access checks, and define cache headers, CORS, content-type validation, resumable multipart behavior and lifecycle rules. Keep DB media identifiers provider-neutral (bucket/key or media ID) instead of relying on Supabase URL parsing. Retain Supabase for Auth/DB/RLS. Do not move support exports without preserving their short-lived download authorization.

## 3. Image and video loading

- `SignedImage` and `SignedVideo` in `app/page.tsx` convert stored Supabase URLs to signed URLs. `SignedImage` lazy-loads and uses `decoding="async"`; avatar signing is deferred with IntersectionObserver. `SignedVideo` requests a 24-hour URL but does not itself defer signing based on visibility.
- `components/StoredAvatar.tsx` signs avatar paths for 24 hours and renders a lazy `<img>`. Catalog images in `MarketplaceSection`, `ServicesSection`, and `SavedSection` use lazy loading and `srcSet` only for the app's named `.w{width}.webp` variants. Many direct `<img>`/`<video>` usages in `app/page.tsx` and listing components do not use that variant helper.
- Reel player uses active reel `preload="auto"`, next reel `metadata`, and others `none` (`app/page.tsx`). Feed video uses IntersectionObserver and plays the most visible video. Other message, campaign, draft, search and profile grid videos use a mixture of `metadata` and `none`; some search/explore previews use direct URLs rather than the signed media component.
- No `next/image` usage was found. With static export, Next's built-in image optimization is not available by default. Images are served from Supabase or their stored external URLs.
- Primary risks: many media items can each cause independent signing requests; signing is repeated in component effects unless cache helpers cover that flow; 24-hour signed URLs are long-lived bearer URLs; `getPublicUrl()` names can mislead because private objects still require authorization; legacy direct video URLs may not follow the private visibility path. Large source images sometimes fall back to original when variants are absent or not smaller.

## 4. APIs, database queries and home feed

- **Next API routes:** none present in the checked-in app. Browser code calls Supabase directly. Supabase Edge Functions and the recommendation service are the server-side endpoints visible in this repository.
- **Query patterns:** `app/page.tsx` contains the bulk of data reads/writes and RPCs. Feature components also access Supabase directly (`MarketplaceSection`, `ServicesSection`, `JobsSection`, `SupportCenter`, admin/verification/security components, etc.). The code uses several security-definer RPCs for home feed, admin workflows, messaging, recommendations and account security.
- **Initial load:** `loadWorkspace()` in `app/page.tsx` launches a broad `Promise.all`: home feed, own posts, recent videos, all-visible reposts and likes, first 100 listings, services, user actions/saved/follows, campaigns, conversation memberships and blocked users. It then fetches saved/reposted posts; if conversations exist it loads conversation rows, memberships, settings and up to 2,000 messages. This makes time-to-interactive depend on the slowest query and makes unrelated sections part of initial workspace readiness.
- **Feed:** the primary query calls `get_home_feed_page` for 20 rows, with a table fallback. Cursor pagination exists in `app/page.tsx` and migration 040; `posts_home_feed_cursor_idx(created_at desc,id desc)` supports the order. The RPC's `can_view_post` call and policy are visibility correct by design but should be measured at production cardinality; its predicate includes owner/profile, block and follow checks per candidate.
- **Likely slow/high-cost reads:** `select('*')` on posts, listings, campaigns and various feature data can over-fetch large text/array fields; unfiltered `post_likes` / `post_reposts` initial queries can scale with total application activity; conversations fetch up to 2,000 message rows irrespective of selected conversation; `loadWorkspace` runs feeds/reels and own posts separately and merges; some view/search routes issue broad offset ranges or up to 300-row scans. Several views have `.limit()` but no progressive server-side filtering.
- **Profile images:** avatar URL signing is delayed for avatar-image class and batched signing exists in some paths, but profile/connection/recent-member UI still needs request-count and cache-hit measurement. StoredAvatar creates a 24-hour signed URL on mount. Repeated signed URL generation and 24h bearer lifetime should be assessed against UX and risk.
- **Database indexes:** migrations add cursor indexes for posts, comments, messages, follows and saved items, plus focused indexes for stories, recommendations, products/services location, support, and recent joinees. Migration 040 adds the home feed index; migration 041 adds reel discovery indexes. Indexes are defined in SQL history, not guaranteed deployed. Gaps cannot be confirmed without `EXPLAIN (ANALYZE, BUFFERS)` against production-like data. Candidate review areas: feed visibility joins, posts by owner and media type, likes/reposts by post/user, conversation memberships/messages by conversation + cursor, notifications by user/time, and case-insensitive multi-column search.

## 5. Reels and video streaming

The app renders original MP4/WebM objects directly from Supabase Storage URLs and uses HTML `<video>`; no HLS/DASH packaging, adaptive bitrate ladder, transcoding pipeline, CDN transformation, or dedicated video origin is present in Next source. The standalone recommendation service is ranking logic, not a video processor. Large uploads use resumable TUS transport but this does not transcode or optimize playback assets. Current SQL limits the dedicated `videos` bucket to 50 MiB, but legacy `trelqo-media` limits are not declared here. Recommended future path: retain original, enqueue processing to FastAPI/worker, create poster and multiple bitrate renditions, store metadata, then serve via R2 plus Cloudflare delivery with range requests and appropriate cache policy. Keep direct original playback as a rollback/fallback until rendition coverage is proven.

## 6. Authentication and storage security

- Browser Supabase key is `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, falling back to `NEXT_PUBLIC_SUPABASE_ANON_KEY`; this is expected to be public, so database and storage security must rely on RLS/policies. No service-role key appears in client environment references. Edge Functions read service role secrets from function environment.
- SQL defines visibility-aware media reads for legacy media and dedicated private avatar/post/video buckets; upload/update/delete generally require first path segment equal to `auth.uid()`. Catalog is public-read and admin-write. Support attachments are private. Exports deny browser role access and are served by Edge Function.
- Risks to verify: complete live `trelqo-dm` RLS is not in migration history; production policies may differ from checked-in migrations; `can_access_media` checks profile references with URL suffix matching and should be validated for path ambiguity and query plans; signed URLs are bearer credentials; catalog media URLs are intentionally public; legacy URL persistence obscures whether private or public access is expected. Verify CORS/origins, Auth redirect allowlist, storage MIME and size settings, admin function grants, and RLS state in Supabase dashboard/SQL.
- `getAppRedirectUrl()` can use `NEXT_PUBLIC_APP_URL` and falls back to browser origin. Validate all production preview/custom domains in Supabase Auth redirect allowlist. Do not put private keys in any `NEXT_PUBLIC_*` variable.

## 7. Environment and deployment configuration

Source references these names (values intentionally omitted): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY`, and optional `NEXT_PUBLIC_RECOMMENDATION_API`. Edge Functions reference `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, and `WEB_PUSH_VAPID_SUBJECT`. `NODE_ENV` controls the build directory. Repository-only review does not establish which values are configured in Vercel or Supabase; inspect dashboards without copying values into tickets/reports.

Static export means Vercel hosts static frontend assets while Supabase and the recommendation service host application APIs. Future Next.js social APIs require changing deployment mode away from static export and deliberately relocating server responsibilities, or keeping those APIs in a separate service. The user's future target says Next.js for social APIs and Vercel frontend hosting; that target is incompatible with current `output: 'export'` unless Vercel hosts a server-rendered Next deployment.

## 8. Recommended optimizations

1. Measure route-level TTFB/LCP/INP, query durations, storage signing latency, bytes transferred, cache hit ratio, video first-frame time and playback stalls before migration; use representative accounts/data.
2. Split initial workspace loading into critical feed/profile and lazy feature panels; preserve current functionality and loading states. Replace broad table scans with per-user/per-page queries and use cursor pagination for messages/interactions.
3. Select explicit columns; aggregate likes/reposts/counts server-side or fetch only IDs relevant to the visible page. Avoid fetching 2,000 messages for every workspace boot.
4. Add centralized media URL resolution and bounded signing batches/cache; avoid one signer request per rendered media item. Align URL expiry with actual privacy requirements and ensure private media is never accidentally exposed as permanent public links.
5. Make image variant generation consistent across upload paths and use a dedicated thumbnail for grids. For video, add poster generation, transcoding/ABR and CDN delivery as a separate staged capability.
6. Validate indexes with production query plans; add only measured indexes, especially for owner/media-type, membership/message cursor and notification access patterns. Watch write amplification and index storage.
7. For R2, use provider-neutral object keys and server-authorized presigned PUT/GET or controlled streaming; preserve RLS/application visibility checks in the signing service. Set immutable cache headers only for immutable versioned keys.
8. Move sensitive/admin-only operations behind authenticated server endpoints where secret credentials or cross-table validation are required. Keep ordinary public-key operations safe through RLS and narrow RPC grants.

## 9. Exact likely files to modify in a future implementation

This is a migration planning list, not a change made in this audit.

- `next.config.mjs` — remove static export if Vercel must run Next API routes.
- `app/page.tsx` — split large workspace orchestration, feed/query behavior, media URL resolution, upload/download flows, and post/reel/message media rendering.
- `lib/supabase.ts` — add server/browser client boundaries if server APIs are introduced; remove storage-specific assumptions from shared client utilities.
- `lib/media-variants.ts` — retain/adapt client image preprocessing and variant naming/metadata.
- `components/StoredAvatar.tsx`, `components/MarketplaceSection.tsx`, `components/ServicesSection.tsx`, `components/SavedSection.tsx`, `components/JobsSection.tsx`, `components/SupportCenter.tsx`, `components/AdminDashboard.tsx` — remaining direct storage URLs, upload, signing, and image rendering.
- `supabase/migrations/**` — only if DB metadata/policies/RPCs need compatible media identifiers or query/index changes; use new forward migrations, do not rewrite applied history.
- New `app/api/**/route.ts` (or a dedicated media service) — R2 presign/authorization endpoints and any Next social API routes.
- `services/recommendation/**` is not a video processing service; a future AI/video service should be added separately (FastAPI per target).
- `README.md`, Vercel project settings, Supabase Auth/storage settings and environment configuration — deployment and operational docs/settings.

## 10. Safe migration sequence and rollback

1. **Baseline and inventory:** capture live bucket settings, object counts/bytes, DB URL/path references, policy definitions, query plans, storage egress, and performance metrics. Back up DB and document current Vercel/Supabase environment names (never values in source control).
2. **Compatibility layer:** introduce provider-neutral media IDs/keys while reads continue to support existing Supabase URLs. Add server-side R2 authorization and new tests/observability before writes change. Keep schemas additive.
3. **R2 staging:** create private/public bucket equivalents, CORS, lifecycle and cache policies. Copy a representative sample with checksums and metadata; validate permissions, range playback, image variants, signed URL expiry and mobile clients.
4. **Dual-read, controlled writes:** route new uploads to R2 for an internal cohort while retaining Supabase read fallback. Record provider/key and migration status; do not dual-write without idempotency and reconciliation.
5. **Bulk backfill:** migrate by stable object key in resumable batches; verify object count, bytes/checksums, MIME, thumbnails and DB references. Re-run delta sync until lag is zero.
6. **Canary and ramp:** progressively enable R2 reads/writes; compare error rate, latency, bytes, cache hit and video playback metrics. Keep legacy objects intact through the observation window.
7. **Cutover:** switch default reads only after reconciliation and access-control review. Keep Supabase storage read-only and preserve a mapping/manifest through the rollback period.
8. **Cleanup:** remove legacy objects only after explicit retention approval, verified backups and a completed rollback window.

**Rollback:** feature-flag reads/writes back to Supabase; keep R2 objects and manifest untouched. For writes made only to R2, preserve R2 fallback or reverse-copy those objects before disabling reads. Do not delete or overwrite source objects during rollout. Restore DB from backup only for a separately approved schema/data failure; prefer additive compatibility changes so application rollback does not require schema rollback. Monitor auth, media authorization, image load failure, upload completion, reel startup/stalls, API error rate and feed latency during each step.

## Evidence limits

This audit reads checked-in source and SQL migrations only. It cannot establish live Supabase schema/policies/bucket objects, Vercel environment values/settings, production traffic distribution, real query plans, CDN cache behavior, or measured “slowest” components. Bottlenecks above are source-derived candidates, not benchmark claims. A production follow-up should run read-only SQL/catalog inventory and observability review with an authorized project connection.
