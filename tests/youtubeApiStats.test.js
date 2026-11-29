import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DAILY_QUOTA_LIMIT, YouTubeApiStats } from '../server/youtubeApiStats.js';

test('persists request totals and quota counters across restarts', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-youtube-stats-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'stats.json');
  const now = () => Date.parse('2025-01-01T12:00:00Z');
  const first = new YouTubeApiStats({ filePath, now });

  first.recordRequest('liveChatMessages.streamList', 5);
  first.recordReconnection();
  first.recordMessages(3);
  await first.flush();

  const restored = new YouTubeApiStats({ filePath, now });
  await restored.load();
  const snapshot = restored.snapshot(42);

  assert.equal(snapshot.totalRequests, 1);
  assert.equal(snapshot.dailyRequests, 1);
  assert.equal(snapshot.estimatedDailyQuotaUsage, 5);
  assert.equal(snapshot.remainingEstimatedQuota, DAILY_QUOTA_LIMIT - 5);
  assert.equal(snapshot.reconnections, 1);
  assert.equal(snapshot.messagesReceived, 3);
  assert.equal(snapshot.connectionUptimeSeconds, 42);
});

test('blocks requests at the quota limit and resets daily usage at Pacific midnight', async (t) => {
  assert.equal(DAILY_QUOTA_LIMIT, 8_000);
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-youtube-stats-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'stats.json');
  let timestamp = Date.parse('2025-01-01T07:59:00Z');
  const stats = new YouTubeApiStats({ filePath, now: () => timestamp });

  stats.recordRequest('liveBroadcasts.list', DAILY_QUOTA_LIMIT - 5);
  assert.equal(stats.canRequest(5), true);
  stats.recordRequest('liveChatMessages.streamList', 5);
  assert.equal(stats.canRequest(1), false);
  assert.equal(stats.isQuotaBlocked(), true);

  timestamp = Date.parse('2025-01-01T08:00:00Z');
  const nextDay = stats.snapshot();
  assert.equal(nextDay.dailyRequests, 0);
  assert.equal(nextDay.estimatedDailyQuotaUsage, 0);
  assert.equal(nextDay.remainingEstimatedQuota, DAILY_QUOTA_LIMIT);
  assert.equal(nextDay.totalRequests, 2);
  await stats.flush();
});

test('reports request outcomes, recent rate, endpoint totals, and the last request reason', () => {
  let timestamp = Date.parse('2025-01-01T12:00:00Z');
  const stats = new YouTubeApiStats({ filePath: 'unused', now: () => timestamp });
  const successful = stats.recordRequest('youtube.videos.list', 1, {
    reason: 'Resolve live chat for video'
  });
  stats.recordRequestResult(successful, true);
  timestamp += 1_000;
  const failed = stats.recordRequest('liveChatMessages.streamList', 5, {
    reason: 'Reconnect gRPC stream'
  });
  stats.recordRequestResult(failed, false);

  const snapshot = stats.snapshot();
  assert.equal(snapshot.requestsPerMinute, 2);
  assert.equal(snapshot.successfulRequests, 1);
  assert.equal(snapshot.failedRequests, 1);
  assert.deepEqual(snapshot.requestsByMethod, {
    'youtube.videos.list': 1,
    'liveChatMessages.streamList': 1
  });
  assert.equal(snapshot.lastRequestAt, timestamp);
  assert.equal(snapshot.lastRequestReason, 'Reconnect gRPC stream');
});
