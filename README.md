# Classical Academy (ক্লাসিক্যাল একাডেমি)

Bengali e-learning platform for Classes 6–10. Static front-end (no build step) + Supabase backend. Deploys directly on Cloudflare Pages.

## 1. Supabase setup
1. Create a project at supabase.com.
2. **SQL Editor** → paste all of `supabase/schema.sql` → **Run** (tables, RLS, RPCs, storage buckets).
   Then paste all of `supabase/migration_002_platform.sql` → **Run** (Phase 2: trials, installments, inbox, notifications, review workflow, promo codes, audit log, moderator/teacher permissions…). It is idempotent and additive. **Always run it AFTER `schema.sql`** — re-running `schema.sql` resets policies, so run the migration again afterwards.
   Upgrading an existing live project? Skip `schema.sql` and run only `migration_002_platform.sql`.
3. **Authentication → Providers → Email**: keep *Confirm email* **ON** (required email verification).
4. **Authentication → URL Configuration**: set *Site URL* to your final domain (e.g. `https://classicalacademy.com`) and add it, plus `https://<project>.pages.dev` and `http://localhost:8099`, to *Redirect URLs*.
5. **Google Sign-In** (optional): Authentication → Providers → Google; create OAuth credentials in Google Cloud Console with the callback URL Supabase shows. Set `ENABLE_GOOGLE = false` in `js/config.js` to hide the button.
6. **Project Settings → API**: copy *Project URL* and the **anon public** key into `js/config.js`. Never use the `service_role` key.
7. Register in the app, verify your email, then in SQL Editor run:
   `update public.profiles set role = 'super_admin' where email = 'you@example.com';`
   After that, manage all other roles from **Admin → ব্যবহারকারী**.

## 1b. Edge Functions (optional but recommended)
Install the Supabase CLI, `supabase login`, `supabase link --project-ref <ref>`, then:
```
supabase functions deploy login-id        # login with mobile number / username
supabase functions deploy ai-tutor        # AI tutor + doubt help
supabase secrets set AI_API_KEY=sk-ant-...   # AI provider key: ONLY here, never in js/
# optional: supabase secrets set AI_MODEL=claude-haiku-4-5 AI_DAILY_LIMIT=40
```
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` are injected automatically into functions. Without these functions the app still works: email login works, and the AI tutor page shows a friendly "not available" message.

**Password-reset code (OTP):** Authentication → Email Templates → *Reset Password* — add `{{ .Token }}` to the template so the email also contains a 6-digit code. The forgot-password page accepts either the link or the code.
**Mobile verification (OTP):** needs an SMS provider (Authentication → Providers → Phone, e.g. Twilio). Without one, the "মোবাইল যাচাই করুন" button reports that SMS is unavailable; nothing else is affected.

## 2. Run locally
`python3 -m http.server 8099` in this folder, open http://localhost:8099

## 3. Deploy to Cloudflare Pages
1. Push this folder to a GitHub repository.
2. Cloudflare → Workers & Pages → Create → Pages → Connect to Git → pick the repo.
3. Framework preset: **None**; build command: *(empty)*; output directory: `/`.
4. Deploy. Every push to the main branch redeploys automatically; SSL is free.
5. Custom domain: Pages project → Custom domains → add your domain and follow the DNS prompt.
6. Add the final domain to Supabase *Redirect URLs* (step 4 above).

## 4. First steps as Super Admin
Admin → সাইট সেটিংস (bKash/Nagad/Rocket numbers) → বিষয় (subjects) → শিক্ষক → কোর্স → পাঠ → পরীক্ষা/প্রশ্ন → বই/স্টোর → ওয়েলকাম পেজ.

## 5. Panels and who can do what
| Area | Super Admin | Admin | Moderator | Teacher |
|---|---|---|---|---|
| Users / roles | all (appoints admins) | students, teachers, moderators; suspend | view / search / warn | — |
| Courses, lessons, exams | all | all | review, approve/reject/request changes, publish/hide | own only (go to review) |
| Enrolment, installments, free trials (7 days default) | ✓ | ✓ | ✓ | — |
| Payments, prices, promo-code changes, confirm/reject orders | ✓ | ✓ | ✗ (stock + order status only) | — |
| Inbox, campaigns (after approval), banners, menus, FAQ, reports, helpdesk | ✓ | ✓ | ✓ | doubts |
| Question bank, batches | ✓ | ✓ | — | own |
| Branding, welcome editor (draft/preview/publish), system health | ✓ | — | — | — |
| Audit log | ✓ | ✓ | — | — |
Permissions are enforced by Postgres RLS and `security definer` functions (not just hidden buttons). Super Admin is never granted automatically (step 7 above).

## Folder structure
```
js/pages/        student, exams, profile, public, student-extra, course-extras, admin (+admin-core CRUD engine)
js/admin/        registry, helpers, admin-extra (reports, audit, roles, branding, health, welcome editor, helpdesk)
js/moderator/    enrolment, trials, inbox, review, moderation, store ops, menus, FAQ, marketing, videos
js/teacher/      batches, question bank, my activity
supabase/        schema.sql, migration_002_platform.sql, functions/{login-id,ai-tutor}
tests/           smoke.cjs + mock-supabase.js (UI), rls_test.sql (real Postgres policy tests)
```

## Known limitations (honest list)
- Edge Functions, SMS OTP, email OTP template and live e-mail verification could not be exercised against a real Supabase project here; the code paths are written and the UI degrades gracefully when they are missing.
- Payments remain manual (TrxID). Biometric = device app-lock. The permission matrix page is read-only.
- Multiple profiles on one device = remembered accounts (tap to prefill); sessions/passwords are never stored.
- Certificates and attendance are not built. Suspended accounts are blocked at app start and from course access/checkout, but not from every individual RPC.

## Notes
- Payments are manual (bKash/Nagad/Rocket TrxID) and verified by an admin under **অর্ডার**; a gateway can replace `checkout()` later.
- Biometric login is a device app-lock (WebAuthn); the AI tutor needs the `ai-tutor` Edge Function (section 1b).
- Offline content is stored per device in browser Cache Storage.
- Security headers/CSP are in `_headers`. If you add other external hosts, update the CSP.
- `tests/` is not needed in production: `node tests/smoke.cjs` (server on :8099 + Playwright, mock backend) and `tests/rls_test.sql` (49 policy/RPC assertions on a real Postgres after both SQL files).
