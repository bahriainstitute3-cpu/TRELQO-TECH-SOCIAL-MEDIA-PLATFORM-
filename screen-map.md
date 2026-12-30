# Qlipzagram CONNECT — App Screen Map

Yeh map repo ke current UI code par based hai. Zyada tar screens ek hi app shell mein `?view=...` ke zariye khulti hain. `/admin/login` aur `/admin/dashboard` bhi main app ko re-export karte hain. Jo screen ya flow code mein nahi mila us ke aage `[MISSING]` hai.

## App shell

- Sidebar: Home, Explore, Reels, Inbox, Create, More. Sidebar collapse/expand hoti hai. More menu mein Communities, Saved, Marketplace, Services, Jobs, Drafts, Verification, Analytics, Ads, Business, Settings, Support aur Admin links hain.
- Mobile bottom navigation: Home, Explore, Create, Reels, Profile.
- Header: global search, account/avatar menu aur create action. Search panel query, results, close aur clear controls deta hai.
- Feed/listing cards mein context ke mutabiq profile, like, comment, save, share, report, follow, contact, apply/join/attend aur owner delete actions hain.
- Data load hote waqt text/skeleton; errors status message ya available retry control mein.

## Screens (numbered)

### 1. Sign in / Sign up
**Sections:** Brand; welcome/join copy; auth form; forgot password; Google sign-in; mode toggle; status.
**Inputs/actions:** Sign-up mein Name; Email; Password; submit account create/login karta hai; Forgot password reset email bhejta hai; Continue with Google OAuth kholta hai; toggle login/signup badalta hai.
**Popup:** Saved device accounts ke liye account manager.
**States:** Busy “Please wait”; auth error; Supabase config na ho to Connect Supabase setup screen.
**[MISSING]** Password visibility toggle.

### 2. MFA verification
**Sections:** Security heading/instructions; one-time code input; verify; recovery/authenticator switch; error; logout.
**Actions:** Verify and continue; Use a recovery code; Use authenticator app instead; Cancel and log out.
**States:** MFA check/submit pending; factor ya code error; verified factor unavailable message.

### 3. Password recovery
**Sections:** Brand; security heading; new-password form; status.
**Actions:** New password input; Update password.
**States:** Busy submit; success/error status.

### 4. Account confirmation
**Sections:** Verification heading; progress/result text; Return to Qlipzagram link.
**Behavior:** Callback verify karta hai; success par device accounts mein add karke app par wapas bhejta hai.
**States:** Verifying, success/redirect, invalid/expired/config/profile error.
**[MISSING]** Error par verification email resend action.

### 5. Home feed (`/`)
**Sections:** Header; Newest/Trending/Following tabs; post composer; recent joiners; Stories rail; feed posts; discovery rail.
**Actions:** Tabs feed badalte hain. Composer textarea; Image/Video post editor media mode kholte hain; Emoji menu; Post editor. Joiner profile/follow; Your story story editor; story tile viewer. Post actions: author/profile, like, comment/reply, save, share/repost, report, owner menu/edit/delete. Discovery rail hashtag/marketplace/leaderboard/explore links deta hai.
**Popups:** Emoji menu; post menu; comments/replies; liked-by; report; share; story viewer.
**States:** Workspace sync; feed loading/empty; pagination loading/end; errors status mein.

### 6. Explore (`/explore`)
**Sections:** Header; search; reel discovery strip; recommended posts/cards; discovery rail.
**Actions:** Search overlay/input/results; reel open; post social actions; recommendation feedback; content preferences link.
**Popups:** Explore search; post/reel menus, comments, share/report.
**States:** Loading, empty, recommendation/query error.

### 7. Search results (`/search?q=...`)
**Sections:** Query; tabs; results.
**Tabs:** Top, People, Posts, Reels, Hashtags, Communities, Marketplace, Services.
**Actions:** Search/submit; clear recent history; people profile/follow; post like/comment/save/share; hashtag search; product/service/job/community result relevant section kholta hai.
**Popups:** Post detail, reel viewer, report, comments.
**States:** Loading, empty/filter empty, search error.
**[MISSING]** Dedicated retry control.

### 8. Reels (`/reels`)
**Sections:** Vertical reel/media; creator; actions; feed mode; promoted job/ad; comments.
**Actions:** For You/Following/Trending/Newest; swipe/scroll; like/save/repost/share/comment/follow; profile; copy link; report/block; share to Story; job CTA; content preferences; close. Volume popover mein slider/mute. Comments input/send/load more.
**Popups:** Volume, comments, share, report.
**States:** Reel/more loading; no reels; recommendation/playback/comment errors; empty comments.

### 9. Profile (`/profile?user=...`)
**Sections:** Cover; avatar/name/username/verification; visits/headline/counts; location/bio/skills/links; actions; Posts/Reels/Reposted tabs (own profile mein Saved); media grid; listings.
**Own profile actions:** Switch account; settings; Edit profile; Share profile; leaderboard; notifications; Create post.
**Other profile actions:** Follow/Following/Requested; Share; Message; Report; Block. Followers/following counts lists kholte hain. Media tile post/reel kholta hai. Reels se aane par Back to reel.
**Popups:** Share profile; connections list; post detail; report.
**States:** Loading/unavailable; private lock; tab-wise empty; skeleton; load-more/retry/end.

### 10. Settings and privacy (`/settings`)
Search categories karta hai; clear search reset karta hai; category select isi screen ka section badalta hai; mobile Back history/Home.
1. **Security and account:** sessions/devices, MFA, export, account status/lifecycle controls.
2. **Accounts center:** device accounts, add/sign in/switch/logout.
3. **Edit profile:** avatar/cover upload; name, username, headline, bio, skills, location, links; save; View profile.
4. **Privacy:** public/private aur blocked users/unblock.
5. **Messages:** message privacy — everyone/followers/following/nobody.
6. **Content and reels:** recommendation/content preferences.
7. **Notifications:** notifications screen link.
8. **Browser push:** enable/disable.
9. **Saved content:** Saved link.
10. **Language and region:** language preference.
11. **Appearance:** theme/device settings, reduced motion/font scale.
12. **Screen time:** usage, limits/reminders.
13. **Leaderboard and rewards:** coins/rewards.
14. **Creator tools:** Ads link.
15. **Marketplace and services:** Marketplace link.
16. **Help and support:** Support link.
**Popups/states:** Account manager; security confirmations; component dialogs; no settings search match; component-specific loading/errors.

### 11. Inbox (`/messages`)
**Sections:** Primary/General/Requests/Activity; conversation list/search; selected conversation header; messages; composer.
**Actions:** Select/search conversation; New message; create group. Header details/mute/theme/clear/delete; group members; nickname. Request Accept/Delete/Block. Message reply/copy/forward/edit own text/delete; six quick reactions; selection mode forward/copy/delete for me/delete for everyone. Composer camera, image/video, emoji, text, Send; voice record/pause/resume/stop/discard/send. Files download/open; shared post/reel/profile opens target. Message search minimum 2 characters; voice playback speed selector.
**Popups/panels:** New message; group/add member; forward; nickname; chat details; group members; chat menu; report.
**States:** Conversation/message/older loading; empty inbox/conversation; no search result; pending request disables reply; upload/recording; unavailable attachment; errors.

### 12. Ads Manager (`/ads`)
**Sections:** Campaign guidance; Create campaign; campaign cards (status, media, copy, budget/spend/schedule, review note, destination, metrics).
**Actions:** Create dialog fields: title/content, budget, audience, media, destination, CTA, placements, schedule; submit/save. Destination link opens externally.
**States:** No campaigns; draft/submitted/approved/rejected/suspended; errors. External payment processing configured nahi.

### 13. Marketplace (`/marketplace`)
**Sections:** Catalog search/filter/sort/location; product grid; cart/orders.
**Actions:** Search/filter/sort; product detail; save; cart quantity/add/remove; checkout; order tracking/cancel; review/rating; seller contact; authorized admin publish/edit. Product deep link supported.
**Popups:** Product detail/editor, cart/checkout, review/confirmation.
**States:** Loading, no results, empty cart/orders, location permission/manual city, query/checkout errors.

### 14. Services (`/services`)
**Sections:** Search/filter/location; service cards/detail; booking and bookings.
**Actions:** Search/filter/save; date/time slot book; track/cancel; provider/admin accept/reject/reschedule/complete; review completed booking; contact provider. Service deep link supported.
**Popups:** Service detail/editor; date/slot booking.
**States:** Loading, empty results/bookings, unavailable slots, location prompt/manual city, query/booking errors.

### 15. Jobs (`/jobs`)
**Sections:** Search/filter; job cards/detail; applications/status; authorized admin publish/review.
**Actions:** Search/filter/save; Apply Now form (portfolio/LinkedIn/GitHub links and consent); submit; track status; admin review/status.
**Popups:** Job detail/application/editor.
**States:** Loading, no jobs, application status, errors. CV upload included nahi.
**[MISSING]** URL-based job detail route; selection app state se hoti hai.

### 16. Notifications (`/notifications`)
**Sections:** Activity & Alerts/unread count; filters; Follow Requests; notifications.
**Actions:** All activity/Follows/Likes & comments filters; Accept/Reject request; notification open target aur mark-read; per-item Mark read; Mark all as read.
**States:** All caught up; filter empty; unread count; query error.

### 17. Saved (`/saved`)
**Sections:** Library/count; Posts, Reels, Products, Services, Jobs tabs.
**Actions:** Tab switch; listing View/Book/Open Jobs relevant section kholta hai; Unsave item hataata hai; posts/reels par original actions.
**States:** Loading/error; category-specific empty state aur browse link.

### 18. Post drafts (`/drafts`)
**Sections:** Heading; Create post; draft cards (thumbnail, update time, text, media count, visibility).
**Actions:** Continue editing; Delete; Create post.
**States:** Skeleton loading; no drafts; load error.

### 19. Communities (`/communities`)
**Sections:** Community listing grid.
**Actions:** Create dialog; cards join/save/contact/profile; owner delete.
**States:** “Nothing here yet”; loading/error.
**[MISSING]** Community detail, member management ya discussion/feed screen.

### 20. My Business (`/business`)
**Sections:** Business presence intro; Create business page; business listings.
**Actions:** Create dialog; listing save/contact/profile/delete.
**States:** Empty; loading/error.
**[MISSING]** Business detail/dashboard, analytics, hours/contact management screen.

### 21. Verification (`/verified`)
**Sections/actions:** Verification application form, submit, application status.
**States:** Unsubmitted/existing status, loading, error; component confirmation.

### 22. Creator Analytics (`/analytics`)
**Sections:** Analytics data/cards/charts and metrics.
**Actions:** Data display/refresh behavior component mein; separate edit action nahi mila.
**States:** Loading, no data, query error.
**[MISSING]** Explicit retry button.

### 23. Leaderboard (`/leaderboard`)
**Sections:** Global ranking/reward list.
**Actions:** Member profile; Follow; ranking/reward information.
**States:** Loading, empty, query error.

### 24. Support (`/support`)
**Sections:** Tickets/conversations; new support request form.
**Actions:** Ticket create/reply; existing ticket open; failed email delivery retry.
**States:** No tickets; loading; ticket/send/delivery status.

### 25. Admin (`/admin`, `/admin/dashboard`)
**Sections:** Overview; users; orders/bookings/applications; moderation reports/message metadata; audit logs; admin tools.
**Actions:** Admin verification; suspend/restore; status updates; report review; catalog CRUD; audit log; verification review, verified activity, screen time, super-admin access.
**States:** Non-admin denied; loading/empty/error. Private DM text nahi dikhaya jata; aggregate stats/report metadata dikhte hain.
**[MISSING]** Parser `/admin/users`, `/admin/content`, `/admin/reports`, `/admin/messages`, `/admin/rewards`, `/admin/subscriptions`, `/admin/notifications`, `/admin/analytics`, `/admin/roles`, `/admin/security`, `/admin/settings` allow karta hai, magar in ke dedicated render screens nahi. `/admin/login` alag login UI nahi.

## Shared overlays, menus aur dialogs

- Create menu: post, story/status, product, service, job, business, community, ad. Job Jobs route kholta hai; baqi editor/dialog.
- Post editor: text/media, multi-media, visibility, comments/sharing/repost/download permissions, location/alt text; draft save/autosave, editor steps, publish.
- Story camera/editor/viewer: close, next/previous, progress, profile, shared post/reel open.
- Report dialog; post detail; liked-by; followers/following list.
- Share profile; post/reel-to-message picker; reel-to-story editor.
- New DM/group, add member, forward messages, nickname editor.
- Account manager: device account add/switch/remove/logout.
- Floating messages widget: recent conversations/chat.
- Chat menu/details/members; voice recorder; reel volume; emoji menus.
- Kuch confirmations browser-native prompt/alert use karte hain.

## Additional gaps

- **[MISSING]** Events screen/navigation nahi, jabki event listing type/attend action maujood hain.
- **[MISSING]** Upar listed community/business detail screens nahi.
- **[MISSING]** Accepted admin routes ke kai dedicated screens nahi.
- **[MISSING]** Login password visibility toggle.
- **[MISSING]** Account confirmation failure se verification email resend.
- **[MISSING]** Search aur Creator Analytics explicit retry controls.
- **[MISSING]** Global 404 screen; unknown `view` Home par fallback hota hai.
