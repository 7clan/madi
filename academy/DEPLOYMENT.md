# Academy integration — staging only
This branch is an integration prototype, not a production-ready release. The public site remains unchanged on main. The curriculum displayed without configuration is illustrative, not an offer for sale.

## Deployment
Create a client-owned Supabase project in a region approved for the client's data requirements. Run schema.sql followed by 002-booking-conflicts.sql, 003-security.sql 004-availability.sql and 005-account-revocation.sql via SQL editor after review. Grant academy_admin=true in the owner's app_metadata using the trusted Supabase admin API (never user_metadata). Enable email confirmation, configure SMTP and allowed redirects, set minimum password length to 12, configure authentication rate limits and MFA for project administrators. Never put a service role key or payment secret in client-side JS or GitHub. The UI uses short-lived secure HttpOnly cookies and a server-side session revocation table. Configure the Supabase recovery email template to deliver {{ .Token }} (the six-digit recovery code), enable SMTP and email verification. Student password recovery is implemented but requires sandbox validation; administrators use a separate owner-assisted recovery process. For first-time owner MFA, set ADMIN_BOOTSTRAP_CODE to a unique random 32+ character secret, share securely with the verified owner, then remove the secret after enrollment. Complete first factor enrollment in a controlled setup before exposing the admin account publicly. Admin API requests require a verified aal2 session. Do not enable paid sales without approved policies.

Create a separate Cloudflare Pages preview/staging project, using this branch, framework None, build command `node scripts/build.mjs`, output directory `dist`. Set the following server-side environment variables and secrets (all staging credentials):
- APP_ORIGIN: exact HTTPS origin, no trailing slash
- SUPABASE_URL
- SUPABASE_ANON_KEY
- SUPABASE_SERVICE_ROLE_KEY (secret)
- MOYASAR_SECRET_KEY (sandbox only initially)
- STREAM_ACCOUNT_ID
- STREAM_API_TOKEN (least privilege secret)
- STREAM_HOST (customer-...cloudflarestream.com)
- RATE_LIMIT_SECRET (random 32+ characters, required)
- ADMIN_BOOTSTRAP_CODE (temporary, owner enrollment only)
- TERMS_VERSION (approved policy version, not a placeholder)
- ACADEMY_SALES_ENABLED (leave false until approval and sandbox verification)

Publish approved course records and lesson records in Supabase using the owner dashboard. Store prices in halalas. Upload only authorized lesson videos into Cloudflare Stream, enable Require Signed URLs for every private video, disable downloads and restrict allowed embedding origins to the staging/production domain. Never publish paid media as static files or public YouTube links. No real course videos, prices or testimonials have been supplied.

## Payment
The API creates a server-priced order and requests a Moyasar hosted invoice. It checks invoice identity, amount, currency and status independently before allowing access. The browser's return URL is not proof of payment. Invoice notification is treated as a signal to re-fetch the invoice; it does not trust its stated status. One active order per student/course is enforced by a partial unique index. If an invoice creation response is lost, reconcile manually rather than retrying blindly. Before production, test paid/failed/expired/refunded invoices, retries, callback races, chargebacks, network failure, malicious requests and abandoned orders, and implement scheduled reconciliation and verified refund operations. Require a verified merchant account and confirm contractual fees, Saudi privacy, invoicing/tax and consumer protection obligations.

## Booking
Requests are stored with a requested status and Riyadh time, not automatically reserved. Confirm manually in the owner dashboard. The admin studio allows approval, decline and cancellation. Confirmed appointments use a database exclusion constraint to prevent overlap of fixed one-hour blocks. Public availability and owner slot management are implemented, as is cancellation of pending requests. Configurable duration and notifications remain future work. No booking payment is collected.

## Security gates before release
Test unauthorized access, cross-account access, tampered course prices, callback replay, session expiration, provider failures, RLS, private media playback, logout, mobile and Arabic. Configure Cloudflare rate limits and abuse protection, MFA, backup/restore, error monitoring, incident response, refund/reconciliation, privacy notice, retention and deletion process. Test real sandbox provider interactions. Signed URLs limit casual sharing, not screen recording or piracy. No guarantees of complete security. Demo course content is not actual published courses. Admin studio is available at /academy/admin.html; only a server-verified academy_admin can access its records. The admin studio can provision private direct uploads up to 200 MB. Larger or unreliable uploads require Stream dashboard or a future resumable tus integration. Require MFA for admin accounts before launch.

References: https://docs.moyasar.com/guides/invoices/creating-invoices ; https://developers.cloudflare.com/stream/viewing-videos/securing-your-stream/ ; https://supabase.com/docs/guides/database/postgres/row-level-security

Maintenance: purge expired rate buckets and revoked sessions on a scheduled basis; retain admin audit entries according to approved retention policy. Configure edge WAF and rate limits as an additional layer. Backups must be restore-tested. The policy page is a draft and cannot substitute for legal review.
