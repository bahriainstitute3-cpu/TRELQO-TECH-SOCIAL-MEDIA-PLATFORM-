# Advanced Social and Admin Feature Audit

## Existing systems confirmed

- Events are a client route plus create option and a `listings.kind = 'event'` variant. No independent events table was found. Removal can stay in navigation/create/UI; the `listings` table and existing rows must remain untouched.
- `verification_applications` and `verification_history` already exist with RLS, one-pending-application uniqueness, and an admin-only update policy. There is no user application/status UI. `VerifiedActivityAdmin` handles a separate automatic 100-post milestone and should remain separate.
- Support tickets/replies already persist in `support_tickets` and `support_messages` with owner/admin RLS, ticket numbers, and notifications. No email delivery provider/function exists. Email cannot be reported as sent without backend provider configuration.
- `reports` supports user/post/reel/comment/product/service/job/message with reporter/admin RLS and admin review RPC. Current reporting UI/admin list needs richer typed reasons, target context, search/filter, and internal review notes.
- Recommendations already record watch/completion/rewatch/skip, searches/profile visits/hashtag views, and explicit feedback. A Python hybrid ranking service exists. Recommendations must not be described as AI-powered.
- `profile_view_events`, `posts.view_count`, likes, comments, reposts, saves, follows, and recommendation events provide real analytics signals. Follower removals are not historically recorded; future loss tracking needs an append-only event. Organic impressions and story-level view history are not available today, so those metrics must be marked unavailable until genuine collection is added.
- Admin user listing currently loads profiles in batches then filters name/username in the browser. It does not meet the requested server-side search, rich sorting/filtering, detail, and moderation-history workflows.
- `/ads` is the ad campaign manager, not creator insights. Creator analytics needs its own route and read-only, auth-checked aggregate RPCs.

## Controlled implementation phases

1. **Remove Events from product UI.** Remove navigation, create entry, and route rendering. Preserve all existing database rows and shared listing data.
2. **Verification applications.** Reuse the existing application schema/RLS; add an authenticated application/status screen and an atomic admin review RPC that writes the badge, history, and decision notification. Add admin search/detail/reject-reason UI.
3. **Creator analytics foundation.** Add server-side aggregate RPCs using actual dated events and date/content filters. Clearly label unavailable impressions/story history; add future follower gain/loss event tracking without fabricating history.
4. **Admin users and reports.** Add server-side search/page/filter/sort RPCs and user detail/moderation context. Improve typed reports and admin workflow while keeping suspensions as deliberate admin actions.
5. **Support email delivery.** Preserve ticket creation first. Add a secure Edge Function using a configured provider, with retryable delivery state and truthful UI. Require provider/from-domain secrets in Supabase; do not add frontend secrets or claim delivery without provider confirmation.
6. **Recommendations, Reels, and settings.** Audit existing real signals and controls. Extend photo/carousel discovery as actual image posts; preserve video behavior. Fill settings gaps only when backend support exists; otherwise label support clearly.
7. **Verification.** Run local typecheck/build/tests per phase. Use a local database or connected Supabase plus two normal accounts and an admin for RLS/workflow tests. Live email delivery and device visual tests require provider configuration and real devices/browser automation.

## Current progress

- Audit complete. Existing tables and RLS were reused; no live Supabase data was changed during local implementation.
- Events navigation, create option, and section rendering were removed. Existing `listings.kind = 'event'` rows remain untouched.
- Verification submission/status UI and an admin queue were added. Migration 034 adds an atomic admin review RPC that records badge, history, and notification updates.
- Creator analytics currently uses real post, profile-view, and newly captured follow events. Historical follower changes, per-action engagement dates, reach, impressions, story history, custom date ranges, and content drill-downs are not available yet and are labeled accordingly.
- Admin user search is now an admin-only paginated RPC with email/ID search, profile filters, follower range filters, and ordering. Report submission now has guided categories and an admin status/search view.
- Support email uses a private Edge Function and Resend. It is not operational until migration 034 is applied, the function is deployed, and the required secrets/sender domain are configured.
- Local `typecheck` and production build passed after these changes. Hosted migration execution, two-user/admin RLS tests, provider delivery, mobile browser testing, and end-to-end tests remain outstanding because credentials/provider setup are not present in this workspace.
- Photo and carousel discovery cards now appear alongside the vertical video feed with real media, creator identity, likes, comments, share, follow, and save actions. Personalized photo ranking and the remaining settings audit still need implementation and verification.
