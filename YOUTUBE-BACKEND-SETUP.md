# Persistent YouTube Live connection

The Vercel app can use a Railway service to keep the Google account authorized
when the game runs in Prism's embedded browser. Google authorization happens
once from desktop Chrome. The refresh token, saved public video ID, and explicit
streaming state are encrypted and stored on Railway. A Railway restart never
connects to YouTube just because a video ID is saved: it waits until live chat
is enabled in the manager and at least one active game session has live voting
enabled.

## 1. Create the Railway service

Deploy this repository as a Railway service and set its start command to:

```text
npm run start:youtube-backend
```

Generate a public HTTPS domain for the service and attach a persistent volume
mounted at `/data`. Configure these Railway variables:

| Variable | Value |
| --- | --- |
| `PUBLIC_BASE_URL` | The Railway service origin, such as `https://your-service.up.railway.app` |
| `ALLOWED_ORIGIN` | The production Vercel app origin, such as `https://your-game.vercel.app` |
| `GOOGLE_CLIENT_ID` | OAuth 2.0 Web application client ID |
| `GOOGLE_CLIENT_SECRET` | OAuth client secret; keep it only in Railway variables |
| `ADMIN_SECRET` | A new random secret with at least 32 characters |
| `TOKEN_ENCRYPTION_KEY` | Base64-encoded random 32-byte key |
| `TOKEN_STORE_PATH` | `/data/youtube-token.enc` |

Generate two random values locally with Node.js; use one for `ADMIN_SECRET` and
the other for `TOKEN_ENCRYPTION_KEY`. Do not commit or share them:

```powershell
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"
```

The Railway domain and volume must be ready before authorizing. The volume is
required so an encrypted refresh token survives service restarts.
Run a single service replica. The OAuth state, active game sessions, live
message cursor, and single shared gRPC worker are process-local; multiple
replicas can each open an upstream stream. The API statistics file is stored
beside the encrypted token file on the same persistent volume.

## 2. Configure Google OAuth

In Google Cloud:

1. Enable **YouTube Data API v3**.
2. Create or use an OAuth client of type **Web application**.
3. Add this exact authorized redirect URI:
   `https://your-service.up.railway.app/oauth/callback`
4. Configure the OAuth consent screen and add your Google account as a test
   user if the app is in Testing.

Use the same client ID and secret in Railway. Do not put the client secret or
refresh token in Vercel or browser storage.

## 3. Authorize the Google account from desktop Chrome

Open `https://your-service.up.railway.app/admin` in desktop Chrome. Enter the
Railway `ADMIN_SECRET` and choose **AUTHORIZE GOOGLE ACCOUNT**. Google redirects
back to Railway, which encrypts and stores the refresh token. The connection
manager also provides the Disconnect action.

## 4. Point Vercel at Railway

Add this Vercel environment variable:

```text
VITE_YOUTUBE_CHAT_BACKEND_URL=https://your-service.up.railway.app
```

Redeploy Vercel. The game registers a unique browser session. The Railway SSE
connection renews the session lease every 15 seconds; sessions expire after 30
seconds without a heartbeat. Closing the last active game session stops the
upstream stream. The admin dashboard does not register as a game session. The
game checks Railway for authorization and new chat messages automatically. In
the game's settings, use **CONNECT GOOGLE** to open
the Railway manager in desktop Chrome. After authorization, the settings show
Google as authorized; use **CHANGE LIVE CHAT** to open the manager and set or
change the live URL there. Enter the `ADMIN_SECRET` in the manager and choose
**START / CHANGE LIVE CHAT**.

Settings show saved Google authorization separately from live-chat status, so a
YouTube API quota error does not mean you need to authorize Google again. The
backend opens at most one `liveChatMessages.streamList` gRPC connection per
single Railway process and receives messages on that stream; it never falls
back to repeatedly calling `liveChatMessages.list`. The initial `videos.list`
lookup costs 1 quota unit, and each stream connection costs 5 units.
Reconnections cost another 5 units each. Browser clients receive messages over
a persistent SSE connection; no polling request is made to YouTube. A gRPC
stream that ends with status `OK` is treated as normal server completion and
resumes from its latest `nextPageToken`, enforcing at least one second between
stream requests without adding delay to the observed 10.5-second streams. It
does not consume the consecutive-failure retry budget. Actual connection
failures retain exponential backoff and bounded retries. Every new
`streamList` call is reserved against the persistent quota budget before it is
opened.

The game's **YouTube API Statistics** panel shows active browser and voting
sessions, workers, gRPC connections, retry timers, requests per minute and by
endpoint, successful and failed requests, estimated daily quota, the last
request and its reason, connection state, and last disconnection reason. Use
**STOP LIVE CHAT** in the Railway manager to stop API activity while preserving
Google authorization and the saved live URL. A stopped stream remains disabled
across Railway restarts until **START / CHANGE LIVE CHAT** is explicitly used.
Diagnostics are separated into current-session, previous-session, daily quota,
and lifetime sections. STOP and DISCONNECT archive and clear the current
session; starting manually begins a clean session. Automatic reconnects remain
in the same session. Session resets never change daily quota protection or
lifetime totals. Message-delivery diagnostics count gRPC responses and items,
missing IDs, duplicates, stale-message filters, replay-buffer evictions,
normal stream completions/resumptions, SSE sends/replays/cursor gaps and
backpressure, browser receipt latency, and game-level vote rejection reasons.
Use these counters to identify the last pipeline stage reached by a message.

Google documents `liveChatMessages.streamList` as costing 5 quota units per
call. Eight 10.5-second streams therefore account for about 40 units, in
addition to the initial `videos.list` lookup. The backend's 8,000-unit daily
safety cap remains authoritative and blocks further requests when reached.
If stream completions continue every 10.5 seconds, immediate resumption would
consume roughly 41,000 units over a full day; the safety cap would stop the
stream after about 4.7 hours of continuous activity. Maintaining
all-day coverage at that completion rate would require more quota or slower
reconnection, which necessarily creates longer message-delivery gaps.
Verify actual project usage in Google Cloud Console's YouTube Data API quota
metrics; backend counters report estimated reservations, not Google's
server-side billed usage.
Inactive broadcast discovery is limited to three attempts; transient stream
retries are bounded. Quota exhaustion blocks retries for the rest of the
Pacific-time quota day. The backend reserves and persists estimated quota
before each YouTube API request and blocks at 8,000 units, leaving a 2,000-unit
buffer below Google's default 10,000-unit daily quota. Quota state is stored as
`/data/youtube-api-stats.json` beside the encrypted token on the Railway
persistent volume. If the quota state cannot be loaded or persisted, requests
fail closed.

No new Railway environment variables are required. The frontend never falls
back to direct browser polling if this Railway URL is missing or unavailable;
configure the URL and redeploy instead.
The YouTube OAuth consent screen must be in production for long-lived refresh
tokens; Google can expire refresh tokens issued while an external app is in
Testing after seven days.
