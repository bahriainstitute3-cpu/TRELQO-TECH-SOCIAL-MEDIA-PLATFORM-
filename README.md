# Qlipzagram TECH

Production-ready Social Media, Marketplace, Services Booking, Jobs Portal & Admin Platform built with **Next.js 15**, **React 19**, **TypeScript (`strict: true`)**, and **Supabase** (Auth, PostgreSQL + RLS + RPCs, Storage, Realtime).

## Setup & Database Migration Order

1. Install dependencies: `npm install`.
2. Configure `.env.local` (never commit `.env` or `.env.local`; both are in `.gitignore`):
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. In the **Supabase SQL Editor**, run the migrations **in order**:
   1. `schema.sql` (base tables for fresh projects)
   2. `recommend.sql` (optional recommendation view/RPC)
   3. `platform.sql` (profiles, posts, reels, likes, comments, reposts, DMs, groups, receipts, reactions, blocks, reports, `trelqo-media` & `trelqo-dm` buckets)
   4. `trelqo_tech.sql` (backend-enforced admin RBAC, private accounts & follow requests, comment replies, real-time notifications, Daraz-style marketplace/cart/orders/reviews, services catalog & bookings, jobs & applications, unified saved items, platform reports, audit logs, and `trelqo-catalog` bucket)
   5. `supabase/migrations/001_privacy_security.sql` (defines `can_view_post(uuid)` and installs privacy/access policies; requires the tables from the previous migrations)
   6. `supabase/migrations/002_reels_recommendations.sql` (reel events and feed RPCs; requires `001_privacy_security.sql`)
   7. `supabase/migrations/003_start_conversation_ambiguity.sql` (fixes ambiguous `conversation_id` references when opening a conversation)
   8. `supabase/migrations/004_admin_dashboard_realtime.sql` (adds safe user/activity/report tables to Supabase Realtime; does not publish private message contents)
   9. `supabase/migrations/005_reported_message_review.sql` (admin-only review of the specific DM text a participant reported, with audit logging)
   10. `supabase/migrations/006_cursor_pagination.sql` (comment count batching, profile connection paging, and pagination indexes)
   11. `supabase/migrations/007_catalog_media_uploads.sql` (catalog storage bucket settings and admin-only upload/update/delete policies)
   12. `supabase/migrations/008_catalog_whatsapp_contact.sql` (optional public WhatsApp contact number on products and services)
   13. `supabase/migrations/009_global_catalog_locations.sql` (country-aware product/service locations and indexes)
   14. `supabase/migrations/010_profile_views.sql`
   15. `supabase/migrations/011_stories_camera.sql`
   16. `supabase/migrations/012_member_job_posting.sql`
   17. `supabase/migrations/013_recommendations_and_ads.sql`
   18. `supabase/migrations/014_job_application_notifications.sql`
   19. `supabase/migrations/015_post_visibility.sql`
   20. `supabase/migrations/016_media_storage.sql` (private `avatars`, `posts`, and `videos` buckets; multi-image post metadata)
   21. `supabase/migrations/017_global_settings_rewards_support.sql` (founder/admin UUID, registration badges, leaderboard RPC, secure coin wallet/store primitives, language preferences, and private support tickets/conversations)
   22. `supabase/migrations/018_per_post_comment_coin_rewards.sql` (one server-awarded coin per new published post/reel and per new comment)
   23. `supabase/migrations/019_search_profile_connections.sql` (privacy-aware profile and connection search)
   24. `supabase/migrations/020_verified_activity_badge.sql` (verified activity badge support)
   25. `supabase/migrations/021_manage_recommendation_preferences.sql` (recommendation preference management)
   26. `supabase/migrations/022_reel_download_permissions.sql` (creator-controlled Reel downloads)
   27. `supabase/migrations/023_mentions_notifications.sql` (mention notifications)
   28. `supabase/migrations/024_repair_post_insert_policy.sql` (post insert policy repair)
   29. `supabase/migrations/025_story_reel_shares.sql` (secure Story references to accessible Reels)
   30. `supabase/migrations/026_profile_privacy_permissions.sql` (private profile media and privacy permissions)
   31. `supabase/migrations/027_post_editor_and_drafts.sql` (post permissions and secure drafts)
   32. `supabase/migrations/028_account_security_activity_foundation.sql` (account ownership mapping, lifecycle requests, export queue and screen-time foundations)
   33. `supabase/migrations/029_marketplace_service_owner_workflows.sql` (owner-managed catalog listings, secure offers and quotes, provider booking actions, and completed-booking service reviews)
   34. `supabase/migrations/030_follow_request_rpc_repair.sql` (reinstalls the public/private follow RPC in the ordered migration chain)
   35. `supabase/migrations/031_follow_push_notifications.sql` (owner-secured web-push subscriptions, delivery deduplication, and the database-authored realtime follow notification trigger)
   36. `supabase/migrations/032_comment_editing.sql` (allows comment owners to edit comments on posts they can still view)
   37. `supabase/migrations/033_repair_posts_owner_insert_policy.sql` (ensures authenticated post inserts use the signed-in post owner)
   38. `supabase/migrations/034_verification_application_review.sql` (verification review, creator analytics and follow history, report details, server-side admin search, and support delivery state)
   39. `supabase/migrations/035_home_recent_joinees.sql` (cursor-paginated recent profiles, excluding followed, pending-request, blocked, and inactive accounts)
   40. `supabase/migrations/036_messaging_controls_and_sharing.sql` (per-user chat mute, theme, clear/delete, member nicknames, message hides, and safe profile-card messages)
   41. `supabase/migrations/037_one_time_super_admin_setup.sql` (verified-founder one-time bcrypt credentials, rate-limited login, session-bound admin access, recovery, and auth audit events)
   42. `supabase/migrations/038_story_audio_storage_policy.sql` (private owner-scoped story-audio upload, resume, read and cleanup policies)
   43. `supabase/migrations/039_align_super_admin_authorized_email.sql` (aligns the Super Admin allow-list to the verified founder email used by the app account)
   44. `supabase/migrations/040_secure_discoverable_home_feed.sql` (RLS-aware public/following/private post visibility, cursor-paged Home RPC and Realtime posts publication)
   45. `supabase/migrations/041_personalized_reel_discovery.sql` (privacy-aware For You, Following, Trending and Newest reel feeds with interest, viewing and engagement ranking)
   46. `supabase/migrations/042_account_security_controls.sql` (session-scoped database authorization, live session listing/revocation, MFA event notices, and private export storage)
   47. `supabase/migrations/043_restore_super_admin_authorized_account.sql` (restores the Super Admin email allow-list without changing credentials)
   48. `supabase/migrations/044_activity_push_notifications.sql` (database-authored post and message activity notifications)
   49. `supabase/migrations/045_allow_message_notifications.sql` (extends the existing notification kind constraint for message activity)
   50. `supabase/migrations/046_restore_super_admin_authorized_email.sql` (aligns admin database authorization with the verified founder email)

### Web push configuration

Apply migration 031, set `NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY` in the app build environment, deploy `supabase/functions/dispatch-follow-push`, and set these Edge Function secrets in the development Supabase project: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `TRELQO_APP_ORIGIN`, `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, and `WEB_PUSH_VAPID_SUBJECT`. Keep the VAPID private key and service role key only in Supabase function secrets. Browser permission is requested only when a signed-in user presses Enable in Settings → Browser push notifications.

### Support email delivery

After migration 034, deploy `supabase/functions/send-support-email`. Configure the function secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, and `SUPPORT_FROM_EMAIL`. Verify the sender domain with Resend before setting `SUPPORT_FROM_EMAIL`. The function sends tickets to `trelqotechcontact@gmail.com`, uses the authenticated account email as Reply-To, and stores delivery state on the ticket. If email is not configured or delivery fails, the ticket remains saved and the user can retry from Support.

### Account exports and Auth MFA

Apply migration 042, deploy `supabase/functions/process-account-export`, and provide the function's standard `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` secrets. Keep the service role key only in Supabase Edge Function secrets. Account export objects are private and are delivered through short-lived signed URLs. Authenticator TOTP and recovery-code authentication are handled by Supabase Auth; recovery codes require the Supabase Auth server's recovery-code feature to be enabled for the project.
4. In **Supabase → Authentication → URL Configuration**, add:
   - `http://localhost:3000/`
   - `http://localhost:3000/**`
   - `http://localhost:3000/account-confirmation/**`
   - Plus your production domain equivalents.
5. In **Supabase → Authentication → Providers → Google**, enable Google OAuth with your Google Cloud Console Client ID & Secret (with `https://<project-ref>.supabase.co/auth/v1/callback` in Google Cloud Authorized redirect URIs).
6. Run `npm run dev`, or build static export with `npm run typecheck && npm run build`.

## Administrator Account & Backend RBAC

Administrator permissions are enforced by `public.is_admin()`: the existing email-verified `trelqotechcontact@gmail.com` account and the explicitly configured founder UUID `a58b6a93-3330-4686-9acd-f6bfc015df11`.

- Enforced on the backend via `public.is_admin()` (`SECURITY DEFINER`), which checks `auth.users.email` AND `auth.users.email_confirmed_at IS NOT NULL`.
- Users **cannot** change their own `profiles.role` or `profiles.account_status` (column-level `UPDATE` grants revoke them).
- Only the admin can publish/edit/delete **Marketplace Products**, **Services**, and **Jobs**, upload to the **`trelqo-catalog`** Storage bucket, update order/booking/application statuses, suspend/restore users, review reports, and view audit logs.
- **Messaging Privacy**: The Admin Dashboard only displays aggregate messaging statistics and user-submitted abuse report metadata (`message_reports`). Private DM message contents remain restricted to conversation participants.

## Key Modules

- **Auth & Multi-Account** (`app/page.tsx`, `app/account-confirmation/page.tsx`, `lib/supabase.ts`): Email/password, Google OAuth (`prompt: select_account`), password reset, email verification, persistent multi-account switching, profile photo/cover uploads, unique usernames, private/public profiles, block/unblock, report users.
- **Social & Reels**: Posts & vertical 9:16 Reels, clickable `#hashtags`, likes + "Liked by" viewer, threaded comment replies, delete own posts/comments, reposts, real-time view tracking, private account follow requests.
- **Media Storage**: New profile photos use the private `avatars` bucket, post images and generated reel thumbnails use `posts`, and videos use `videos`. Existing `trelqo-media` URLs remain readable. Run migration `016_media_storage.sql` after `015_post_visibility.sql`; media access then follows profile/post visibility through signed URLs.
- **Real-Time Messaging**: Message requests (Accept/Decline), Primary/General/Requests inbox, text/image/video/voice (25 MB limit), typing indicators, online presence, delivery/read receipts, replies, edits, deletes with Storage cleanup, 6 emoji reactions, group chats, search, block & report.
- **Marketplace** (`components/MarketplaceSection.tsx`): Admin-only product CRUD with variations/sizes/colors/specs/media, customer browse/search/filter/sort, persistent cart, atomic checkout (`place_order` RPC), order tracking & cancellation, product reviews/ratings, location-first sorting.
- **Services Booking** (`components/ServicesSection.tsx`): Admin-only service publishing, browsing/filtering, date/time slot booking, status tracking, cancellation, admin accept/reject/reschedule/complete.
- **Jobs Portal** (`components/JobsSection.tsx`): Admin-only job publishing, rich job details, professional Apply Now form (Portfolio/LinkedIn/GitHub links + data consent — no CV upload), application status tracking & admin review.
- **Location-Based Discovery** (`lib/location.ts`): Consent-only browser geolocation reverse-geocoded to a city name (raw coordinates are **never** stored or exposed publicly) with manual city selector fallback.
- **Saved** (`components/SavedSection.tsx`): Unified tabs for saved Posts, Reels, Products, Services, and Jobs.
- **Notifications** (`components/NotificationsSection.tsx`): Real-time notifications + incoming follow requests with unread badge and mark-as-read.
- **Admin Dashboard** (`components/AdminDashboard.tsx`): Backend-verified overview KPIs, user management, orders, bookings, job applications, reports moderation, DM report metadata, and immutable audit logs.

## Manual Verification Checklist (After Applying SQL in Supabase)

1. Sign up & verify email, sign in with Google, switch between 2 accounts.
2. Set Account B to **Private** → send follow request from Account A → verify notification & Accept/Reject.
3. Post image + Reel with `#hashtag` → like, view "Liked by", comment + reply, save, share, delete.
4. Send DM to new user → verify Message Requests gate → Accept → test live chat, voice, image, reaction, typing, delete.
5. Sign in as **non-admin** → verify `/admin` is denied and direct inserts into `products` / `services_catalog` / `jobs` fail with RLS error.
6. Sign in as verified **`trelqotechcontact@gmail.com`** → publish product, service, and job; place order as customer; book service; submit job application; verify statuses update & audit logs record each action.
7. Test mobile responsiveness (`<= 720px`) across Home, Reels, Marketplace, Messages, and Admin.
