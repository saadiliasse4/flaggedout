import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const DAILY_QUOTA_LIMIT = 10_000;

const MESSAGE_DELIVERY_COUNTERS = [
  'grpcResponses',
  'grpcItemsReceived',
  'grpcItemsWithoutId',
  'grpcDuplicatesFiltered',
  'grpcMessagesFilteredAsStale',
  'grpcMessagesQueued',
  'messageBufferEvictions',
  'normalStreamCompletions',
  'normalStreamResumptions',
  'resumptionsWithPageToken',
  'resumptionsWithoutPageToken',
  'sseConnections',
  'sseMessagesSent',
  'sseMessagesReplayed',
  'sseCursorGaps',
  'sseBackpressureEvents'
];

function createMessageDeliveryDiagnostics() {
  return {
    ...Object.fromEntries(MESSAGE_DELIVERY_COUNTERS.map((counter) => [counter, 0])),
    youtubeToGrpcLatencyMs: { samples: 0, total: 0, maximum: 0, latest: null },
    grpcToSseLatencyMs: { samples: 0, total: 0, maximum: 0, latest: null },
    lastGrpcMessageAt: null,
    lastSseMessageAt: null,
    lastSseCursorGapAt: null
  };
}

function getPacificDateKey(timestamp) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(timestamp);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function createSessionDiagnostics(startedAt, videoId) {
  return {
    id: randomBytes(16).toString('hex'),
    startedAt: new Date(startedAt).toISOString(),
    endedAt: null,
    endReason: null,
    videoId,
    totalRequests: 0,
    requestsByMethod: {},
    successfulRequests: 0,
    failedRequests: 0,
    requestResultsByMethod: {},
    reconnections: 0,
    retryCount: 0,
    messagesReceived: 0,
    messageDelivery: createMessageDeliveryDiagnostics(),
    connectionDurationMs: 0,
    connectionStartedAt: null,
    lastRequestAt: null,
    lastRequestReason: null,
    lastDisconnectionReason: null,
    lastDisconnection: null
  };
}

function copySessionDiagnostics(session, now) {
  if (!session) return null;
  const activeDuration = session.connectionStartedAt === null
    ? 0
    : Math.max(0, now - session.connectionStartedAt);
  return {
    ...session,
    connectionDurationMs: session.connectionDurationMs + activeDuration,
    requestsByMethod: { ...session.requestsByMethod },
    requestResultsByMethod: Object.fromEntries(
      Object.entries(session.requestResultsByMethod).map(([method, result]) => [method, { ...result }])
    ),
    messageDelivery: {
      ...session.messageDelivery,
      youtubeToGrpcLatencyMs: { ...session.messageDelivery.youtubeToGrpcLatencyMs },
      grpcToSseLatencyMs: { ...session.messageDelivery.grpcToSseLatencyMs }
    },
    lastDisconnection: session.lastDisconnection ? { ...session.lastDisconnection } : null
  };
}

function normalizeSessionDiagnostics(session) {
  if (!session) return null;
  const messageDelivery = createMessageDeliveryDiagnostics();
  return {
    ...session,
    messageDelivery: {
      ...messageDelivery,
      ...session.messageDelivery,
      youtubeToGrpcLatencyMs: {
        ...messageDelivery.youtubeToGrpcLatencyMs,
        ...session.messageDelivery?.youtubeToGrpcLatencyMs
      },
      grpcToSseLatencyMs: {
        ...messageDelivery.grpcToSseLatencyMs,
        ...session.messageDelivery?.grpcToSseLatencyMs
      }
    }
  };
}

function initialState(dateKey) {
  return {
    dateKey,
    totalRequests: 0,
    dailyRequests: 0,
    dailyQuotaUnits: 0,
    requestsByMethod: {},
    successfulRequests: 0,
    failedRequests: 0,
    requestResultsByMethod: {},
    lastRequestAt: null,
    lastRequestReason: null,
    reconnections: 0,
    messagesReceived: 0,
    quotaBlockedDate: null,
    sessionDiagnostics: {
      current: null,
      previous: null
    }
  };
}

export class YouTubeApiStats {
  constructor({ filePath, now = Date.now }) {
    this.filePath = filePath;
    this.now = now;
    this.state = initialState(getPacificDateKey(now()));
    this.writeQueue = Promise.resolve();
    this.pendingWrite = null;
    this.requestEvents = [];
    this.requestEventId = 0;
    this.pendingRequests = new Map();
  }

  async load() {
    let saved;
    try {
      saved = JSON.parse(await readFile(this.filePath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw new Error(`Could not load YouTube API statistics: ${error.message}`);
    }

    if (
      !saved
      || typeof saved.dateKey !== 'string'
      || !Number.isSafeInteger(saved.totalRequests)
      || !Number.isSafeInteger(saved.dailyRequests)
      || !Number.isSafeInteger(saved.dailyQuotaUnits)
      || !Number.isSafeInteger(saved.reconnections)
      || !Number.isSafeInteger(saved.messagesReceived)
      || !saved.requestsByMethod
      || typeof saved.requestsByMethod !== 'object'
      || (saved.successfulRequests !== undefined && !Number.isSafeInteger(saved.successfulRequests))
      || (saved.failedRequests !== undefined && !Number.isSafeInteger(saved.failedRequests))
      || (saved.requestResultsByMethod !== undefined
        && (!saved.requestResultsByMethod || typeof saved.requestResultsByMethod !== 'object'))
      || (saved.sessionDiagnostics !== undefined && (
        !saved.sessionDiagnostics
        || typeof saved.sessionDiagnostics !== 'object'
        || (saved.sessionDiagnostics.current !== undefined
          && saved.sessionDiagnostics.current !== null
          && typeof saved.sessionDiagnostics.current !== 'object')
        || (saved.sessionDiagnostics.previous !== undefined
          && saved.sessionDiagnostics.previous !== null
          && typeof saved.sessionDiagnostics.previous !== 'object')
      ))
    ) {
      throw new Error('Saved YouTube API statistics have an invalid format.');
    }
    this.state = {
      ...initialState(saved.dateKey),
      ...saved,
      successfulRequests: saved.successfulRequests || 0,
      failedRequests: saved.failedRequests || 0,
      requestResultsByMethod: saved.requestResultsByMethod || {},
      sessionDiagnostics: {
        current: normalizeSessionDiagnostics(saved.sessionDiagnostics?.current),
        previous: normalizeSessionDiagnostics(saved.sessionDiagnostics?.previous)
      }
    };
    this.rollDay();
    const interruptedSession = this.state.sessionDiagnostics.current;
    if (interruptedSession?.connectionStartedAt !== null
      && interruptedSession?.connectionStartedAt !== undefined) {
      const restartedAt = this.now();
      const reason = 'Backend restarted while the YouTube connection was active.';
      interruptedSession.connectionStartedAt = null;
      interruptedSession.lastDisconnectionReason = reason;
      interruptedSession.lastDisconnection = {
        timestamp: new Date(restartedAt).toISOString(),
        reason: 'backend-restarted',
        grpcErrorCode: null,
        errorMessage: reason,
        errorDetails: null,
        connectionDurationMs: 0,
        retryCount: interruptedSession.retryCount,
        nextRetryAt: null
      };
      this.endSession({ endedAt: restartedAt, reason });
    }
  }

  rollDay() {
    const dateKey = getPacificDateKey(this.now());
    if (this.state.dateKey === dateKey) return false;
    this.state = {
      ...initialState(dateKey),
      totalRequests: this.state.totalRequests,
      reconnections: this.state.reconnections,
      messagesReceived: this.state.messagesReceived,
      sessionDiagnostics: this.state.sessionDiagnostics
    };
    this.scheduleWrite();
    return true;
  }

  beginSession({ startedAt = this.now(), videoId = null } = {}) {
    this.rollDay();
    if (this.state.sessionDiagnostics.current) {
      this.endSession({
        endedAt: startedAt,
        reason: 'Replaced by a newly started YouTube session.'
      });
    }
    this.state.sessionDiagnostics.current = createSessionDiagnostics(startedAt, videoId);
    this.scheduleWrite();
    return this.state.sessionDiagnostics.current.id;
  }

  ensureSession(options) {
    if (!this.state.sessionDiagnostics.current) this.beginSession(options);
    return this.state.sessionDiagnostics.current?.id || null;
  }

  endSession({ endedAt = this.now(), reason = 'YouTube session ended.' } = {}) {
    const current = this.state.sessionDiagnostics.current;
    if (!current) return null;
    if (current.connectionStartedAt !== null) {
      current.connectionDurationMs += Math.max(0, endedAt - current.connectionStartedAt);
      current.connectionStartedAt = null;
    }
    current.endedAt = new Date(endedAt).toISOString();
    current.endReason = reason;
    this.state.sessionDiagnostics.previous = current;
    this.state.sessionDiagnostics.current = null;
    this.scheduleWrite();
    return current.id;
  }

  recordConnectionStart(startedAt = this.now()) {
    const current = this.state.sessionDiagnostics.current;
    if (!current) return;
    current.connectionStartedAt = startedAt;
    this.scheduleWrite();
  }

  recordConnectionEnd(durationMs) {
    const current = this.state.sessionDiagnostics.current;
    if (!current) return;
    current.connectionDurationMs += Math.max(0, durationMs);
    current.connectionStartedAt = null;
    this.scheduleWrite();
  }

  recordRetry() {
    const current = this.state.sessionDiagnostics.current;
    if (!current) return;
    current.retryCount += 1;
    this.scheduleWrite();
  }

  recordDisconnection(reason, details) {
    const current = this.state.sessionDiagnostics.current;
    if (!current) return;
    current.lastDisconnectionReason = reason;
    current.lastDisconnection = details ? { ...details } : null;
    this.scheduleWrite();
  }

  updateSessionDisconnection(details) {
    const current = this.state.sessionDiagnostics.current;
    if (!current || !current.lastDisconnection) return;
    current.lastDisconnection = { ...current.lastDisconnection, ...details };
    this.scheduleWrite();
  }

  canRequest(units) {
    this.rollDay();
    return this.state.quotaBlockedDate !== this.state.dateKey
      && this.state.dailyQuotaUnits + units <= DAILY_QUOTA_LIMIT;
  }

  recordRequest(method, units, { reason = 'unspecified' } = {}) {
    this.rollDay();
    const now = this.now();
    const id = ++this.requestEventId;
    this.state.totalRequests += 1;
    this.state.dailyRequests += 1;
    this.state.dailyQuotaUnits += units;
    this.state.requestsByMethod[method] = (this.state.requestsByMethod[method] || 0) + 1;
    this.state.lastRequestAt = now;
    this.state.lastRequestReason = reason;
    const currentSession = this.state.sessionDiagnostics.current;
    const event = { id, at: now, method, result: null, sessionId: currentSession?.id || null };
    if (currentSession) {
      currentSession.totalRequests += 1;
      currentSession.requestsByMethod[method] = (currentSession.requestsByMethod[method] || 0) + 1;
      currentSession.lastRequestAt = now;
      currentSession.lastRequestReason = reason;
    }
    this.requestEvents.push(event);
    this.pendingRequests.set(id, event);
    this.pruneRequestEvents(now);
    this.scheduleWrite();
    return id;
  }

  recordRequestResult(id, succeeded) {
    const event = this.pendingRequests.get(id);
    if (!event) return;
    this.pendingRequests.delete(id);
    event.result = succeeded ? 'success' : 'failure';
    const methodResults = this.state.requestResultsByMethod[event.method] || { succeeded: 0, failed: 0 };
    const requestSession = [
      this.state.sessionDiagnostics.current,
      this.state.sessionDiagnostics.previous
    ].find((session) => session?.id === event.sessionId);
    if (requestSession) {
      if (succeeded) requestSession.successfulRequests += 1;
      else requestSession.failedRequests += 1;
      const sessionResults = requestSession.requestResultsByMethod[event.method]
        || { succeeded: 0, failed: 0 };
      if (succeeded) sessionResults.succeeded += 1;
      else sessionResults.failed += 1;
      requestSession.requestResultsByMethod[event.method] = sessionResults;
    }
    if (succeeded) {
      this.state.successfulRequests += 1;
      methodResults.succeeded += 1;
    } else {
      this.state.failedRequests += 1;
      methodResults.failed += 1;
    }
    this.state.requestResultsByMethod[event.method] = methodResults;
    this.scheduleWrite();
  }

  pruneRequestEvents(now = this.now()) {
    const cutoff = now - 60_000;
    while (this.requestEvents.length && this.requestEvents[0].at < cutoff) {
      this.requestEvents.shift();
    }
  }

  recordReconnection() {
    this.rollDay();
    this.state.reconnections += 1;
    if (this.state.sessionDiagnostics.current) {
      this.state.sessionDiagnostics.current.reconnections += 1;
    }
    this.scheduleWrite();
  }

  recordMessages(count) {
    if (count <= 0) return;
    this.rollDay();
    this.state.messagesReceived += count;
    if (this.state.sessionDiagnostics.current) {
      this.state.sessionDiagnostics.current.messagesReceived += count;
    }
    this.scheduleWrite();
  }

  recordMessageDelivery(counter, count = 1) {
    const current = this.state.sessionDiagnostics.current;
    if (!current) return;
    if (!MESSAGE_DELIVERY_COUNTERS.includes(counter)) {
      throw new Error(`Unknown YouTube message-delivery counter: ${counter}`);
    }
    current.messageDelivery[counter] += count;
    const now = new Date(this.now()).toISOString();
    if (counter === 'grpcMessagesQueued') current.messageDelivery.lastGrpcMessageAt = now;
    if (counter === 'sseMessagesSent') current.messageDelivery.lastSseMessageAt = now;
    if (counter === 'sseCursorGaps') current.messageDelivery.lastSseCursorGapAt = now;
    this.scheduleWrite();
  }

  recordMessageDeliveryLatency(stage, latencyMs) {
    const current = this.state.sessionDiagnostics.current;
    if (!current || !Number.isFinite(latencyMs) || latencyMs < 0) return;
    const latencyKey = stage === 'youtube-to-grpc'
      ? 'youtubeToGrpcLatencyMs'
      : stage === 'grpc-to-sse'
        ? 'grpcToSseLatencyMs'
        : null;
    if (!latencyKey) throw new Error(`Unknown YouTube message-delivery latency stage: ${stage}`);
    const latency = current.messageDelivery[latencyKey];
    latency.samples += 1;
    latency.total += latencyMs;
    latency.maximum = Math.max(latency.maximum, latencyMs);
    latency.latest = latencyMs;
    this.scheduleWrite();
  }

  markQuotaExceeded() {
    this.rollDay();
    this.state.quotaBlockedDate = this.state.dateKey;
    this.scheduleWrite();
  }

  isQuotaBlocked() {
    this.rollDay();
    return this.state.quotaBlockedDate === this.state.dateKey
      || this.state.dailyQuotaUnits >= DAILY_QUOTA_LIMIT;
  }

  snapshot(connectionUptimeSeconds = 0) {
    this.rollDay();
    const now = this.now();
    const currentSessionDiagnostics = copySessionDiagnostics(
      this.state.sessionDiagnostics.current,
      now
    );
    const previousSessionDiagnostics = copySessionDiagnostics(
      this.state.sessionDiagnostics.previous,
      now
    );
    const dailyApiQuotaUsage = {
      dailyRequests: this.state.dailyRequests,
      requestsByMethod: { ...this.state.requestsByMethod },
      successfulRequests: this.state.successfulRequests,
      failedRequests: this.state.failedRequests,
      requestResultsByMethod: Object.fromEntries(
        Object.entries(this.state.requestResultsByMethod).map(([method, result]) => [method, { ...result }])
      ),
      lastRequestAt: this.state.lastRequestAt,
      lastRequestReason: this.state.lastRequestReason,
      requestsPerMinute: (this.pruneRequestEvents(now), this.requestEvents.length),
      estimatedDailyQuotaUsage: this.state.dailyQuotaUnits,
      dailyQuotaLimit: DAILY_QUOTA_LIMIT,
      remainingEstimatedQuota: Math.max(0, DAILY_QUOTA_LIMIT - this.state.dailyQuotaUnits),
      quotaBlocked: this.isQuotaBlocked()
    };
    const lifetimeStatistics = {
      totalRequests: this.state.totalRequests,
      reconnections: this.state.reconnections,
      messagesReceived: this.state.messagesReceived
    };
    return {
      connectionMethod: 'gRPC Streaming',
      totalRequests: this.state.totalRequests,
      dailyRequests: this.state.dailyRequests,
      estimatedDailyQuotaUsage: this.state.dailyQuotaUnits,
      dailyQuotaLimit: DAILY_QUOTA_LIMIT,
      remainingEstimatedQuota: Math.max(0, DAILY_QUOTA_LIMIT - this.state.dailyQuotaUnits),
      requestsByMethod: { ...this.state.requestsByMethod },
      requestsPerMinute: (this.pruneRequestEvents(), this.requestEvents.length),
      successfulRequests: this.state.successfulRequests,
      failedRequests: this.state.failedRequests,
      requestResultsByMethod: Object.fromEntries(
        Object.entries(this.state.requestResultsByMethod).map(([method, result]) => [method, { ...result }])
      ),
      lastRequestAt: this.state.lastRequestAt,
      lastRequestReason: this.state.lastRequestReason,
      reconnections: this.state.reconnections,
      messagesReceived: this.state.messagesReceived,
      connectionUptimeSeconds,
      quotaBlocked: dailyApiQuotaUsage.quotaBlocked,
      currentSessionDiagnostics,
      previousSessionDiagnostics,
      dailyApiQuotaUsage,
      lifetimeStatistics
    };
  }

  scheduleWrite() {
    if (this.pendingWrite) return;
    this.pendingWrite = setTimeout(() => {
      this.pendingWrite = null;
      const contents = JSON.stringify(this.state);
      this.writeQueue = this.writeQueue.then(async () => {
        await mkdir(dirname(this.filePath), { recursive: true });
        const temporaryPath = `${this.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
        try {
          await writeFile(temporaryPath, contents, { mode: 0o600 });
          await rename(temporaryPath, this.filePath);
        } finally {
          await rm(temporaryPath, { force: true });
        }
      }).catch((error) => {
        console.error('Could not persist YouTube API statistics.', error);
      });
    }, 250);
    this.pendingWrite.unref?.();
  }

  async flush() {
    if (this.pendingWrite) {
      clearTimeout(this.pendingWrite);
      this.pendingWrite = null;
      const contents = JSON.stringify(this.state);
      this.writeQueue = this.writeQueue.then(async () => {
        await mkdir(dirname(this.filePath), { recursive: true });
        const temporaryPath = `${this.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
        try {
          await writeFile(temporaryPath, contents, { mode: 0o600 });
          await rename(temporaryPath, this.filePath);
        } finally {
          await rm(temporaryPath, { force: true });
        }
      });
    }
    await this.writeQueue;
  }
}
