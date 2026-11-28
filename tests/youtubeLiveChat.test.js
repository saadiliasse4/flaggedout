import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseYouTubeVideoId,
  RemoteYouTubeLiveChat,
  YouTubeLiveChat,
  createYouTubeLiveChat
} from '../src/youtubeLiveChat.js';

test('parses YouTube watch, live, and short URLs', () => {
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('https://youtube.com/live/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('https://youtu.be/abcdefghijk?t=20'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('https://example.com/watch?v=abcdefghijk'), null);
  assert.equal(parseYouTubeVideoId('https://evilyoutube.com/watch?v=abcdefghijk'), null);
});

test('does not process the same chat message ID twice', () => {
  const chat = new YouTubeLiveChat({
    onMessage: () => {},
    onStatus: () => {}
  });

  assert.equal(chat.rememberMessage('message-123'), true);
  assert.equal(chat.rememberMessage('message-123'), false);
  assert.equal(chat.rememberMessage('message-456'), true);
});

test('forwards YouTube viewer identity and profile image URLs with live chat messages', async (t) => {
  const originalFetch = globalThis.fetch;
  const channelId = 'viewer-channel';
  const profileImageUrl = 'https://yt3.googleusercontent.com/viewer-avatar';
  globalThis.fetch = async () => new Response(JSON.stringify({
    items: [{
      id: 'message-with-avatar',
      snippet: { displayMessage: 'Morocco' },
      authorDetails: { channelId, displayName: 'Viewer', profileImageUrl }
    }]
  }), { status: 200, headers: { 'content-type': 'application/json' } });
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const messages = [];
  const chat = new YouTubeLiveChat({
    onMessage: (message) => messages.push(message),
    onStatus: () => {}
  });
  chat.connected = true;
  chat.pollingEnabled = true;
  chat.connectionAttempt = 1;
  chat.liveChatId = 'live-chat';
  chat.schedulePoll = () => {};

  await chat.poll();

  assert.equal(messages[0].voterId, channelId);
  assert.equal(messages[0].avatarUrl, profileImageUrl);
  chat.stop();
});

test('pausing Game 2 stops YouTube polling without discarding its live connection', () => {
  const chat = new YouTubeLiveChat({
    onMessage: () => {},
    onStatus: () => {}
  });
  const scheduledDelays = [];
  const request = new AbortController();
  chat.connected = true;
  chat.connecting = false;
  chat.pollingEnabled = true;
  chat.connectionAttempt = 4;
  chat.pollTimer = setTimeout(() => {}, 60_000);
  chat.requestController = request;
  chat.schedulePoll = (delay) => scheduledDelays.push(delay);

  chat.pause();

  assert.equal(chat.connected, true);
  assert.equal(chat.pollingEnabled, false);
  assert.equal(chat.pollTimer, null);
  assert.equal(chat.requestController, null);
  assert.equal(request.signal.aborted, true);

  chat.resume();
  assert.equal(chat.pollingEnabled, true);
  assert.deepEqual(scheduledDelays, [0]);
  chat.stop();
});

test('reads persistent chat status and forwards new backend messages', async (t) => {
  const originalFetch = globalThis.fetch;
  const received = [];
  const statuses = [];
  let messagesCursor = null;
  const statistics = {
    connectionMethod: 'gRPC Streaming',
    totalRequests: 2,
    estimatedDailyQuotaUsage: 6
  };
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/status')) {
      return new Response(JSON.stringify({
        state: 'connected',
        message: 'Connected to YouTube Live chat.',
        authorizationState: 'authorized',
        cursor: 'backend-epoch:0',
        statistics
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    messagesCursor = new URL(String(url)).searchParams.get('cursor');
    return new Response(JSON.stringify({
      cursor: 'backend-epoch:1',
      messages: [{
        id: 'remote-message',
        text: 'Morocco',
        username: 'Viewer',
        voterId: 'viewer-channel'
      }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const chat = new RemoteYouTubeLiveChat({
    onMessage: (message) => received.push(message),
    onStatus: (state, message, authorizationState, currentStatistics) => {
      statuses.push({ state, message, authorizationState, statistics: currentStatistics });
    }
  }, 'https://youtube-backend.example');
  chat.cursor = 'previous-backend-epoch:7';
  chat.schedulePoll = () => {};
  await chat.connect();

  assert.equal(chat.connected, true);
  assert.deepEqual(statuses.at(-1), {
    state: 'connected',
    message: 'Connected to YouTube Live chat.',
    authorizationState: 'authorized',
    statistics
  });
  assert.equal(received[0].id, 'remote-message');
  assert.equal(received[0].voterId, 'viewer-channel');
  assert.equal(messagesCursor, 'backend-epoch:0');
  chat.closeSession();
});

test('registers sessions and updates voting status using Railway-only heartbeats', async (t) => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url: String(url), options });
    if (String(url).includes('/api/status')) {
      return new Response(JSON.stringify({
        state: 'authorized',
        message: 'Authorized.',
        cursor: 'backend-epoch:0'
      }), { status: 200 });
    }
    return new Response(JSON.stringify({ cursor: 'backend-epoch:0', messages: [] }), { status: 200 });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const chat = new RemoteYouTubeLiveChat({ onMessage: () => {}, onStatus: () => {} }, 'https://railway.example');
  chat.schedulePoll = () => {};
  await chat.connect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(chat.heartbeatTimer._idleTimeout, 10_000);

  chat.setVotingEnabled(true);
  await new Promise((resolve) => setImmediate(resolve));
  const heartbeat = requests.filter(({ url }) => url.includes('/api/sessions/heartbeat')).at(-1);
  assert.ok(heartbeat);
  assert.equal(heartbeat.options.headers['content-type'], 'text/plain;charset=UTF-8');
  assert.equal(JSON.parse(heartbeat.options.body).votingEnabled, true);
  assert.ok(requests.every(({ url }) => url.startsWith('https://railway.example/')));
  chat.closeSession();
  assert.equal(chat.heartbeatTimer, null);
});

test('reports saved Google authorization separately from a live-chat API error', async (t) => {
  const originalFetch = globalThis.fetch;
  const statuses = [];
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/status')) {
      return new Response(JSON.stringify({
        state: 'error',
        message: 'YouTube API quota exceeded.',
        authorizationState: 'authorized',
        cursor: 'backend-epoch:0'
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify({ cursor: 'backend-epoch:0', messages: [] }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const chat = new RemoteYouTubeLiveChat({
    onMessage: () => {},
    onStatus: (state, message, authorizationState, statistics) => {
      statuses.push({ state, message, authorizationState, statistics });
    }
  }, 'https://youtube-backend.example');
  chat.schedulePoll = () => {};
  await chat.connect();

  assert.equal(chat.connected, false);
  assert.deepEqual(statuses.at(-1), {
    state: 'error',
    message: 'YouTube API quota exceeded.',
    authorizationState: 'authorized',
    statistics: null
  });
  chat.closeSession();
});

test('all builds avoid direct YouTube polling when Railway is not configured', async () => {
  const statuses = [];
  const chat = createYouTubeLiveChat({
    onMessage: () => {},
    onStatus: (state, message) => statuses.push({ state, message })
  }, '', true);

  assert.equal(chat.isRemote, true);
  await chat.connect();
  assert.equal(statuses.at(-1).state, 'error');
  assert.match(statuses.at(-1).message, /Direct browser polling is disabled/);
  chat.pause();

  const developmentStatuses = [];
  const developmentChat = createYouTubeLiveChat({
    onMessage: () => {},
    onStatus: (state, message) => developmentStatuses.push({ state, message })
  }, '', false);
  assert.ok(developmentChat instanceof RemoteYouTubeLiveChat);
  await developmentChat.connect();
  assert.equal(developmentStatuses.at(-1).state, 'error');
  assert.match(developmentStatuses.at(-1).message, /Direct browser polling is disabled/);
});

test('recovers messages if Railway restarts between status and message reads', async (t) => {
  const originalFetch = globalThis.fetch;
  const messageCursors = [];
  const received = [];
  globalThis.fetch = async (url) => {
    if (String(url).includes('/api/status')) {
      return new Response(JSON.stringify({
        state: 'connected',
        message: 'Connected.',
        cursor: 'old-epoch:5',
        statistics: {}
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).includes('/api/sessions/')) {
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }

    const cursor = new URL(String(url)).searchParams.get('cursor');
    messageCursors.push(cursor);
    if (messageCursors.length === 1) {
      return new Response(JSON.stringify({ cursor: 'new-epoch:1', messages: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }
    return new Response(JSON.stringify({
      cursor: 'new-epoch:1',
      messages: [{ id: 'after-restart', text: 'Morocco' }]
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  t.after(() => {
    globalThis.fetch = originalFetch;
  });

  const chat = new RemoteYouTubeLiveChat({
    onMessage: (message) => received.push(message),
    onStatus: () => {}
  }, 'https://youtube-backend.example');
  chat.schedulePoll = () => {};
  chat.cursor = 'old-epoch:4';
  await chat.connect();

  assert.deepEqual(messageCursors, ['old-epoch:4', 'new-epoch:0']);
  assert.equal(received[0].id, 'after-restart');
  chat.closeSession();
});
