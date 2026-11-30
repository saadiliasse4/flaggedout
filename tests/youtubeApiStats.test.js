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

  first.beginSession({ videoId: 'live-video' });
  first.recordRequest('liveChatMessages.streamList', 5);
  first.recordReconnection();
  first.recordMessages(3);
  first.recordMessageDelivery('grpcResponses', 2);
  first.recordMessageDelivery('grpcMessagesQueued', 3);
  first.recordMessageDeliveryLatency('youtube-to-grpc', 125);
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
  assert.equal(snapshot.currentSessionDiagnostics.messageDelivery.grpcResponses, 2);
  assert.equal(snapshot.currentSessionDiagnostics.messageDelivery.grpcMessagesQueued, 3);
  assert.equal(snapshot.currentSessionDiagnostics.messageDelivery.youtubeToGrpcLatencyMs.latest, 125);
});

test('blocks requests at the quota limit and resets daily usage at Pacific midnight', async (t) => {
  assert.equal(DAILY_QUOTA_LIMIT, 10_000);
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

test('preserves existing daily usage when applying the raised quota limit', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-youtube-raised-quota-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'stats.json');
  const now = () => Date.parse('2025-01-01T12:00:00Z');
  const previous = new YouTubeApiStats({ filePath, now });
  previous.recordRequest('liveChatMessages.streamList', 8_500);
  await previous.flush();

  const restored = new YouTubeApiStats({ filePath, now });
  await restored.load();
  const snapshot = restored.snapshot();

  assert.equal(snapshot.estimatedDailyQuotaUsage, 8_500);
  assert.equal(snapshot.dailyQuotaLimit, 10_000);
  assert.equal(snapshot.remainingEstimatedQuota, 1_500);
  assert.equal(restored.canRequest(1_500), true);

  restored.recordRequest('liveChatMessages.streamList', 1_500);
  assert.equal(restored.canRequest(1), false);
  assert.equal(restored.isQuotaBlocked(), true);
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

test('archives and resets session diagnostics without resetting quota or lifetime totals', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-youtube-session-stats-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const stats = new YouTubeApiStats({
    filePath: join(directory, 'stats.json'),
    now: () => Date.parse('2025-01-01T12:00:00Z')
  });

  stats.beginSession({ videoId: 'first-video' });
  const requestId = stats.recordRequest('liveChatMessages.streamList', DAILY_QUOTA_LIMIT);
  stats.recordRequestResult(requestId, false);
  stats.recordReconnection();
  stats.recordRetry();
  stats.recordMessages(4);
  const timestamp = Date.parse('2025-01-01T12:00:00Z');
  stats.recordConnectionStart(timestamp);
  stats.recordConnectionEnd(2_500);
  stats.recordDisconnection('transient: test failure', {
    timestamp: new Date(timestamp + 3_500).toISOString(),
    errorMessage: 'test failure'
  });
  stats.endSession({ endedAt: timestamp + 4_000, reason: 'Manual stop' });
  stats.beginSession({ startedAt: timestamp + 5_000, videoId: 'second-video' });

  const snapshot = stats.snapshot();
  assert.equal(snapshot.currentSessionDiagnostics.totalRequests, 0);
  assert.equal(snapshot.currentSessionDiagnostics.retryCount, 0);
  assert.equal(snapshot.currentSessionDiagnostics.connectionDurationMs, 0);
  assert.equal(snapshot.currentSessionDiagnostics.lastDisconnectionReason, null);
  assert.equal(snapshot.previousSessionDiagnostics.endReason, 'Manual stop');
  assert.equal(snapshot.previousSessionDiagnostics.totalRequests, 1);
  assert.equal(snapshot.previousSessionDiagnostics.failedRequests, 1);
  assert.equal(snapshot.previousSessionDiagnostics.messagesReceived, 4);
  assert.equal(snapshot.previousSessionDiagnostics.retryCount, 1);
  assert.equal(snapshot.previousSessionDiagnostics.connectionDurationMs, 2_500);
  assert.equal(snapshot.previousSessionDiagnostics.lastDisconnectionReason, 'transient: test failure');
  assert.equal(snapshot.dailyApiQuotaUsage.estimatedDailyQuotaUsage, DAILY_QUOTA_LIMIT);
  assert.equal(snapshot.lifetimeStatistics.totalRequests, 1);
  assert.equal(snapshot.lifetimeStatistics.reconnections, 1);
  assert.equal(snapshot.lifetimeStatistics.messagesReceived, 4);
  assert.equal(stats.canRequest(1), false);

  await stats.flush();
  const restored = new YouTubeApiStats({
    filePath: join(directory, 'stats.json'),
    now: () => Date.parse('2025-01-01T12:00:00Z')
  });
  await restored.load();
  assert.equal(restored.snapshot().currentSessionDiagnostics.totalRequests, 0);
  assert.equal(restored.snapshot().previousSessionDiagnostics.endReason, 'Manual stop');
  assert.equal(restored.snapshot().estimatedDailyQuotaUsage, DAILY_QUOTA_LIMIT);
});

test('archives an interrupted session on restart without counting downtime as connection duration', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'flaggedout-youtube-interrupted-session-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const filePath = join(directory, 'stats.json');
  const startedAt = Date.parse('2025-01-01T12:00:00Z');
  const firstProcess = new YouTubeApiStats({ filePath, now: () => startedAt });
  firstProcess.beginSession({ startedAt, videoId: 'live-video' });
  firstProcess.recordConnectionStart(startedAt);
  firstProcess.recordRequest('liveChatMessages.streamList', 5);
  await firstProcess.flush();

  const restartedAt = startedAt + 60_000;
  const restarted = new YouTubeApiStats({ filePath, now: () => restartedAt });
  await restarted.load();
  const snapshot = restarted.snapshot();

  assert.equal(snapshot.currentSessionDiagnostics, null);
  assert.equal(snapshot.previousSessionDiagnostics.endReason, 'Backend restarted while the YouTube connection was active.');
  assert.equal(snapshot.previousSessionDiagnostics.connectionDurationMs, 0);
  assert.equal(snapshot.previousSessionDiagnostics.lastDisconnection.reason, 'backend-restarted');
  assert.equal(snapshot.estimatedDailyQuotaUsage, 5);
});
