import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { OAuth2Client } from 'google-auth-library';
import { deleteTokenData, loadTokenData, saveTokenData } from './tokenStore.js';
import { parseVideoId, YouTubeChatService } from './youtubeChatService.js';
import { YouTubeApiStats } from './youtubeApiStats.js';
import { YouTubeSessionManager } from './youtubeSessionManager.js';

const directory = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3000;
const publicBaseUrl = requireUrl(process.env.PUBLIC_BASE_URL, 'PUBLIC_BASE_URL');
const allowedOrigin = requireUrl(process.env.ALLOWED_ORIGIN, 'ALLOWED_ORIGIN');
const clientId = requireEnv('GOOGLE_CLIENT_ID');
const clientSecret = requireEnv('GOOGLE_CLIENT_SECRET');
const adminSecret = requireEnv('ADMIN_SECRET');
const encryptionKey = requireEnv('TOKEN_ENCRYPTION_KEY');
const tokenStorePath = resolve(process.env.TOKEN_STORE_PATH || join(directory, 'data', 'youtube-token.enc'));
const apiStats = new YouTubeApiStats({
  filePath: join(dirname(tokenStorePath), 'youtube-api-stats.json')
});
await apiStats.load();
const oauthRedirectUri = `${publicBaseUrl}/oauth/callback`;
const validOrigins = new Set([allowedOrigin, publicBaseUrl]);
const pendingAuthorizations = new Map();
let streamOperation = Promise.resolve();
let streamAdminGeneration = 0;
const adminPage = await readFile(join(directory, 'admin.html'), 'utf8');
const oauthClient = new OAuth2Client({ clientId, clientSecret, redirectUri: oauthRedirectUri });

if (adminSecret.length < 32) {
  throw new Error('ADMIN_SECRET must contain at least 32 characters.');
}

const chat = new YouTubeChatService({
  stats: apiStats,
  onStatus: (status) => {
    if (!tokenData || !tokenData.videoId) return;
    const requiresManualRestart = status.state === 'error'
      || status.state === 'quota_exceeded'
      || (status.state === 'offline' && /Manual restart|required/i.test(status.message));
    if (!requiresManualRestart) return;
    const generation = streamAdminGeneration;
    const updatedTokenData = {
      refreshToken: tokenData.refreshToken,
      videoId: tokenData.videoId,
      streamingEnabled: false,
      manualRestartRequired: status.state === 'offline' || status.state === 'error'
    };
    void runStreamOperation(async () => {
      if (generation !== streamAdminGeneration || !tokenData?.videoId) return;
      await saveTokenData(tokenStorePath, encryptionKey, updatedTokenData);
      if (generation !== streamAdminGeneration) return;
      tokenData = updatedTokenData;
    }).catch((error) => {
      console.error('Could not persist YouTube stopped state.', error);
    });
  },
  onBroadcastEnded: (videoId) => {
    void runStreamOperation(() => clearActiveVideoId(videoId)).catch((error) => {
      console.error('Could not clear the ended YouTube video from persistent storage.', error);
    });
  },
  accessTokenProvider: async (refreshToken, forceRefresh, signal) => {
    if (signal?.aborted) {
      const error = new Error('YouTube token refresh was cancelled.');
      error.name = 'AbortError';
      throw error;
    }
    if (oauthClient.credentials.refresh_token !== refreshToken) {
      oauthClient.setCredentials({ refresh_token: refreshToken });
    }
    try {
      if (forceRefresh) {
        const { credentials } = await oauthClient.refreshAccessToken();
        if (signal?.aborted) {
          const error = new Error('YouTube token refresh was cancelled.');
          error.name = 'AbortError';
          throw error;
        }
        oauthClient.setCredentials(credentials);
        return {
          token: credentials.access_token,
          expiresAt: credentials.expiry_date
        };
      }
      const { token } = await oauthClient.getAccessToken();
      if (signal?.aborted) {
        const error = new Error('YouTube token refresh was cancelled.');
        error.name = 'AbortError';
        throw error;
      }
      return { token, expiresAt: oauthClient.credentials.expiry_date };
    } catch (error) {
      if (error.response?.data?.error === 'invalid_grant') error.oauthError = 'invalid_grant';
      throw error;
    }
  }
});
let tokenData = await loadTokenData(tokenStorePath, encryptionKey);
if (tokenData) {
  oauthClient.setCredentials({ refresh_token: tokenData.refreshToken });
  chat.setAuthorization(tokenData.refreshToken);
}

const sessions = new YouTubeSessionManager({
  chat,
  getStreamConfiguration: () => tokenData
});

function getStatusSnapshot() {
  const status = chat.statusPayload();
  const sessionSnapshot = sessions.snapshot();
  return {
    ...status,
    ...sessionSnapshot,
    statistics: {
      ...status.statistics,
      activeBrowserSessions: sessionSnapshot.activeBrowserSessions,
      activeVotingSessions: sessionSnapshot.activeVotingSessions,
      activeYouTubeWorkers: status.activeYouTubeWorkers,
      activeGrpcConnections: status.activeGrpcConnections,
      pendingRetryTimers: status.pendingRetryTimers,
      lastDisconnectionReason: status.lastDisconnectionReason,
      lastDisconnection: status.lastDisconnection,
      connectionDurationMs: status.connectionDurationMs,
      retryCount: status.retryCount,
      nextRetryAt: status.nextRetryAt
    }
  };
}

function requireEnv(name) {
  const value = String(process.env[name] || '').trim();
  if (!value) throw new Error(`${name} is required.`);
  return value;
}

function requireUrl(value, name) {
  let url;
  try {
    url = new URL(requireEnv(name));
  } catch {
    throw new Error(`${name} must be a valid HTTPS URL origin.`);
  }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} must be an HTTPS origin without a path.`);
  }
  return url.origin;
}

function setCommonHeaders(response) {
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('cache-control', 'no-store');
}

function setCors(request, response) {
  const origin = request.headers.origin;
  if (!origin) return true;
  if (!validOrigins.has(origin)) return false;
  response.setHeader('access-control-allow-origin', origin);
  response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  response.setHeader('access-control-allow-headers', 'authorization, content-type, last-event-id');
  response.setHeader('vary', 'Origin');
  return true;
}

function sendJson(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(value));
}

function writeServerEvent(response, eventName, data, id) {
  if (response.destroyed || response.writableEnded) {
    return { written: false, backpressured: false };
  }
  const eventId = id ? `id: ${id}\n` : '';
  const backpressured = !response.write(
    `${eventId}event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`
  );
  return { written: true, backpressured };
}

function startEventStream(request, response, url, sessionId) {
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-store, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no'
  });
  response.flushHeaders?.();
  response.write('retry: 3000\n\n');

  let closed = false;
  let replaying = true;
  let heartbeatTimer;
  let lastSequence = 0;
  const pendingMessages = [];
  const requestedCursor = String(
    request.headers['last-event-id'] || url.searchParams.get('cursor') || ''
  );
  const [requestedEpoch, rawSequence] = requestedCursor.split(':');
  const requestedSequence = Number(rawSequence);
  const cursor = !requestedCursor
    ? chat.cursor()
    : requestedEpoch === chat.epoch
      && Number.isSafeInteger(requestedSequence)
      && requestedSequence >= 0
      ? `${requestedEpoch}:${requestedSequence}`
      : `${chat.epoch}:0`;
  lastSequence = Number(cursor.split(':')[1]);

  const sendMessage = (message) => {
    if (message.sequence <= lastSequence) return false;
    const result = writeServerEvent(response, 'message', message, `${chat.epoch}:${message.sequence}`);
    if (!result.written) return false;
    lastSequence = message.sequence;
    apiStats.recordMessageDelivery('sseMessagesSent');
    if (result.backpressured) apiStats.recordMessageDelivery('sseBackpressureEvents');
    const receivedAt = Date.parse(message.receivedAt);
    if (Number.isFinite(receivedAt)) {
      apiStats.recordMessageDeliveryLatency('grpc-to-sse', Math.max(0, Date.now() - receivedAt));
    }
    return true;
  };
  apiStats.recordMessageDelivery('sseConnections');
  const unsubscribeMessages = chat.subscribeMessages((message) => {
    if (replaying) pendingMessages.push(message);
    else sendMessage(message);
  });
  const unsubscribeStatus = chat.subscribeStatus(() => {
    writeServerEvent(response, 'status', getStatusSnapshot());
  });
  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearInterval(heartbeatTimer);
    unsubscribeMessages();
    unsubscribeStatus();
  };
  response.on('close', cleanup);
  request.on('aborted', cleanup);

  writeServerEvent(response, 'ready', { cursor }, cursor);
  const replay = chat.readMessages(cursor);
  if (replay.replayGap) apiStats.recordMessageDelivery('sseCursorGaps');
  for (const message of replay.messages) {
    if (sendMessage(message)) apiStats.recordMessageDelivery('sseMessagesReplayed');
  }
  replaying = false;
  pendingMessages.sort((first, second) => first.sequence - second.sequence);
  for (const message of pendingMessages) sendMessage(message);
  writeServerEvent(response, 'status', getStatusSnapshot());

  heartbeatTimer = setInterval(() => {
    if (response.destroyed || response.writableEnded) {
      cleanup();
      return;
    }
    if (!sessions.touchSession(sessionId)) {
      cleanup();
      response.end();
      return;
    }
    response.write(': heartbeat\n\n');
  }, 15_000);
}

function redirect(response, location) {
  response.writeHead(303, { location });
  response.end();
}

async function readRequestBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 16_384) {
      const error = new Error('Request body is too large.');
      error.status = 400;
      throw error;
    }
  }
  try {
    return JSON.parse(body || '{}');
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.status = 400;
    throw error;
  }
}

function hasAdminAccess(request) {
  const match = /^Bearer (.+)$/i.exec(request.headers.authorization || '');
  if (!match) return false;
  const supplied = Buffer.from(match[1]);
  const expected = Buffer.from(adminSecret);
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

function cleanupPendingAuthorizations() {
  const now = Date.now();
  for (const [state, authorization] of pendingAuthorizations) {
    if (authorization.expiresAt <= now) pendingAuthorizations.delete(state);
  }
}

function runStreamOperation(operation) {
  const result = streamOperation.then(operation);
  streamOperation = result.catch(() => {});
  return result;
}

async function clearActiveVideoId(expectedVideoId) {
  if (!tokenData?.videoId || (expectedVideoId && tokenData.videoId !== expectedVideoId)) return;
  const updatedTokenData = {
    refreshToken: tokenData.refreshToken,
    videoId: tokenData.videoId,
    streamingEnabled: false,
    manualRestartRequired: true
  };
  await saveTokenData(tokenStorePath, encryptionKey, updatedTokenData);
  tokenData = updatedTokenData;
}

function getAuthorizationUrl() {
  cleanupPendingAuthorizations();
  const state = randomBytes(32).toString('base64url');
  pendingAuthorizations.set(state, { expiresAt: Date.now() + 10 * 60_000 });
  return oauthClient.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: ['https://www.googleapis.com/auth/youtube.readonly'],
    state
  });
}

async function handleOAuthCallback(url, response) {
  const state = url.searchParams.get('state') || '';
  const pending = pendingAuthorizations.get(state);
  pendingAuthorizations.delete(state);
  if (!pending || pending.expiresAt <= Date.now()) {
    redirect(response, `${publicBaseUrl}/admin?error=Authorization+expired.+Try+again.`);
    return;
  }
  const providerError = url.searchParams.get('error');
  if (providerError) {
    redirect(response, `${publicBaseUrl}/admin?error=${encodeURIComponent(providerError)}`);
    return;
  }

  try {
    const code = url.searchParams.get('code');
    if (!code) throw new Error('Google did not return an authorization code.');
    const { tokens } = await oauthClient.getToken(code);
    const refreshToken = tokens.refresh_token;
    if (!refreshToken) {
      throw new Error('Google did not issue a refresh token. Revoke the app in your Google account and authorize again.');
    }
    oauthClient.setCredentials(tokens);
    await runStreamOperation(async () => {
      const authorizedData = {
        refreshToken,
        ...(tokenData?.videoId ? { videoId: tokenData.videoId } : {}),
        streamingEnabled: false,
        manualRestartRequired: false
      };
      await saveTokenData(tokenStorePath, encryptionKey, authorizedData);
      tokenData = authorizedData;
      chat.setAuthorization(refreshToken);
    });
    redirect(response, `${publicBaseUrl}/admin?connected=1`);
  } catch (error) {
    redirect(response, `${publicBaseUrl}/admin?error=${encodeURIComponent(error.message)}`);
  }
}

async function handleRequest(request, response) {
  setCommonHeaders(response);
  const url = new URL(request.url, publicBaseUrl);
  if (url.pathname.startsWith('/api/') && !setCors(request, response)) {
    sendJson(response, 403, { error: 'Origin is not allowed.' });
    return;
  }
  if (request.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
    response.writeHead(204);
    response.end();
    return;
  }

  if (request.method === 'GET' && url.pathname === '/healthz') {
    sendJson(response, 200, { ok: true });
    return;
  }
  if (request.method === 'GET' && url.pathname === '/admin') {
    response.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': "default-src 'self'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'"
    });
    response.end(adminPage);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/oauth/callback') {
    await handleOAuthCallback(url, response);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/status') {
    sendJson(response, 200, getStatusSnapshot());
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/events') {
    if (request.headers.origin !== allowedOrigin) {
      sendJson(response, 403, { error: 'Game event streams must come from the configured game origin.' });
      return;
    }
    const sessionId = String(url.searchParams.get('sessionId') || '').trim();
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(sessionId)) {
      sendJson(response, 400, { error: 'A valid game session ID is required.' });
      return;
    }
    try {
      if (!sessions.touchSession(sessionId)) {
        sessions.updateSession(sessionId, { active: true, votingEnabled: false });
      }
    } catch (error) {
      sendJson(response, error.status || 500, {
        error: error.status === 429 ? error.message : 'The game session could not be opened.'
      });
      return;
    }
    startEventStream(request, response, url, sessionId);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/sessions/heartbeat') {
    if (request.headers.origin !== allowedOrigin) {
      sendJson(response, 403, { error: 'Game session heartbeats must come from the configured game origin.' });
      return;
    }
    const body = await readRequestBody(request);
    const sessionId = String(body.sessionId || '').trim();
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(sessionId)) {
      sendJson(response, 400, { error: 'A valid session ID is required.' });
      return;
    }
    const snapshot = sessions.updateSession(sessionId, {
      active: true,
      votingEnabled: body.votingEnabled === true
    });
    sendJson(response, 200, snapshot);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/sessions/unregister') {
    if (request.headers.origin !== allowedOrigin) {
      sendJson(response, 403, { error: 'Game sessions must be unregistered from the configured game origin.' });
      return;
    }
    const body = await readRequestBody(request);
    const sessionId = String(body.sessionId || '').trim();
    if (!/^[A-Za-z0-9._-]{1,128}$/.test(sessionId)) {
      sendJson(response, 400, { error: 'A valid session ID is required.' });
      return;
    }
    const snapshot = sessions.updateSession(sessionId, {
      active: false,
      votingEnabled: false
    });
    sendJson(response, 200, snapshot);
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/messages') {
    const result = chat.readMessages(url.searchParams.get('cursor'));
    sendJson(response, 200, result);
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/admin/auth/start') {
    if (!hasAdminAccess(request)) {
      sendJson(response, 401, { error: 'Invalid connection manager key.' });
      return;
    }
    sendJson(response, 200, { authorizationUrl: getAuthorizationUrl() });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/admin/stream') {
    if (!hasAdminAccess(request)) {
      sendJson(response, 401, { error: 'Invalid connection manager key.' });
      return;
    }
    if (!tokenData) {
      sendJson(response, 409, { error: 'Authorize the Google account from Chrome first.' });
      return;
    }
    const body = await readRequestBody(request);
    const videoId = parseVideoId(body.videoUrl);
    if (!videoId) {
      sendJson(response, 400, { error: 'Enter a valid YouTube Live URL or 11-character video ID.' });
      return;
    }
    const generation = ++streamAdminGeneration;
    await runStreamOperation(async () => {
      if (!tokenData) {
        const error = new Error('Authorize the Google account from Chrome first.');
        error.status = 409;
        throw error;
      }
      const updatedTokenData = {
        refreshToken: tokenData.refreshToken,
        videoId,
        streamingEnabled: true,
        manualRestartRequired: false
      };
      if (generation !== streamAdminGeneration) return;
      await saveTokenData(tokenStorePath, encryptionKey, updatedTokenData);
      if (generation !== streamAdminGeneration) return;
      tokenData = updatedTokenData;
      chat.beginManualSession(videoId);
      await apiStats.flush();
      sessions.reconcile();
    });
    sendJson(response, 200, {
      ok: true,
      streamingEnabled: true,
      waitingForActiveVotingSession: sessions.snapshot().activeVotingSessions === 0
    });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/admin/stream/stop') {
    if (!hasAdminAccess(request)) {
      sendJson(response, 401, { error: 'Invalid connection manager key.' });
      return;
    }
    const generation = ++streamAdminGeneration;
    chat.stopLiveChat('Live chat stopped by administrator. Google authorization and live URL remain saved.');
    await apiStats.flush();
    const updatedTokenData = tokenData
      ? {
        refreshToken: tokenData.refreshToken,
        ...(tokenData.videoId ? { videoId: tokenData.videoId } : {}),
        streamingEnabled: false,
        manualRestartRequired: false
      }
      : null;
    if (updatedTokenData) tokenData = updatedTokenData;
    await runStreamOperation(async () => {
      chat.stopLiveChat('Live chat stopped by administrator. Google authorization and live URL remain saved.');
      if (generation === streamAdminGeneration && updatedTokenData) {
        await saveTokenData(tokenStorePath, encryptionKey, updatedTokenData);
        tokenData = updatedTokenData;
      }
    });
    sendJson(response, 200, { ok: true });
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/admin/disconnect') {
    if (!hasAdminAccess(request)) {
      sendJson(response, 401, { error: 'Invalid connection manager key.' });
      return;
    }
    let refreshToken;
    let revocationFailed = false;
    const generation = ++streamAdminGeneration;
    chat.stop('YouTube authorization revoked and disconnected.');
    await apiStats.flush();
    await runStreamOperation(async () => {
      refreshToken = tokenData?.refreshToken;
      if (generation !== streamAdminGeneration) return;
      chat.stop();
      await deleteTokenData(tokenStorePath);
      tokenData = null;
      oauthClient.setCredentials({});
      if (refreshToken) {
        try {
          await oauthClient.revokeToken(refreshToken);
        } catch {
          revocationFailed = true;
        }
      }
    });
    if (revocationFailed) {
      sendJson(response, 502, {
        error: 'Local connection stopped, but Google token revocation could not be confirmed. Revoke access in your Google Account.'
      });
      return;
    }
    sendJson(response, 200, { ok: true });
    return;
  }
  sendJson(response, 404, { error: 'Not found.' });
}

const server = createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    if (error.status !== 400) console.error('YouTube backend request failed:', error);
    if (!response.headersSent) {
      sendJson(response, error.status || 500, {
        error: error.status === 400 ? error.message : 'The request could not be completed.'
      });
    }
    else response.destroy();
  });
});

server.listen(port, '0.0.0.0', () => {
  console.info(`YouTube backend listening on port ${port}.`);
});
