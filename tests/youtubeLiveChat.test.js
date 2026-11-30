import assert from 'node:assert/strict';
import test from 'node:test';
import {
  parseYouTubeVideoId,
  RemoteYouTubeLiveChat,
  createYouTubeLiveChat
} from '../src/youtubeLiveChat.js';

class MockEventSource {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSED = 2;
  static instances = [];

  constructor(url) {
    this.url = url;
    this.readyState = MockEventSource.CONNECTING;
    this.listeners = new Map();
    this.closed = false;
    MockEventSource.instances.push(this);
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  dispatch(type, data, lastEventId = '') {
    if (type === 'open') this.readyState = MockEventSource.OPEN;
    if (type === 'error') this.readyState = MockEventSource.CONNECTING;
    const event = { data: JSON.stringify(data), lastEventId };
    for (const listener of this.listeners.get(type) || []) listener(event);
  }

  close() {
    this.readyState = MockEventSource.CLOSED;
    this.closed = true;
  }
}

function installEventSource(t) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'EventSource');
  Object.defineProperty(globalThis, 'EventSource', {
    configurable: true,
    writable: true,
    value: MockEventSource
  });
  MockEventSource.instances = [];
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'EventSource', original);
    else delete globalThis.EventSource;
  });
}

function stubFetch(t, handler) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = original;
  });
}

test('parses YouTube watch, live, and short URLs', () => {
  assert.equal(parseYouTubeVideoId('https://www.youtube.com/watch?v=abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('https://youtube.com/live/abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('https://youtu.be/abcdefghijk?t=20'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('abcdefghijk'), 'abcdefghijk');
  assert.equal(parseYouTubeVideoId('https://example.com/watch?v=abcdefghijk'), null);
  assert.equal(parseYouTubeVideoId('https://evilyoutube.com/watch?v=abcdefghijk'), null);
});

test('forwards live SSE status and messages without polling the backend', async (t) => {
  installEventSource(t);
  const requests = [];
  const received = [];
  const statuses = [];
  stubFetch(t, async (url, options = {}) => {
    requests.push({ url: String(url), options });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });

  const chat = new RemoteYouTubeLiveChat({
    onMessage: (message) => received.push(message),
    onStatus: (state, message, authorizationState, statistics) => {
      statuses.push({ state, message, authorizationState, statistics });
    }
  }, 'https://youtube-backend.example');
  await chat.connect();

  const source = MockEventSource.instances[0];
  assert.equal(new URL(source.url).pathname, '/api/events');
  source.dispatch('ready', { cursor: 'backend-epoch:0' });
  source.dispatch('status', {
    state: 'connected',
    message: 'Connected to YouTube Live chat.',
    authorizationState: 'authorized',
    statistics: {
      messagesReceived: 45,
      currentSessionDiagnostics: { id: 'session-1' }
    }
  });
  const message = {
    id: 'message-1',
    text: 'Morocco',
    username: 'Viewer',
    voterId: 'viewer-channel',
    receivedAt: new Date(Date.now() - 25).toISOString()
  };
  source.dispatch('message', message, 'backend-epoch:1');
  source.dispatch('status', {
    state: 'connected',
    message: 'Connected to YouTube Live chat.',
    authorizationState: 'authorized',
    statistics: {
      messagesReceived: 45,
      currentSessionDiagnostics: { id: 'session-1' }
    }
  });
  await new Promise((resolve) => setImmediate(resolve));

  assert.equal(chat.connected, true);
  assert.deepEqual(received, [message]);
  assert.equal(statuses.at(-1).state, 'connected');
  assert.equal(statuses.at(-1).message, 'Connected to YouTube Live chat.');
  assert.equal(statuses.at(-1).authorizationState, 'authorized');
  assert.equal(statuses.at(-1).statistics.messagesReceived, 45);
  assert.equal(statuses.at(-1).statistics.browserDeliveryDiagnostics.sseMessagesReceived, 1);
  assert.equal(statuses.at(-1).statistics.browserDeliveryDiagnostics.serverToBrowserLatencyMs.samples, 1);
  assert.equal(chat.cursor, 'backend-epoch:1');
  source.dispatch('status', {
    state: 'connected',
    message: 'New diagnostics session.',
    authorizationState: 'authorized',
    statistics: {
      currentSessionDiagnostics: { id: 'session-2' }
    }
  });
  assert.equal(statuses.at(-1).statistics.browserDeliveryDiagnostics.sseMessagesReceived, 0);
  assert.ok(requests.every(({ url }) =>
    !url.endsWith('/api/status') && !url.includes('/api/messages')
  ));
  chat.closeSession();
});

test('uses SSE instead of recurring browser session heartbeats', async (t) => {
  installEventSource(t);
  const requests = [];
  stubFetch(t, async (url, options = {}) => {
    requests.push({ url: String(url), options });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });

  const chat = new RemoteYouTubeLiveChat({ onMessage: () => {}, onStatus: () => {} }, 'https://railway.example');
  await chat.connect();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.length, 0);
  assert.equal('heartbeatTimer' in chat, false);
  assert.ok(new URL(MockEventSource.instances[0].url).searchParams.get('sessionId'));

  chat.setVotingEnabled(true);
  await new Promise((resolve) => setImmediate(resolve));
  const stateUpdate = requests.filter(({ url }) => url.includes('/api/sessions/heartbeat')).at(-1);
  assert.ok(stateUpdate);
  assert.equal(stateUpdate.options.headers['content-type'], 'text/plain;charset=UTF-8');
  assert.equal(JSON.parse(stateUpdate.options.body).votingEnabled, true);
  chat.setVotingEnabled(true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.filter(({ url }) => url.includes('/api/sessions/heartbeat')).length, 1);
  assert.ok(requests.every(({ url }) => url.startsWith('https://railway.example/')));

  const source = MockEventSource.instances[0];
  chat.closeSession();
  assert.equal(source.closed, true);
  assert.equal(requests.filter(({ url }) => url.includes('/api/sessions/unregister')).length, 1);
});

test('resumes the event stream from its last message cursor', async (t) => {
  installEventSource(t);
  stubFetch(t, async () => new Response(JSON.stringify({ ok: true }), { status: 200 }));

  const chat = new RemoteYouTubeLiveChat({ onMessage: () => {}, onStatus: () => {} }, 'https://railway.example');
  await chat.connect();
  const firstSource = MockEventSource.instances[0];
  firstSource.dispatch('ready', { cursor: 'epoch:7' });
  firstSource.dispatch('message', { id: 'message-8' }, 'epoch:8');
  chat.pause();
  assert.equal(firstSource.closed, true);

  chat.resume();
  assert.equal(MockEventSource.instances.length, 2);
  assert.equal(new URL(MockEventSource.instances[1].url).searchParams.get('cursor'), 'epoch:8');
  chat.closeSession();
});

test('leaves EventSource to reconnect after a Railway interruption without REST polling', async (t) => {
  installEventSource(t);
  const requests = [];
  const statuses = [];
  stubFetch(t, async (url) => {
    requests.push(String(url));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  });

  const chat = new RemoteYouTubeLiveChat({
    onMessage: () => {},
    onStatus: (state, message) => statuses.push({ state, message })
  }, 'https://youtube-backend.example');
  await chat.connect();
  const source = MockEventSource.instances[0];
  source.dispatch('open');
  chat.setVotingEnabled(true);
  await new Promise((resolve) => setImmediate(resolve));
  source.dispatch('error');

  assert.equal(source.closed, false);
  assert.equal(statuses.at(-1).state, 'reconnecting');
  assert.ok(requests.every((url) => !url.includes('/api/status') && !url.includes('/api/messages')));
  source.dispatch('open');
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requests.filter((url) => url.includes('/api/sessions/heartbeat')).length, 2);
  assert.ok(requests.every((url) => !url.includes('/api/status') && !url.includes('/api/messages')));
  chat.closeSession();
});

test('reports when Railway is not configured instead of connecting directly to YouTube', async () => {
  const statuses = [];
  const chat = createYouTubeLiveChat({
    onMessage: () => {},
    onStatus: (state, message) => statuses.push({ state, message })
  }, '');

  await chat.connect();
  assert.equal(statuses.at(-1).state, 'error');
  assert.match(statuses.at(-1).message, /Direct browser access is disabled/);
  chat.pause();
});
