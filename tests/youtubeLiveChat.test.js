import assert from 'node:assert/strict';
import test from 'node:test';
import { parseYouTubeVideoId, YouTubeLiveChat } from '../src/youtubeLiveChat.js';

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
