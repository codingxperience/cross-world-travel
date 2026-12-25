# Cross World Travel

Open the [live app](https://www.crossworldtravel.com) or browse the [Cross World Travel repository](https://github.com/codingxperience/cross-world-travel).

The traveller app runs on Android, iOS and the web from one React and TypeScript client. Capacitor packages the interface into Android Studio and Xcode projects. A Django API, staff desk and email worker share a PostgreSQL database. The traveller app uses the original home screen, destination catalogue and globe navigation. The interactive prototype is also available at `?showcase` in the Vite dev server.

## Run on Windows

Use Node 24, pnpm 11.25 and Python 3.12. From this checkout, run the following in PowerShell.

```powershell
pnpm install --frozen-lockfile
pnpm build
py -3.12 -m venv .venv
./.venv/Scripts/python.exe -m pip install -r server/requirements.txt
./.venv/Scripts/python.exe server/start_local.py
```

Open `http://localhost:8000`. The launcher migrates a local SQLite database, collects staff-console assets and starts the email worker. Local account links are written under `server/.mail`. Open the newest message addressed to your test account. Files in that directory contain short-lived credentials. They are excluded from source control. For UI development, run pnpm dev in a second terminal. The default dev server on port 5173 proxies API requests to port 8000. Use `http://localhost:5173/?showcase` to review the original prototype.

## Try one journey

1. Open **Cairo & Giza** on the home screen, select **Plan this journey**, create an account and follow the verification email to choose a password. Sign in and send the travel request.
2. In a second PowerShell terminal, activate local settings with `$env:TRAVEL_ENV='local'`. Run `./.venv/Scripts/python.exe server/manage.py createsuperuser`. Use this administrator only to manage staff. At /staff/ grant an operator **Staff status** and membership in the **Travel desk** group. Registration from the mobile app always creates an ordinary traveller.
3. As an operator, open the request, add a quote with the total, currency, inclusions and expiry. To ask for a photo, enable **Attachment requested** on that request. Staff can reply through **Messages**.
4. The traveller opens **My requests** and refreshes the travel file to see updates. Accepting a quote records its actual identifier. The operator can then record the supplier, booking reference and confirmed itinerary under **Confirmations**. The traveller can see this in the same file.

## Install on phones

Set VITE_TRAVEL_ORIGIN to the actual HTTPS origin serving Django and build the native clients with pnpm mobile:sync. The origin is public configuration. Keep database, email and signing secrets out of the client and every Vite-prefixed variable. For Android, open android/ in Android Studio. For iOS, open ios/App/App.xcodeproj on a Mac with Xcode. The provisional bundle ID is com.crossworldtravelagency.travel. Confirm it in the agency's developer accounts before signing. Test a physical device on each platform. Native tokens are deliberately held in memory and sign-in is required after a cold restart. A release-source archive contains the projects and build instructions. Generate fresh native web assets with the intended server address before building.

**Build mobile previews** compiles the Android app and the iOS Simulator target on the `mobile-beta` branch. It also runs manually in GitHub Actions. A run with no API origin only checks compilation. Providing a working HTTPS origin enables the Android debug APK artifact.

### Google Play internal testing

1. In the agency's Play Console account, create the app and confirm the Android package name. Create an upload keystore in Android Studio, or reuse the existing upload key if the package is already registered. Keep an agency-controlled backup.
2. Set the GitHub environment **mobile-beta** variable `VITE_TRAVEL_ORIGIN` to the HTTPS origin of the deployed Django service. Add the environment secrets `ANDROID_UPLOAD_KEYSTORE_BASE64` (base64-encoded keystore), `ANDROID_UPLOAD_ALIAS`, `ANDROID_UPLOAD_STORE_PASSWORD` and `ANDROID_UPLOAD_KEY_PASSWORD`. Configure the environment to accept release jobs from the trusted release branch.
3. Run **Build Google Play internal bundle** from Actions. Choose an unused version code greater than the last upload. The job checks both device API origins, builds the release app and verifies the signed bundle. Download the artifact and extract `app-release.aab`.
4. In Play Console, open **Testing → Internal testing**. Set up Play App Signing on the first release, upload the bundle and roll out to the internal track. Add the client's Google account to the testers list. Once the release is available, copy the opt-in link. The client opens that link with the invited account and installs from Google Play.

### iPhone external testing with TestFlight

1. With the agency's Apple Developer membership active, register its bundle ID and create the matching iOS app in App Store Connect. On a Mac, open `ios/App/App.xcodeproj`, select the agency's signing team for the App target, and save the team selection in the project. The shared App scheme archives the Release configuration.
2. Connect the repository and configure the first Xcode Cloud workflow in Xcode. Set the workflow variable `VITE_TRAVEL_ORIGIN` to the deployed Django HTTPS origin. Select the App scheme and add an iOS **Archive** action with **TestFlight and App Store** deployment preparation. The post-clone script checks the API and syncs the production client into Capacitor before Xcode builds.
3. Start the workflow. After Apple processes the signed build, open **TestFlight** in App Store Connect. Create an internal group, then an external group for the client. Add the processed build to the external group, supply the requested beta review details and submit it. Once Apple approves external testing, invite the client by email or enable the group's public link. The client installs Apple's TestFlight app and accepts the invitation.

The agency can enroll and set up the backend in parallel. The first client-device check should include receipt of a verification email, submission of a travel enquiry and retrieval of a staff reply after closing and reopening the app. Guest flight results depend on routes the agency has published.

## Operate the service

The Dockerfile builds the frontend and serves the compiled assets, API and staff console together. Run one web process and one background worker using the same application image and database. In a container, the working directory is /app/server. Run python manage.py migrate --noinput and python manage.py setup_desk once per deployment. The default web command is python serve.py. The worker command is python manage.py work_mail. The worker retries transient email failures and prunes expired links, sessions and throttle counters. Monitor worker liveness, queue age, email delivery failures, disk use and database backups. Perform a restore rehearsal before accepting customer documents.

Staff start at `/staff/`; the Travel workspace provides the in-app traveller conversation inbox, requests, quotes, confirmations and published flights. Each accepted traveller message is saved with an email notification job for the CWT inbox; failed notification attempts remain queued for retry. Email links staff to the protected conversation. The database console remains the source of truth for all messages. Email sent to or from an agency Gmail mailbox stays in Gmail and is not imported into the travel console. Signed-in travellers can attach JPEG/PNG photos up to 2 MB or record a voice note up to 45 seconds in an existing request conversation. Media is normalized or converted to bounded formats, stored in the private PostgreSQL table, available only to that traveller and authorized staff, and excluded from browser and CDN caches. Android asks for microphone permission at runtime; iOS declares its microphone purpose in the app manifest.

| Setting | Purpose |
| --- | --- |
| DJANGO_SECRET_KEY | At least 50 random characters supplied by the hosting secret manager. All instances must use the same key. |
| PUBLIC_ORIGIN | Canonical HTTPS origin for account email and public pages. |
| PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD | Private PostgreSQL connection. Production requires verified database TLS. Install the provider CA for libpq, for example through a mounted PGSSLROOTCERT file. |
| SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD | Authenticated agency email over STARTTLS, normally on port 587. |
| MAIL_FROM, SUPPORT_INBOX_EMAIL | Verified sender and staff notification recipient. Customer replies and new support notifications go to `info@crossworldtravel.com` by default. |
| TRUSTED_PROXY_IP | Exact IP of the TLS ingress. Block direct public access to Waitress. Configure that single proxy to overwrite X-Forwarded-For and X-Forwarded-Proto. The app uses the resulting trusted client address for rate limits. |
| BIND_HOST, PORT, WEB_THREADS | Web listener and worker-thread count. Defaults are 0.0.0.0, 8000 and four threads. Size the number of processes/connections to match the database capacity. |
| HSTS_INCLUDE_SUBDOMAINS, HSTS_PRELOAD | Optional flags for an owner who controls HTTPS across the entire domain. Default is off. HSTS for the application host is enabled in production. |

The static site and API share an origin in a browser. The device has a separate CORS allowlist, rejects cookie-authenticated requests and sends a bearer header. Upload traffic must also be bounded at the ingress. Images are limited to one per request and are re-encoded to JPEG without the original name or metadata. Message photos and voice notes are stored separately from message text with database row-level security enabled and public Supabase roles revoked. Staff downloads require an authenticated permission check; traveller downloads also verify conversation ownership. The database is the source of truth for ownership, quotes, sessions, throttle counters and queued work. Additional web processes can use the same database. No throughput target has been certified.

Public paths for your deployed origin are /privacy, /terms and /delete-account. Before publication, confirm the agency contact, legal operator, actual infrastructure providers, backup retention, supplier terms, rights to imagery and the disclosures in both stores. The app supports agency-assisted bookings and optional hosted quote checkout. The desk handles supplier inventory, confirmations, ticket issuance and refunds.

## Vercel client review deployment

`Dockerfile.vercel` builds the React client and Django API into one HTTPS service. Django runs in Vercel's Frankfurt region (`fra1`) to stay close to the Supabase EU Central database; Vercel serves static assets through its global CDN. `vercel.json` schedules mail delivery every five minutes and daily expiry cleanup. The mail cron runs on Production deployments and uses `CRON_SECRET` bearer authorization. The generated Vercel URL can be opened on a phone browser and shared with the client. It does not install an Android or iOS package; Play internal testing and TestFlight still use the Capacitor builds described above. A custom domain is optional for the review link.

The five-minute mail schedule requires Vercel Pro or Enterprise; Vercel Hobby rejects schedules that run more than once per day. Apply pending database migrations before deploying this version to production traffic. If SMTP is missing, the protected mail cron returns HTTP 503 and leaves queued emails for a later run. Confirm a successful cron run and receive both a support notification and a password-reset email before sharing this version for review.

Connect the public GitHub repository to a Vercel project, select the `container` framework, and use `main` as its production branch. Configure these server-side environment variables for Production:

The container marks itself as running on Vercel. In production, `TRAVEL_PUBLIC_ORIGIN` sets the public app address. Deployments configured with `PUBLIC_ORIGIN` can continue to use that variable. An optional `LEGACY_PUBLIC_ORIGIN` keeps the mobile API available to existing builds and redirects visitors to the current address. Preview deployments use their own explicit host and environment.

| Variable | Use |
| --- | --- |
| `DJANGO_SECRET_KEY` | Random key of at least 50 characters. |
| `TRAVEL_PUBLIC_ORIGIN` | Set to `https://www.crossworldtravel.com`. This takes precedence over `PUBLIC_ORIGIN`. Vercel redirects the bare domain to www. The production app also recognises the previous Vercel address and resolves it to www. |
| `LEGACY_PUBLIC_ORIGIN` | Defaults to `https://crossworldtravel.vercel.app` on the Cross World production deployment. Web pages redirect to www and the mobile API continues to accept existing clients. |
| `DATABASE_URL` | Supabase shared transaction-pool URL on port 6543 with `pgbouncer=true`. The app forces verified TLS and disables prepared statements. |
| `CRON_SECRET` | Random secret of at least 32 characters for Vercel's scheduled requests. |
| `TRAVEL_INVITE_ONLY` | Defaults to `0` in the Vercel image, which enables public signup with email verification. Set to `1` for invitation-only testing. |
| `GOOGLE_OAUTH_CLIENT_ID` | Optional Google Web application client ID. Enables Google sign-in when both Google values are set. |
| `GOOGLE_OAUTH_CLIENT_SECRET` | Secret for the same Google OAuth client. Set only in the backend environment. |
| `SMTP_PASSWORD` | Required for email delivery. Add the Hostinger mailbox password as a Production secret. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER` | Optional overrides. The Vercel image uses Hostinger SMTP over STARTTLS on port 587 and signs in as `info@crossworldtravel.com`. |
| `MAIL_FROM` | Optional override. The Vercel image sends from `info@crossworldtravel.com`. SMTP deployments use the authenticated mailbox as the sender if these addresses differ. |
| `SUPPORT_INBOX_EMAIL` | Staff destination for new traveller messages. Defaults to `info@crossworldtravel.com`. An override only changes internal routing. |
| `DUFFEL_ACCESS_TOKEN` | Duffel API credential. A `duffel_test_…` token enables sandbox search and test orders in Preview and Production. A `duffel_live_…` credential is accepted only by Production after Duffel live access is activated. |
| `FLUTTERWAVE_ENABLED` | Set to `1` to enable hosted Flutterwave checkout after the matching database migration is applied. |
| `FLUTTERWAVE_SECRET_KEY` | Server-only Flutterwave key. Use a test key with a Duffel test token, or a live key with a Duffel live token. |
| `FLUTTERWAVE_WEBHOOK_SECRET` | Secret hash configured on the Flutterwave webhook endpoint. |
| `FLUTTERWAVE_CURRENCIES` | Comma-separated currencies enabled for the Flutterwave merchant account and matching Duffel fares. Defaults to `USD`. |
| `FLIGHT_SERVICE_FEE_PERCENT` | Disclosed Cross World service fee added to the customer-facing flight total. Defaults to `5` percent; set it to the agreed rate before live checkout. |

Keep `DATABASE_URL`, SMTP credentials, `DJANGO_SECRET_KEY`, `CRON_SECRET`, Duffel credentials and Flutterwave credentials in Vercel's encrypted environment settings. Never expose them through `VITE_*` variables. The booking flow collects payment through Flutterwave, verifies it server-side, then pays for the airline order from Duffel Balance. Flutterwave does not automatically top up Duffel Balance. Live bookings require enough Duffel Balance to cover the supplier fare. Test bookings use sandbox credentials and never issue real tickets. Do not add the Supabase service-role key to this app; Django uses PostgreSQL directly and enforces the existing per-user access rules.

For shared Supabase pooler hosts, Django uses the bundled [Supabase Root 2021 CA](https://supabase-downloads.s3-ap-southeast-1.amazonaws.com/prod/ssl/prod-ca-2021.crt) with hostname verification. This public certificate is used for both runtime and migration connections and expires in April 2031. Set `PGSSLROOTCERT` to the path of a replacement CA file if Supabase rotates the certificate before then.

For a one-off schema migration, temporarily add the Supabase session-pool URL as the Production `DIRECT_URL` secret, then run Django with `TRAVEL_MIGRATIONS=1` through `vercel env run`. This selects `DIRECT_URL` only for that command. Remove `DIRECT_URL` after the migration. Run `setup_desk` once, then create the agency's staff administrator through the production management command. Do not put schema migrations in the container startup command.

Invite-only mode keeps guest search and password sign-in open. With the review environment variables set, run `python server/manage.py issue_invite tester@example.com` and give the tester the code privately. Select **Create an account**, enter the invitation email and code, and choose a password. The code expires after 24 hours or its first successful use. Issuing a new code replaces the previous one for that email. Existing testers can sign in with their current password.

Use a **Web application** OAuth client in Google Cloud for Google sign-up and sign-in. Add `https://www.crossworldtravel.com/auth/google/callback` to **Authorized redirect URIs** on the existing client. Keep the previous callback during the transition. Choose an External audience so client accounts outside your organisation can sign in. The app only requests the basic identity scopes `openid`, `email` and `profile`. Apply the Django migrations and redeploy after adding the Google credentials.

Google can create a traveller account with the user's verified email and name while `TRAVEL_INVITE_ONLY=1`. Email and password testers can still use their existing accounts. Installed clients must include the Google callback handler. Rebuild them after changing the bundle identifier or public origin.

To open email-based signup, set `TRAVEL_INVITE_ONLY` to `0`. Password resets remain available when email registration is closed. Set the SMTP values above and verify SPF, DKIM and DMARC with the domain's email provider. Send a test message from a traveller account and confirm the CWT mailbox receives the notice and opens the correct staff record. Then request a reset for the test traveller and confirm their own inbox receives the link from CWT. Use the link to set a new password, sign in with it, and check that the same link cannot be reused.

## Flutterwave quote checkout

1. Apply `travel.0010_quote_payment` before setting `FLUTTERWAVE_ENABLED=1`. Use the session-mode database connection for this migration. The app and existing quotes work before activation.
2. Set `FLUTTERWAVE_SECRET_KEY` and `FLUTTERWAVE_WEBHOOK_SECRET` as Vercel Production Secrets. In Flutterwave, configure `/payments/flutterwave/webhook` on the canonical HTTPS origin with the same webhook secret hash and enable retries. `FLUTTERWAVE_CURRENCIES` defaults to `USD`. Add currencies only after confirming they are enabled for the merchant account.
3. Create a new quote from the request in the Travel Desk. New quotes in enabled currencies automatically include checkout. Include taxes, inclusions, and the agreed cancellation and refund terms. The traveller accepts the quote and opens hosted checkout from their travel file. Use a separate test request with sandbox keys. Test payments are labeled and cannot confirm a supplier booking.
4. Check verified results in **Quote payments** in the travel desk console. For an uncertain checkout or a verification mismatch, look up the payment reference in Flutterwave before asking the customer to pay again. If a live payment requires a refund, reconcile it in the Flutterwave dashboard and tell the traveller through the travel file.

## Flutterwave and Duffel flight checkout

1. Apply `travel.0015_duffel_flight_booking` before enabling flight checkout. This migration creates the protected booking and payment reconciliation records.
2. Configure `FLUTTERWAVE_ENABLED=1`, the Flutterwave server key and webhook secret, and the canonical `/payments/flutterwave/webhook` URL. Add the exact Duffel fare currency to `FLUTTERWAVE_CURRENCIES` only if that currency is enabled for the Flutterwave merchant account.
3. Keep provider modes aligned: use a Flutterwave test key with a `duffel_test_…` token, and a Flutterwave live key with a `duffel_live_…` token. The app disables checkout if the modes do not match. Never charge a real Flutterwave payment for a Duffel test offer.
4. In live mode, keep enough money in Duffel Balance to cover bookings. A successful Flutterwave payment does not move money into Duffel. Duffel Balance pays the airline when the order is created. Test mode uses simulated airline orders and has no real ticket or payment.
5. The traveller must be signed in, review the refreshed fare, enter every passenger's legal details, and agree to the data-sharing and airline terms. Flutterwave success is verified on the server before a Duffel order is attempted. If payment succeeds but the fare changes or the supplier result is uncertain, the app marks the booking for staff review and tells the traveller not to pay again.
6. Reconcile each booking in **Duffel flight bookings** in the travel desk console. The `cwtf-…` booking reference is sent to Flutterwave as the transaction reference and into Duffel order metadata. The ledger shows customer total, supplier fare, service fee, Flutterwave transaction ID and Duffel order ID. The default service fee is 5% and is shown separately before checkout. It is gross agency revenue, not net profit: account for Flutterwave processing, settlement, currency-conversion and transfer costs before choosing a production rate.
7. Cancellation terms are shown when Duffel supplies them, but customer cancellations and refunds are not automated yet. Check the airline's cancellation quote and refund amount first. Duffel returns any eligible refund to the original funding method (the Duffel Balance in this setup), so the agency must separately refund the traveller through Flutterwave. Do not promise a blanket no-refund policy: the fare may be refundable, partially refundable, non-refundable, or provide airline credit, and local consumer rules may also apply.

For daily cash reconciliation, search the shared `cwtf-…` reference in Flutterwave Transactions, compare the successful customer charge with the net amount and fee in the matching Flutterwave settlement, then check the corresponding Duffel order and Balance debit. The Duffel Balance dashboard provides dated transactions and CSV/PDF exports; set a low-balance alert there so new orders do not fail for lack of prefunding.

## Duffel hostel booking

The Hotels service uses Duffel Stays when enabled and is presented to customers as **Hostels**. Travellers search available hostels worldwide, choose a room rate, enter the lead guest details for each room, and pay through Flutterwave. Before opening payment, the server fetches current rates and creates the Duffel quote in the background. The customer only sees a refreshed price if the total changed. Rates that cannot be charged to Duffel Balance are hidden, and any amount due at the property is shown separately. Stay bookings do not currently add the flight service fee.

The app uses the same `DUFFEL_ACCESS_TOKEN` as flights, but Duffel Stays access must also be enabled for the team. If the token works for flights but Stays search is unavailable, request Stays API access from Duffel before troubleshooting the app. Configure Flutterwave currencies and test/live keys to match the Duffel token mode. In live mode, keep sufficient Duffel Balance available: Flutterwave collects from the traveller, while Duffel Balance is debited for the hostel booking. These are separate balances and money does not transfer automatically between them.

The travel desk can reconcile stays in **Duffel stay bookings** using the `cwts-…` reference. It records the customer payment, amount due at the property, Flutterwave transaction and Duffel confirmation. If payment succeeds but Duffel does not confirm the booking, the traveller is told not to pay again and the request is flagged for staff review. Customer cancellations and refunds are not automated; confirm the supplier's cancellation terms and refund outcome before processing any customer refund.

## Search and Egypt approval

To publish a traveller-facing update, open **Travel → Trips**, find the request by destination, customer email, or reference, choose **Update status**, and save. An optional note appears with the progress card in Support. Quote, payment and supplier confirmation milestones come from the corresponding records.

A cold start at the root plays the bundled Cross World launch film and opens the guest home. Direct links open their destination immediately. Guests can search in English or Arabic. The travel desk can maintain dated flight options under **Published flights** in the staff console. Only published flights matching the route, date, cabin, stops and local departure time are returned. If no flights match, the traveller can request a quote with the same itinerary.

For Egypt security approval, add the agency-approved two-letter passport country codes under **Approval countries**. Leave the list empty until the agency supplies it. Eligible travellers attach a JPEG or PNG image of their flight ticket, up to 2 MB. The desk reviews the ticket before applying. A regular Egypt holiday enquiry remains separate.

Travellers can select **Profile → Currency** or choose GBP or USD on the enquiry. The desk sees the requested currency and issues a quote in a specified currency. Preview-only catalogue estimates use the historical [Federal Reserve DEXUSUK observation](https://fred.stlouisfed.org/data/DEXUSUK) of 1.2376 USD per GBP on 2 January 2025.

## Verification commands

```powershell
$env:TRAVEL_ENV = 'local'
./.venv/Scripts/python.exe server/manage.py test travel
./.venv/Scripts/python.exe server/manage.py makemigrations --check --dry-run
pnpm typecheck
pnpm build
pnpm audit
pnpm exec playwright install chromium
node scripts/mobile-smoke.cjs
```

The smoke test targets an isolated local server, selects a random email and deletes its account on success. Set SMOKE_PYTHON to your virtual environment's interpreter if it is not active. The Chromium executable and local origin can be selected with BROWSER_PATH and SMOKE_ORIGIN. PostgreSQL concurrency tests run when the local test settings include the PG connection variables. Use a disposable database role with test database creation permission. See VERIFICATION.md for the actual run and remaining release work.
