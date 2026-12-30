# Custom Notifications + Limits & Security: setup

Code copy karne ke baad yeh steps zaroori hain. Inke baghair naye features kaam nahi karenge.

## 1. Database (Supabase > SQL Editor)
Pehle backup lein. Purani migrations (102 tak) apply honi chahiye. Phir order mein run karein:
1. supabase/migrations/103_platform_settings.sql
2. supabase/migrations/104_admin_broadcasts.sql

104 agar notice de ke pg_cron available nahi, to Database > Extensions mein pg_cron on karke 104 dobara run karein.

## 2. Edge Functions (VS Code terminal)
    npx supabase functions deploy secure-auth --no-verify-jwt
    npx supabase functions deploy dispatch-broadcast-push
    npx supabase functions deploy verify-upload

Secrets (Supabase > Edge Functions > Secrets):
- TRELQO_APP_ORIGIN  (live site ka address, aakhir mein / ke baghair)
- WEB_PUSH_VAPID_PUBLIC_KEY, WEB_PUSH_VAPID_PRIVATE_KEY, WEB_PUSH_VAPID_SUBJECT
- CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
App environment: NEXT_PUBLIC_WEB_PUSH_VAPID_PUBLIC_KEY

## 3. Dashboard switches
- Authentication > Hooks > "Before user created" = public.hook_before_user_created  (accounts per device / IP)
- Teams/Enterprise plan ho to: "Password verification attempt" = public.hook_password_verification
  Is hook ke saath secure-auth function ki zaroorat login ke liye nahi rehti; dono ek saath chalane se har ghalat
  password do dafa count hoga, is liye hook on karein to secure-auth ko delete kar dein (reset limit bhi us ke saath jayegi).
- Authentication > Attack Protection > CAPTCHA aur Rate Limits on rakhein.
- verify-upload deploy hone ke baad Admin > Platform Settings mein "Verify Cloudinary uploads" on karein.
  Cloudinary ke upload preset "trelqo_upload" mein bhi max file size set karein.

## Test (2 asli accounts + admin)
1. Admin > Custom Notifications > Send to All Users. A aur B dono ko bell aur popup mile.
2. A read kare; B ke paas unread rahe. Refresh aur dobara login ke baad bhi rahe.
3. Offline account login kare to notification maujood ho.
4. Normal account se admin page na khule.
5. Dono accounts mein push on karke ek aur broadcast bhejein.
6. Platform Settings mein Posts = 2 karein; teesra post block hona chahiye.
7. 5 ghalat password ke baad account lock ho.

## Jaanne wali baatein
- "Per day" limits rolling 24 ghante ki hain; follow limit rolling 1 ghante ki. Admin session par limits lagti nahi.
- Purani limits (10 follows/day, 3 media posts/day) ab settings se chalti hain.
- Free/Pro plan par login lock sirf app ke andar se login par lagta hai; koi Supabase Auth API ko direct call kare
  to sirf Supabase ke apne rate limits lagenge.
- secure-auth ke zariye login Supabase ko function ke IP se jata hai. Traffic zyada ho to Auth rate limits dekhein.
- Ads ki Cloudinary uploads par server-side size check nahi hai.
- "Delivered" ka matlab notification user ke notification center mein save ho gayi. Push ke numbers alag hain.
