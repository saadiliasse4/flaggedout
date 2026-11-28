import assert from 'node:assert/strict';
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

test('parses YouTube video IDs from supported URL formats', () => {
  assert.equal(parseVideoId('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('https://youtube.com/live/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('https://youtu.be/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('abcdefghijk'), 'abcdefghijk');
  assert.equal(parseVideoId('https://example.com/watch?v=abcdefghijk'), null);
});

test('encrypts saved OAuth data and rejects tampering or the wrong key', () => {
  const key = Buffer.alloc(32, 7).toString('base64');
  const data = { refreshToken: 'refresh-token', videoId: 'abcdefghijk' };
  const encrypted = encryptTokenData(data, key);

  assert.deepEqual(decryptTokenData(encrypted, key), { refreshToken: data.refreshToken });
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
  assert.deepEqual(await loadTokenData(path, key), { refreshToken: data.refreshToken });
});

test('refreshes OAuth access tokens and queues only new live chat messages', async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  let tokenRefreshCount = 0;
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    if (String(url).includes('liveBroadcasts')) {
      return new Response(JSON.stringify({
        items: [{ snippet: { liveChatId: 'active-chat' } }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      nextPageToken: 'next-page',
      pollingIntervalMillis: 5000,
      items: [{
        id: 'chat-message-1',
        snippet: { displayMessage: 'Morocco', publishedAt: new Date(Date.now() + 1000).toISOString() },
        authorDetails: { channelId: 'viewer-1', displayName: 'Viewer' }
      }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const statuses = [];
  const chat = new YouTubeChatService({
    accessTokenProvider: async () => {
      tokenRefreshCount += 1;
      return 'short-lived-token';
    },
    onStatus: (status) => statuses.push(status)
  });
  chat.schedulePoll = () => {};
  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  await chat.poll();

  assert.equal(chat.status.state, 'connected');
  assert.equal(statuses.at(-1).state, 'connected');
  const result = chat.readMessages(`${chat.epoch}:0`);
  assert.equal(result.messages.length, 1);
  assert.equal(result.messages[0].text, 'Morocco');
  assert.equal(result.messages[0].voterId, 'viewer-1');
  assert.equal(tokenRefreshCount, 1);
  assert.equal(requests.length, 2);
  chat.stop();
});

test('refreshes an expired access token when YouTube rejects the cached token', async () => {
  const refreshRequests = [];
  let broadcastRequests = 0;
  const fetcher = async (url) => {
    if (String(url).includes('liveBroadcasts')) {
      broadcastRequests += 1;
      if (broadcastRequests === 1) {
        return new Response(JSON.stringify({ error: { message: 'Expired token.' } }), {
          status: 401,
          headers: { 'content-type': 'application/json' }
        });
      }
      return new Response(JSON.stringify({
        items: [{ snippet: { liveChatId: 'active-chat' } }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({
      pollingIntervalMillis: 5000,
      items: []
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const chat = new YouTubeChatService({
    accessTokenProvider: async (_refreshToken, forceRefresh) => {
      refreshRequests.push(forceRefresh);
      return `token-${refreshRequests.length}`;
    },
    fetcher
  });
  chat.schedulePoll = () => {};
  await chat.start({ refreshToken: 'refresh-token', videoId: 'abcdefghijk' });
  await chat.poll();

  assert.deepEqual(refreshRequests, [false, true]);
  assert.equal(chat.status.state, 'connected');
  chat.stop();
});

test('restores account authorization without persisting or starting a live URL', () => {
  const chat = new YouTubeChatService({ accessTokenProvider: async () => 'token' });

  chat.setAuthorization('saved-refresh-token');

  assert.equal(chat.status.state, 'authorized');
  assert.equal(chat.authorizationState, 'authorized');
  assert.equal(chat.videoId, null);
  assert.equal(chat.refreshToken, 'saved-refresh-token');
  assert.equal(chat.pollingEnabled, false);
});
