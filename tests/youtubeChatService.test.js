import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import {
  classifyYouTubeError,
  parseVideoId,
  YouTubeChatService
} from '../server/youtubeChatService.js';
import {
  decryptTokenData,
  encryptTokenData,
  loadTokenData,
  saveTokenData
} from '../server/tokenStore.js';
import { YouTubeApiStats } from '../server/youtubeApiStats.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function makeStats() {
  return {
    blocked: false,
    requests: [],
    reconnections: 0,
    messages: 0,
    retries: 0,
    deliveryCounters: {},
    canRequest() { return !this.blocked; },
    recordRequest(method, units) { this.requests.push({ method, units }); },
    async flush() {},
    recordReconnection() { this.reconnections += 1; },
    recordRetry() { this.retries += 1; },
    recordMessages(count) { this.messages += count; },
    recordMessageDelivery(counter, count = 1) {
      this.deliveryCounters[counter] = (this.deliveryCounters[counter] || 0) + count;
    },
    recordMessageDeliveryLatency() {},
    markQuotaExceeded() { this.blocked = true; },
    isQuotaBlocked() { return this.blocked; },
    snapshot() {
      return {
        connectionMethod: 'gRPC Streaming',
        totalRequests: this.requests.length,
        dailyRequests: this.requests.length,
        estimatedDailyQuotaUsage: this.requests.reduce((sum, item) => sum + item.units, 0),
        dailyQuotaLimit: 10_000,
        remainingEstimatedQuota: 10_000,
        reconnections: this.reconnections,
        messagesReceived: this.messages,
        connectionUptimeSeconds: 0,
        quotaBlocked: this.blocked
      };
    }
  };
}

function makeStreamClient() {
  const calls = [];
  return {
    calls,
    streamList(request, metadata) {
      const call = new EventEmitter();
      call.cancelled = false;
      call.cancel = () => { call.cancelled = true; };
      calls.push({ request, metadata, call });
      return call;
    }
  };
}

function makeChat({
  stats = makeStats(),
  fetcher,
  streamClient = makeStreamClient(),
  random = Math.random,
  now = Date.now,
  retryResetAfterStableMs = 60_000
} = {}) {
  const requests = [];
  const chat = new YouTubeChatService({
    accessTokenProvider: async () => ({ token: 'short-lived-token', expiresAt: Date.now() + 60_000 }),
    fetcher: fetcher || (async (url) => {
      requests.push(String(url));
      return new Response(JSON.stringify({
        items: [{
          snippet: { liveBroadcastContent: 'live', liveChatId: 'active-chat' },
          liveStreamingDetails: { activeLiveChatId: 'active-chat' }
        }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
    streamClient,
    stats,
    random,
    now,
    retryResetAfterStableMs
  });
  return { chat, requests, stats, streamClient };
}

test('parses YouTube video IDs from supported URL formats', () => {
  assert.equal(parseVideoId('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('https://youtube.com/live/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('https://youtu.be/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('https://example.com/watch?v=abcdefghijk'), null);
});

test('encrypts OAuth data, saved URLs, and the explicit stopped state', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const data = {
    refreshToken: 'refresh-token',
    videoId: 'abcdefghijk',
    streamingEnabled: false,
    manualRestartRequired: true
  };
  const encrypted = encryptTokenData(data, key);

  assert.deepEqual(decryptTokenData(encrypted, key), data);
  assert.deepEqual(
    decryptTokenData(encryptTokenData({ refreshToken: data.refreshToken }, key), key),
    { refreshToken: data.refreshToken }
  );
  assert.deepEqual(
    decryptTokenData(encryptTokenData({
      refreshToken: data.refreshToken,
      videoId: data.videoId,
      streamingEnabled: false,
      manualRestartRequired: false
    }, key), key),
    {
      refreshToken: data.refreshToken,
      videoId: data.videoId,
      streamingEnabled: false,
      manualRestartRequired: false
    }
  );
  assert.throws(() => decryptTokenData(encrypted, Buffer.alloc(32, 8).toString('base64')));
  assert.throws(() => decryptTokenData(`${encrypted.slice(0, -2)}aa`, key));
});

test('persists encrypted OAuth data to a configured token file', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-token-store-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'tokens.enc');
  const key = Buffer.alloc(32, 9).toString('base64');
  const data = { refreshToken: 'long-lived-refresh-token', videoId: 'abcdefghijk' };

  await saveTokenData(path, key, data);
  assert.deepEqual(await loadTokenData(path, key), data);
});

test('opens one gRPC stream and delivers each live chat message once', async (t) => {
  const { chat, requests, stats, streamClient } = makeChat();
  const pushedMessages = [];
  const pushedStatuses = [];
  const unsubscribeMessages = chat.subscribeMessages((message) => pushedMessages.push(message));
  const unsubscribeStatuses = chat.subscribeStatus((status) => pushedStatuses.push(status));
  t.after(() => chat.stop());
  t.after(unsubscribeMessages);
  t.after(unsubscribeStatuses);

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });

  assert.equal(streamClient.calls.length, 1);
  assert.equal(streamClient.calls[0].request.liveChatId, 'active-chat');
  assert.equal(streamClient.calls[0].request.pageToken, undefined);
  assert.deepEqual(streamClient.calls[0].request.part, ['id', 'snippet', 'authorDetails']);
  assert.equal(streamClient.calls[0].metadata.get('authorization')[0], 'Bearer short-lived-token');
  assert.match(requests[0], /\/videos\?/);
  assert.match(requests[0], /part=snippet%2CliveStreamingDetails/);
  assert.deepEqual(stats.requests, [
    { method: 'youtube.videos.list', units: 1 },
    { method: 'liveChatMessages.streamList', units: 5 }
  ]);
  assert.equal(requests.filter((url) => url.includes('liveChatMessages')).length, 0);

  const { call } = streamClient.calls[0];
  call.emit('data', {
    nextPageToken: 'page-1',
    items: [{
      id: 'message-1',
      snippet: { displayMessage: 'Morocco' },
      authorDetails: { channelId: 'viewer-1', displayName: 'Viewer' }
    }]
  });

  call.emit('data', {
    nextPageToken: 'page-2',
    items: [{
      id: 'message-1',
      snippet: { displayMessage: 'Morocco' },
      authorDetails: { channelId: 'viewer-1', displayName: 'Viewer' }
    }]
  });

  assert.equal(chat.status.state, 'connected');
  assert.equal(chat.readMessages(`${chat.epoch}:0`).messages.length, 1);
  assert.equal(pushedMessages.length, 1);
  assert.equal(pushedMessages[0].id, 'message-1');
  assert.ok(pushedStatuses.some(({ state }) => state === 'connected'));
  assert.equal(stats.messages, 1);
});

test('does not send YouTube API requests if quota reservation cannot be persisted', async (t) => {
  const { chat, requests } = makeChat();
  t.after(() => chat.stop());
  chat.stats.flush = async () => {
    throw new Error('quota file unavailable');
  };

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });

  assert.deepEqual(requests, []);
  assert.equal(chat.call, null);
  assert.equal(chat.running, false);
  assert.equal(chat.status.state, 'error');
});

test('stops without retrying permanent REST errors', async (t) => {
  const fetcher = async () => new Response(JSON.stringify({
    error: { message: 'The caller does not have permission', errors: [{ reason: 'forbidden' }] }
  }), { status: 403, headers: { 'content-type': 'application/json' } });
  const { chat } = makeChat({ fetcher });
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });

  assert.equal(chat.status.state, 'error');
  assert.equal(chat.running, false);
  assert.equal(chat.retryTimer, null);
});

test('stops without reconnecting after permanent gRPC permission errors', async (t) => {
  const { chat, streamClient } = makeChat();
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('error', Object.assign(
    new Error('You do not have permission to access this live chat.'),
    { code: 7 }
  ));

  assert.equal(chat.running, false);
  assert.equal(chat.retryTimer, null);
  assert.equal(chat.status.state, 'error');
  assert.match(chat.lastDisconnectionReason, /fatal/);
});

test('cancels a pending video lookup when STOP LIVE CHAT is pressed', async (t) => {
  let requestSignal;
  const fetcher = (_url, { signal }) => new Promise((_resolve, reject) => {
    requestSignal = signal;
    signal.addEventListener('abort', () => {
      reject(Object.assign(new Error('Request aborted.'), { name: 'AbortError' }));
    }, { once: true });
  });
  const { chat, streamClient } = makeChat({ fetcher });
  t.after(() => chat.stop());

  const starting = chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  await new Promise((resolve) => setImmediate(resolve));
  chat.stopLiveChat();
  await starting;

  assert.equal(requestSignal.aborted, true);
  assert.equal(chat.running, false);
  assert.equal(chat.retryTimer, null);
  assert.equal(streamClient.calls.length, 0);
});

test('stops after the configured number of consecutive transient gRPC retries', async (t) => {
  const { chat } = makeChat();
  t.after(() => chat.stop());
  chat.running = true;
  chat.retryAttempt = 8;

  chat.scheduleRetry(chat.attempt, new Error('Temporary outage.'), false);

  assert.equal(chat.running, false);
  assert.equal(chat.retryTimer, null);
  assert.match(chat.status.message, /bounded temporary retries/);
});

test('resets the bounded retry counter after a stable gRPC connection', async (t) => {
  const { chat, streamClient } = makeChat({ retryResetAfterStableMs: 1 });
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  chat.retryAttempt = 5;
  streamClient.calls[0].call.emit('metadata');
  await new Promise((resolve) => setTimeout(resolve, 10));

  assert.equal(chat.retryAttempt, 0);
});

test('exposes sanitized gRPC error details and retry/quota diagnostics', async (t) => {
  const { chat, streamClient } = makeChat({ random: () => 0.5 });
  const originalError = console.error;
  console.error = () => {};
  t.after(() => {
    console.error = originalError;
    chat.stop();
  });

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('error', Object.assign(
    new Error('Socket closed: Bearer sensitive-access-token'),
    { code: 14, details: 'RST_STREAM: Bearer sensitive-access-token' }
  ));

  const { lastDisconnection } = chat.statusPayload();
  assert.equal(lastDisconnection.grpcErrorCode, 14);
  assert.match(lastDisconnection.errorMessage, /Bearer \[redacted\]/);
  assert.match(lastDisconnection.errorDetails, /RST_STREAM/);
  assert.equal(lastDisconnection.retryCount, 1);
  assert.ok(lastDisconnection.nextRetryAt);
  assert.equal(lastDisconnection.estimatedQuotaConsumption, 6);
  assert.equal(JSON.stringify(lastDisconnection).includes('sensitive-access-token'), false);
});

test('STOP LIVE CHAT clears a scheduled reconnect before it can open another stream', async (t) => {
  const { chat, streamClient } = makeChat();
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('error', new Error('Temporary stream interruption.'));
  assert.ok(chat.retryTimer);

  chat.stopLiveChat();

  assert.equal(chat.retryTimer, null);
  assert.equal(chat.running, false);
  assert.equal(streamClient.calls.length, 1);
});

test('caps inactive broadcast discovery at three API calls', async (t) => {
  let requests = 0;
  const fetcher = async () => {
    requests += 1;
    return new Response(JSON.stringify({
      items: [{ snippet: { liveBroadcastContent: 'none' } }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const { chat } = makeChat({ fetcher });
  t.after(() => chat.stop());
  const scheduleRetry = chat.scheduleRetry.bind(chat);
  let scheduledDiscoveries = 0;
  chat.scheduleRetry = (...args) => {
    scheduledDiscoveries += 1;
    if (scheduledDiscoveries === 3) scheduleRetry(...args);
  };

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  await chat.openStream(chat.attempt, false);
  await chat.openStream(chat.attempt, false);

  assert.equal(requests, 3);
  assert.equal(chat.running, false);
  assert.equal(chat.status.state, 'offline');
  assert.match(chat.lastDisconnectionReason, /three attempts/);
});

test('discards a token refresh result that finishes after STOP LIVE CHAT', async (t) => {
  let resolveToken;
  const streamClient = makeStreamClient();
  const chat = new YouTubeChatService({
    accessTokenProvider: () => new Promise((resolve) => { resolveToken = resolve; }),
    fetcher: async () => new Response(JSON.stringify({ items: [] }), { status: 200 }),
    streamClient,
    stats: makeStats()
  });
  t.after(() => chat.stop());

  const starting = chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  chat.stopLiveChat();
  resolveToken({ token: 'stale-token', expiresAt: Date.now() + 60_000 });
  await starting;

  assert.equal(chat.accessToken, null);
  assert.equal(chat.running, false);
  assert.equal(streamClient.calls.length, 0);
});

test('classifies invalid credentials, disabled chat, and inactive live streaming as non-retryable states', () => {
  assert.equal(classifyYouTubeError(Object.assign(new Error('invalid credentials'), { code: 16 })), 'authorization-expired');
  assert.equal(classifyYouTubeError(new Error('liveChatDisabled')), 'broadcast-ended');
  assert.equal(classifyYouTubeError(new Error('liveStreamingNotEnabled')), 'inactive-broadcast');
  assert.equal(classifyYouTubeError(Object.assign(new Error('permission denied'), { code: 7 })), 'fatal');
});

test('refreshes an expired gRPC access token and automatically reopens the stream', async (t) => {
  const streamClient = makeStreamClient();
  let tokenNumber = 0;
  const refreshRequests = [];
  const chat = new YouTubeChatService({
    accessTokenProvider: async (_refreshToken, forceRefresh) => {
      refreshRequests.push(forceRefresh);
      return {
      token: `short-lived-token-${++tokenNumber}`,
      expiresAt: Date.now() + 60_000
      };
    },
    fetcher: async () => new Response(JSON.stringify({
      items: [{
        snippet: { liveBroadcastContent: 'live', liveChatId: 'active-chat' },
        liveStreamingDetails: { activeLiveChatId: 'active-chat' }
      }]
    }), { status: 200 }),
    streamClient,
    stats: makeStats()
  });
  t.after(() => chat.stop());
  chat.scheduleRetry = () => {};

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('error', Object.assign(
    new Error('Access token expired.'),
    { code: 16 }
  ));

  assert.equal(chat.running, true);
  assert.equal(chat.accessToken, null);
  await chat.openStream(chat.attempt, true);

  assert.equal(streamClient.calls.length, 2);
  assert.equal(tokenNumber, 2);
  assert.deepEqual(refreshRequests, [false, true]);
  assert.equal(streamClient.calls[1].metadata.get('authorization')[0], 'Bearer short-lived-token-2');
});

test('stops when Google rejects the refresh token as invalid_grant', async (t) => {
  const { chat, streamClient } = makeChat();
  t.after(() => chat.stop());
  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });

  streamClient.calls[0].call.emit('error', Object.assign(
    new Error('Refresh authorization was revoked.'),
    { code: 16, oauthError: 'invalid_grant' }
  ));

  assert.equal(chat.running, false);
  assert.equal(chat.retryTimer, null);
  assert.equal(chat.status.state, 'error');
  assert.equal(chat.authorizationState, 'expired');
});

test('does not open a duplicate upstream stream for the active video', async (t) => {
  const { chat, streamClient } = makeChat();
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });

  assert.equal(streamClient.calls.length, 1);
});

test('resumes gRPC streaming from the last page token without replaying duplicate messages', async (t) => {
  const { chat, stats, streamClient } = makeChat();
  t.after(() => chat.stop());
  chat.scheduleRetry = (...args) => { chat.retryArgs = args; };

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  const firstCall = streamClient.calls[0].call;
  firstCall.emit('data', {
    nextPageToken: 'resume-token',
    items: [{ id: 'message-1', snippet: { displayMessage: 'Morocco' } }]
  });
  firstCall.emit('error', new Error('Temporary connection interruption.'));

  assert.equal(chat.retryArgs[3], false);
  await chat.openStream(chat.attempt, true);

  assert.equal(streamClient.calls.length, 2);
  assert.equal(streamClient.calls[1].request.pageToken, 'resume-token');
  assert.equal(stats.reconnections, 1);
  streamClient.calls[1].call.emit('data', {
    nextPageToken: 'resume-token-2',
    items: [
      { id: 'message-1', snippet: { displayMessage: 'Morocco' } },
      { id: 'message-2', snippet: { displayMessage: 'Canada' } }
    ]
  });

  assert.deepEqual(
    chat.readMessages(`${chat.epoch}:0`).messages.map(({ id }) => id),
    ['message-1', 'message-2']
  );
  assert.equal(stats.messages, 2);
});

test('resumes normal gRPC completions promptly without consuming failure retries', async (t) => {
  const { chat, stats, streamClient } = makeChat({ random: () => 0.5 });
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  const firstCall = streamClient.calls[0].call;
  firstCall.emit('data', { nextPageToken: 'resume-token', items: [] });
  firstCall.emit('status', { code: 0, details: '' });
  firstCall.emit('end');

  assert.equal(chat.lastDisconnection.reason, 'normal-completion');
  assert.equal(chat.lastDisconnection.grpcErrorCode, 0);
  assert.match(chat.lastDisconnectionReason, /normal-completion/);
  assert.equal(chat.status.state, 'reconnecting');
  assert.equal(chat.retryAttempt, 0);
  assert.equal(stats.retries, 0);
  assert.ok(chat.retryTimer);
  assert.ok(chat.retryTimer._idleTimeout > 0);
  assert.ok(chat.retryTimer._idleTimeout <= 1_000);

  clearTimeout(chat.retryTimer);
  chat.retryTimer = null;
  await chat.openStream(chat.attempt, true, true);
  assert.equal(streamClient.calls.length, 2);
  assert.equal(streamClient.calls[1].request.pageToken, 'resume-token');
  assert.equal(stats.deliveryCounters.normalStreamCompletions, 1);
  assert.equal(stats.deliveryCounters.normalStreamResumptions, 1);
  assert.equal(stats.deliveryCounters.resumptionsWithPageToken, 1);

  chat.retryAttempt = 8;
  streamClient.calls[1].call.emit('status', { code: 0, details: '' });
  streamClient.calls[1].call.emit('end');
  assert.equal(chat.running, true);
  assert.equal(chat.retryAttempt, 0);
  assert.equal(chat.status.state, 'reconnecting');
  assert.ok(chat.retryTimer);
  assert.equal(stats.retries, 0);
});

test('normal stream resumption remains blocked by the persistent quota guard', async (t) => {
  const { chat, stats, streamClient } = makeChat();
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  const call = streamClient.calls[0].call;
  call.emit('status', { code: 0, details: '' });
  call.emit('end');
  assert.ok(chat.retryTimer);

  clearTimeout(chat.retryTimer);
  chat.retryTimer = null;
  stats.blocked = true;
  await chat.openStream(chat.attempt, true, true);

  assert.equal(streamClient.calls.length, 1);
  assert.equal(chat.running, false);
  assert.equal(chat.status.state, 'quota_exceeded');
});

test('does not add a resume delay after a normally completed long-lived stream', async (t) => {
  let timestamp = Date.now();
  const { chat, streamClient } = makeChat({ now: () => timestamp });
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  timestamp += 10_500;
  const call = streamClient.calls[0].call;
  call.emit('status', { code: 0, details: '' });
  call.emit('end');

  assert.ok(chat.retryTimer);
  assert.ok(chat.retryTimer._idleTimeout <= 1);
  assert.match(chat.status.message, /resuming immediately/);
});

test('counts gRPC deliveries, duplicates, stale messages, and replay-buffer loss', async (t) => {
  const { chat, stats, streamClient } = makeChat();
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  const call = streamClient.calls[0].call;
  call.emit('data', {
    items: [
      { id: 'unique', snippet: { displayMessage: 'Morocco' } },
      { id: 'unique', snippet: { displayMessage: 'Morocco' } },
      {
        id: 'stale',
        snippet: {
          displayMessage: 'Morocco',
          publishedAt: new Date(Date.now() - 10_000).toISOString()
        }
      },
      {}
    ]
  });
  call.emit('data', {
    items: Array.from({ length: 1_001 }, (_, index) => ({
      id: `backlog-${index}`,
      snippet: { displayMessage: 'Canada' }
    }))
  });

  const replay = chat.readMessages(`${chat.epoch}:0`);
  assert.equal(replay.replayGap, true);
  assert.equal(replay.oldestAvailableSequence, 3);
  assert.equal(stats.deliveryCounters.grpcResponses, 2);
  assert.equal(stats.deliveryCounters.grpcItemsReceived, 1_005);
  assert.equal(stats.deliveryCounters.grpcItemsWithoutId, 1);
  assert.equal(stats.deliveryCounters.grpcDuplicatesFiltered, 1);
  assert.equal(stats.deliveryCounters.grpcMessagesFilteredAsStale, 1);
  assert.equal(stats.deliveryCounters.grpcMessagesQueued, 1_002);
  assert.equal(stats.deliveryCounters.messageBufferEvictions, 2);
});

test('stops and blocks retries when YouTube reports daily quota exhaustion', async (t) => {
  const { chat, stats, streamClient } = makeChat();
  t.after(() => chat.stop());
  const retryCalls = [];
  chat.scheduleRetry = (...args) => retryCalls.push(args);

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('error', new Error('quotaExceeded: daily quota exhausted'));

  assert.equal(chat.status.state, 'quota_exceeded');
  assert.equal(chat.running, false);
  assert.equal(stats.isQuotaBlocked(), true);
  assert.equal(retryCalls.length, 0);
  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  assert.equal(streamClient.calls.length, 1);
});

test('treats temporary rate limits separately from quota exhaustion', async (t) => {
  const { chat, streamClient } = makeChat({ random: () => 0.5 });
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('data', { items: [] });
  streamClient.calls[0].call.emit('error', Object.assign(
    new Error('temporary rate limit'),
    { code: 8 }
  ));

  assert.equal(chat.retryTimer._idleTimeout, 30_000);
  assert.equal(chat.running, true);
  assert.equal(chat.status.state, 'reconnecting');
});

test('stops all stream activity when YouTube signals the broadcast ended', async (t) => {
  const { chat, streamClient } = makeChat();
  t.after(() => chat.stop());
  const retryCalls = [];
  chat.scheduleRetry = (...args) => retryCalls.push(args);

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  streamClient.calls[0].call.emit('data', { offlineAt: '2025-01-01T00:00:00Z', items: [] });

  assert.equal(chat.status.state, 'offline');
  assert.equal(chat.running, false);
  assert.equal(chat.videoId, null);
  assert.equal(retryCalls.length, 0);
});

test('stopping live chat preserves Google authorization and cancels its stream', async (t) => {
  const { chat, streamClient } = makeChat();
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  const call = streamClient.calls[0].call;
  chat.stopLiveChat();

  assert.equal(call.cancelled, true);
  assert.equal(chat.running, false);
  assert.equal(chat.authorizationState, 'authorized');
  assert.equal(chat.status.state, 'authorized');
});

test('manual stop archives diagnostics and a new manual session starts clean without resetting quota', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-youtube-manual-session-'));
  const stats = new YouTubeApiStats({ filePath: join(directory, 'stats.json') });
  const originalError = console.error;
  console.error = () => {};
  const { chat, streamClient } = makeChat({ stats });
  t.after(async () => {
    chat.stop();
    console.error = originalError;
    await stats.flush();
    await rm(directory, { recursive: true, force: true });
  });

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  const sessionId = stats.snapshot().currentSessionDiagnostics.id;
  streamClient.calls[0].call.emit('data', {
    items: [{ id: 'session-message', snippet: { displayMessage: 'hello' } }]
  });
  streamClient.calls[0].call.emit('error', new Error('Temporary stream interruption.'));

  clearTimeout(chat.retryTimer);
  chat.retryTimer = null;
  chat.nextRetryAt = null;
  await chat.openStream(chat.attempt, true);
  assert.equal(stats.snapshot().currentSessionDiagnostics.id, sessionId);
  assert.equal(stats.snapshot().currentSessionDiagnostics.retryCount, 1);
  streamClient.calls[1].call.emit('error', new Error('Another temporary interruption.'));
  assert.equal(stats.snapshot().currentSessionDiagnostics.id, sessionId);
  assert.equal(stats.snapshot().currentSessionDiagnostics.retryCount, 2);
  assert.equal(stats.snapshot().currentSessionDiagnostics.reconnections, 1);

  const quotaBeforeStop = stats.snapshot().estimatedDailyQuotaUsage;
  const lifetimeBeforeStop = stats.snapshot().lifetimeStatistics;
  chat.stopLiveChat('Manual stop');

  const stopped = chat.statusPayload();
  assert.equal(stopped.lastDisconnectionReason, null);
  assert.equal(stopped.lastDisconnection, null);
  assert.equal(stopped.retryCount, 0);
  assert.equal(stopped.statistics.currentSessionDiagnostics, null);
  assert.equal(stopped.statistics.previousSessionDiagnostics.endReason, 'Manual stop');
  assert.equal(stopped.statistics.previousSessionDiagnostics.retryCount, 2);
  assert.equal(stopped.statistics.previousSessionDiagnostics.messagesReceived, 1);

  chat.beginManualSession('second-video');
  const restarted = chat.statusPayload();
  assert.equal(restarted.statistics.currentSessionDiagnostics.totalRequests, 0);
  assert.equal(restarted.statistics.currentSessionDiagnostics.messagesReceived, 0);
  assert.equal(restarted.statistics.currentSessionDiagnostics.retryCount, 0);
  assert.equal(restarted.statistics.currentSessionDiagnostics.lastDisconnectionReason, null);
  assert.equal(restarted.statistics.previousSessionDiagnostics.endReason, 'Manual stop');
  assert.equal(restarted.statistics.estimatedDailyQuotaUsage, quotaBeforeStop);
  assert.deepEqual(restarted.statistics.lifetimeStatistics, lifetimeBeforeStop);
});
