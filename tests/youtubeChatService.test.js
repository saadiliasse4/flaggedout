import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { parseVideoId, YouTubeChatService } from '../server/youtubeChatService.js';
import {
  decryptTokenData,
  encryptTokenData,
  loadTokenData,
  saveTokenData
} from '../server/tokenStore.js';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function makeStats() {
  return {
    blocked: false,
    requests: [],
    reconnections: 0,
    messages: 0,
    canRequest() { return !this.blocked; },
    recordRequest(method, units) { this.requests.push({ method, units }); },
    recordReconnection() { this.reconnections += 1; },
    recordMessages(count) { this.messages += count; },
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
  random = Math.random
} = {}) {
  const requests = [];
  const chat = new YouTubeChatService({
    accessTokenProvider: async () => ({ token: 'short-lived-token', expiresAt: Date.now() + 60_000 }),
    fetcher: fetcher || (async (url) => {
      requests.push(String(url));
      return new Response(JSON.stringify({
        items: [{ snippet: { liveChatId: 'active-chat' } }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }),
    streamClient,
    stats,
    random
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

test('encrypts OAuth data and an optional active video ID, rejecting tampering or the wrong key', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const data = { refreshToken: 'refresh-token', videoId: 'abcdefghijk' };
  const encrypted = encryptTokenData(data, key);

  assert.deepEqual(decryptTokenData(encrypted, key), data);
  assert.deepEqual(
    decryptTokenData(encryptTokenData({ refreshToken: data.refreshToken }, key), key),
    { refreshToken: data.refreshToken }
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
  t.after(() => chat.stop());

  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });

  assert.equal(streamClient.calls.length, 1);
  assert.equal(streamClient.calls[0].request.liveChatId, 'active-chat');
  assert.equal(streamClient.calls[0].request.pageToken, undefined);
  assert.deepEqual(streamClient.calls[0].request.part, ['id', 'snippet', 'authorDetails']);
  assert.equal(streamClient.calls[0].metadata.get('authorization')[0], 'Bearer short-lived-token');
  assert.deepEqual(stats.requests, [
    { method: 'liveBroadcasts.list', units: 1 },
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
  assert.equal(stats.messages, 1);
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
