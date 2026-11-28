# Persistent YouTube Live connection

The Vercel app can use a Railway service to keep the Google account authorized
when the game runs in Prism's embedded browser. Google authorization happens
once from desktop Chrome. The refresh token and active public video ID are
encrypted and stored on Railway so the stream can resume after a service
restart. The video ID is cleared when you stop chat or the broadcast ends.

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
Run a single service replica because the OAuth state and live message cursor are
held in the running process. The API statistics file is stored beside the
encrypted token file on the same persistent volume.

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

Redeploy Vercel. The game then checks Railway for authorization and new chat
messages automatically. In the game's settings, use **CONNECT GOOGLE** to open
the Railway manager in desktop Chrome. After authorization, the settings show
Google as authorized; use **CHANGE LIVE CHAT** to open the manager and set or
change the live URL there. Enter the `ADMIN_SECRET` in the manager and choose
**START / CHANGE LIVE CHAT**.

Settings show saved Google authorization separately from live-chat status, so a
YouTube API quota error does not mean you need to authorize Google again. The
backend opens one `liveChatMessages.streamList` gRPC connection and receives
messages on that stream; it does not repeatedly call `liveChatMessages.list`.
The initial `liveBroadcasts.list` lookup costs 1 quota unit, and each stream
connection costs 5 units. Reconnections cost another 5 units each. Browser
clients check Railway for messages every two seconds; those checks do not call
the YouTube API.

The game's **YouTube API Statistics** panel shows the connection state, request
count, estimated daily quota use and remaining quota, reconnect count, messages,
and uptime. Use **STOP LIVE CHAT** in the Railway manager to stop API activity
without disconnecting Google authorization. Quota exhaustion blocks automatic
retries for the rest of the Pacific-time quota day.

No new Railway environment variables are required. The production frontend
does not fall back to direct browser polling if this Railway URL is missing or
unavailable; configure the URL and redeploy instead. Direct browser OAuth is
available only in development builds.
The YouTube OAuth consent screen must be in production for long-lived refresh
tokens; Google can expire refresh tokens issued while an external app is in
Testing after seven days.
