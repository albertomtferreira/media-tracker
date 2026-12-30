# ReelCircle — Private Movie & Series Tracker

A responsive web app / PWA for tracking movies and TV series with your inner circle of friends and family.

## Features
- **TMDB Discovery & Search:** Instant search across movies and TV shows, Trending/Popular browsing with genre & year filters, cast, trailers, and region-configurable **"Where to Watch"** streaming badges (defaults to UK / `GB`).
- **Deep TV & Movie Tracking:** Six statuses (`Want to Watch`, `Watching`, `Caught Up`, `Watched`, `On Hold`, `Dropped`), episode-by-episode checklists, bulk *"Mark Season Watched"*, and automatic status transitions (excluding Season 0 Specials and unaired episodes).
- **Personal Logging:** 1–10 (0.5-step) ratings, editable watch dates, circle-visible short reviews, and strictly owner-isolated **Private Notes**.
- **Home Dashboard:** *Up Next* queue with one-click episode check-off, *Continue Watching*, and live *Circle Activity*.
- **Private Circle & Shared Watchlists:** Server-enforced invite-only circle with admin invite links (`/join/<code>`), friend ratings/reviews on every title page, and collaborative shared watchlists with an optional *"Also mark watched for list members"* prompt.
- **Notifications & Web Push:** In-app Notification Center (header bell dropdown + `/notifications` inbox), multi-device PWA Push Notifications (VAPID), per-category alert toggles, per-title Mute button, **"My Streaming Services"** picker & highlights, real-time circle alerts, and a daily 08:00 UK Cloud Scheduler job for new episodes, premieres, streaming drops, and 30-day alert pruning.
- **Cinema Theme & PWA:** Dark cinema-inspired theme with a light mode toggle and mobile-ready bottom navigation.

## Local Development
1. Install dependencies:
   ```bash
   bun install
   ```
2. Create `.env.local` (never commit secrets) with your TMDB Read Access Token:
   ```bash
   TMDB_API_READ_ACCESS_TOKEN=your_tmdb_v4_read_access_token
   ```
3. Run locally:
   ```bash
   bun run dev
   ```
4. Validate Firestore security rules:
   ```bash
   bun run lint:rules
   ```

## Production Stack
- **Frontend & API:** Next.js (TypeScript) running on Google Cloud Run (`europe-west2`)
- **Auth & Database:** Firebase Auth (Google Sign-In) & Cloud Firestore Enterprise (`media-tracker-db`) with least-privilege security rules in `firestore.rules`
- **Secrets & Scheduling:** `TMDB_API_READ_ACCESS_TOKEN`, `VAPID_PRIVATE_KEY`, and `CRON_SHARED_SECRET` stored in Google Cloud Secret Manager; daily `0 8 * * *` (`Europe/London`) Cloud Scheduler job targeting `/api/cron/check-releases`