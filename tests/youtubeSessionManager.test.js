import assert from 'node:assert/strict';
import test from 'node:test';
import { YouTubeSessionManager } from '../server/youtubeSessionManager.js';

function makeChat() {
  return {
    running: false,
    calls: [],
    start(configuration) {
      this.calls.push(configuration);
      this.running = true;
      this.refreshToken = configuration.refreshToken;
      this.videoId = configuration.videoId;
      return Promise.resolve();
    },
    stopLiveChat(reason) {
      this.running = false;
      this.stoppedWith = reason;
    }
  };
}

test('a saved URL and streaming preference never start a worker after process restart without voting sessions', () => {
  const chat = makeChat();
  const manager = new YouTubeSessionManager({
    chat,
    getStreamConfiguration: () => ({
      refreshToken: 'saved-refresh-token',
      videoId: 'abcdefghijk',
      streamingEnabled: true
    })
  });

  assert.deepEqual(manager.snapshot(), {
    activeBrowserSessions: 0,
    activeVotingSessions: 0
  });
  assert.equal(chat.calls.length, 0);

  manager.updateSession('game-1', { active: true, votingEnabled: false });
  assert.equal(chat.calls.length, 0);
  manager.dispose();
});

test('multiple voting sessions share one stream and only the last close stops it', () => {
  const chat = makeChat();
  const manager = new YouTubeSessionManager({
    chat,
    getStreamConfiguration: () => ({
      refreshToken: 'saved-refresh-token',
      videoId: 'abcdefghijk',
      streamingEnabled: true
    })
  });

  manager.updateSession('game-1', { active: true, votingEnabled: true });
  manager.updateSession('game-2', { active: true, votingEnabled: true });
  manager.updateSession('game-1', { active: true, votingEnabled: true });
  assert.equal(chat.calls.length, 1);
  assert.equal(manager.snapshot().activeVotingSessions, 2);

  manager.updateSession('game-1', { active: false, votingEnabled: false });
  assert.equal(chat.running, true);
  manager.updateSession('game-2', { active: false, votingEnabled: false });
  assert.equal(chat.running, false);
  assert.match(chat.stoppedWith, /No active live-voting game sessions/);
  manager.dispose();
});

test('touching an SSE session renews its lease without changing voting state or restarting gRPC', () => {
  const chat = makeChat();
  let now = 1_000;
  const manager = new YouTubeSessionManager({
    chat,
    now: () => now,
    sessionTtlMs: 30,
    getStreamConfiguration: () => ({
      refreshToken: 'saved-refresh-token',
      videoId: 'abcdefghijk',
      streamingEnabled: true
    })
  });

  manager.updateSession('game-1', { active: true, votingEnabled: true });
  now += 20;
  assert.equal(manager.touchSession('game-1'), true);
  now += 20;

  assert.deepEqual(manager.snapshot(), {
    activeBrowserSessions: 1,
    activeVotingSessions: 1
  });
  assert.equal(chat.calls.length, 1);
  assert.equal(chat.running, true);
  manager.dispose();
});

test('a newly active voting session reconnects after the final previous session expires', async () => {
  const chat = makeChat();
  let now = 1_000;
  const manager = new YouTubeSessionManager({
    chat,
    now: () => now,
    sessionTtlMs: 30,
    getStreamConfiguration: () => ({
      refreshToken: 'saved-refresh-token',
      videoId: 'abcdefghijk',
      streamingEnabled: true
    })
  });

  manager.updateSession('game-1', { active: true, votingEnabled: true });
  now += 31;
  assert.equal(manager.snapshot().activeBrowserSessions, 0);
  assert.equal(chat.running, false);

  manager.updateSession('game-2', { active: true, votingEnabled: true });
  await Promise.resolve();
  assert.equal(chat.calls.length, 2);
  assert.equal(chat.running, true);
  manager.dispose();
});

test('expires a silent browser session and stops its stream at the configured lease limit', async () => {
  const chat = makeChat();
  const manager = new YouTubeSessionManager({
    chat,
    sessionTtlMs: 20,
    getStreamConfiguration: () => ({
      refreshToken: 'saved-refresh-token',
      videoId: 'abcdefghijk',
      streamingEnabled: true
    })
  });

  manager.updateSession('quiet-game', { active: true, votingEnabled: true });
  await new Promise((resolve) => setTimeout(resolve, 40));

  assert.equal(manager.snapshot().activeBrowserSessions, 0);
  assert.equal(chat.running, false);
  manager.dispose();
});

test('stopped streaming stays disabled until an explicit manual restart', () => {
  const chat = makeChat();
  const manager = new YouTubeSessionManager({
    chat,
    getStreamConfiguration: () => ({
      refreshToken: 'saved-refresh-token',
      videoId: 'abcdefghijk',
      streamingEnabled: false,
      manualRestartRequired: true
    })
  });

  manager.updateSession('game-1', { active: true, votingEnabled: true });
  assert.equal(chat.calls.length, 0);
  manager.dispose();
});
