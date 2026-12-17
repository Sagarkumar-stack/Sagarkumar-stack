# FASTGO — Self-Drive Bike & Scooter Rentals

Full-stack local booking service for FASTGO-operated scooties and motorcycles in Semiliguda. Customers select a rental duration, see the price before booking, and submit a request that stays unconfirmed until approval is complete. FASTGO is not a marketplace, taxi, ride-hailing, or driver-dispatch service.

## Brand Identity

- **Brand:** FASTGO
- **Customer site:** Scooty & bike rentals · Semiliguda
- **Navy:** `#101B33` — primary identity
- **Yellow:** `#FFC928` — actions and highlights
- **White:** `#FFFFFF` — content surfaces
- **Light grey:** `#F3F6FA` — secondary background
- **Logo:** `apps/web/public/fastgo-logo.jpeg` and `apps/mobile/assets/fastgo-logo.jpeg`

## Workspaces

- `apps/web/` — React + Vite frontend for customers, partner bookings, and FASTGO administration.
- `apps/api/` — Separate Express + TypeScript backend with MongoDB persistence.
- `apps/mobile/` — Expo React Native Android/iOS customer app.
- `packages/shared/` — Shared frontend/backend types, pricing, and pickup location config.

The configured pickup point is [Semiliguda Bus Stand, near Sagar Hotel, Koraput Main Road, Odisha 764036](https://www.openstreetmap.org/?mlat=18.7065992&mlon=82.8543922#map=18/18.7065992/82.8543922). Call or WhatsApp **+91 91243 14053** to book. The customer web landing page lists FASTGO-owned Indian models including Honda Activa 6G, Hero Splendor Plus, Bajaj Pulsar N160, and TVS Jupiter 125; partner workflows remain in the back-office. Customers can post a review after a completed booking. A local travel guide links popular Koraput and Jeypore attractions to map directions.

## Customer Support

The customer website and mobile app provide FASTGO call and WhatsApp links, FAQs, and booking-linked support tickets. Customers can attach an image on the web support form, reply to tickets, and follow Pending, In Progress, and Resolved statuses. Admins can reply, review linked booking details, update ticket status, and edit the public support phone, WhatsApp URL, and support hours from the dashboard. The default contact is **+91 91243 14053** / [WhatsApp](https://wa.me/919124314053).

The mobile app uses a Home, Bookings, Support, and Profile bottom navigation and displays the FASTGO logo and fleet cards on its home screen.

Prices are displayed with the Indian rupee symbol (₹), never a dollar symbol. Existing daily, weekly, and monthly catalog amounts remain sample values and should be reviewed in the admin pricing/fleet screens before public launch. The `SEMILIGUDA15` promo provides 15% off, up to ₹50.

## Booking Durations and Controls

Customers can book 1, 2, or 3 hours at the vehicle's configured hourly tier, or use the existing daily, weekly, and monthly options. Suggested hourly prices are ₹150/₹250/₹350 for Maestro/Scooty, ₹180/₹300/₹400 for Splendor/Glamour, and ₹220/₹380/₹520 for Pulsar; other vehicles default to multiples of their current one-hour rate. Admins can adjust the hourly tiers and refundable deposit per vehicle, enable hourly durations, and configure doorstep delivery and per-hour late-return charges from the dashboard. Daily, weekly, and monthly rates are unchanged.

Booking requires admin-verified ID and a non-expired driving licence. Availability is checked against overlapping pending, approved, and active bookings; successful submissions reserve the vehicle. Booking and approval confirmations appear in the in-app notifications, with a return reminder scheduled one hour before the return time. Refundable deposits and delivery charges are shown separately in the quote.

## Authentication and Operations

Copy `apps/api/.env.example` to `apps/api/.env` and configure `MONGODB_URI`, a private admin email/password, a random JWT secret of at least 32 characters, and SMTP settings. The API uses MongoDB for all runtime persistence and provisions the admin account from the environment at startup. When the optional `FASTGO_LEGACY_SQLITE_PATH` exists and the target MongoDB database is empty, the API imports its records once; it refuses to overwrite an existing MongoDB dataset. After import, the API no longer loads the SQLite migration module. Start MongoDB before starting the API. Production startup fails if the JWT secret or admin credentials are missing. New customer accounts must verify their email before signing in; verification and password reset links are delivered through SMTP. In development without SMTP, the email preview is logged by the API and the verification link is shown in the customer account screen.

Login, registration, and recovery endpoints are rate-limited. Logout and password changes revoke active sessions. Customer account deletion anonymizes personal details while retaining booking records needed for business and financial history. The web app reports runtime errors to the first-party API; administrators can inspect recent reports in the security dashboard. Error reports are retained for 90 days.

Vehicle photos are fetched from Wikimedia Commons, restricted to permissive attribution licenses, cached by model, and credited in the customer interfaces. If Commons is unavailable or an image fails to load, FASTGO uses its local placeholder rather than a broken image. Public metadata, structured local-business data, `robots.txt`, and `sitemap.xml` support search indexing; update the canonical host in `apps/web/index.html`, `apps/web/public/robots.txt`, and `apps/web/public/sitemap.xml` if the production domain differs from `fastgo.app`.

## Payments

Bookings are submitted through the API to reserve availability, then customers continue in WhatsApp to arrange payment. Payments and refunds are confirmed manually by FASTGO staff in the admin dashboard; there are no in-app wallet or Razorpay payments.

## Quick Start

```powershell
Copy-Item apps/api/.env.example apps/api/.env
# Configure MongoDB and private credentials in apps/api/.env before starting the API.
npm.cmd run build
npm.cmd run test
npm.cmd run dev:api
npm.cmd run dev:web
npm.cmd run dev:mobile
```

## Public Web Hosting (Render)

The root `render.yaml` defines a free Render web service that builds the monorepo and serves the web app and API from one URL. Free API instances may sleep when idle and take time to wake up. MongoDB Atlas and an SMTP provider are separate services; the local MongoDB database is not uploaded.

1. Push this repository to GitHub and create a new Blueprint in the Render dashboard from `Sagarkumar-stack/Sagarkumar-stack`.
2. Before deploying, create an Atlas database user and allow the Render service to connect. Add its connection string as `MONGODB_URI` in the Render environment settings.
3. Configure `FASTGO_ADMIN_EMAIL`, a new strong `FASTGO_ADMIN_PASSWORD`, and `FASTGO_WEB_URL` with the final `https://...onrender.com` address. Do not reuse local credentials.
4. Configure a verified SMTP sender and add `FASTGO_SMTP_HOST`, `FASTGO_SMTP_USER`, `FASTGO_SMTP_PASSWORD`, and `FASTGO_SMTP_FROM`. The API can start without SMTP, but signup verification and password-reset emails will fail until it is configured. Keep the generated `FASTGO_JWT_SECRET` private.
5. Deploy and wait for the `/api/health` check to pass. The website and API then use the same public URL.

Set secrets only in the provider's private environment settings, never in Git, chat, or frontend variables. This deployment starts with the MongoDB records already present in Atlas; it does not copy local customer or booking data.
