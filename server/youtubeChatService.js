import { randomUUID } from 'node:crypto';
import { loadSync } from '@grpc/proto-loader';
import * as grpc from '@grpc/grpc-js';
import { fileURLToPath } from 'node:url';
import { DAILY_QUOTA_LIMIT, YouTubeApiStats } from './youtubeApiStats.js';

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const MAX_QUEUED_MESSAGES = 1000;
const MAX_SEEN_MESSAGES = 20_000;
const MAX_RECONNECT_DELAY_MS = 5 * 60_000;
const STREAM_METHOD = 'liveChatMessages.streamList';
const VIDEO_METHOD = 'youtube.videos.list';
const MAX_DISCOVERY_ATTEMPTS = 3;
const MAX_TRANSIENT_RETRIES = 8;
const MIN_RETRY_DELAY_MS = 1_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;
const RETRY_RESET_AFTER_STABLE_MS = 60_000;
const MIN_STREAM_REQUEST_INTERVAL_MS = 1_000;

const packageDefinition = loadSync(
  fileURLToPath(new URL('./proto/stream_list.proto', import.meta.url)),
  { defaults: true, longs: String, enums: String, oneofs: true }
);
const youtubeApi = grpc.loadPackageDefinition(packageDefinition).youtube.api.v3;

export function createYouTubeStreamClient() {
  return new youtubeApi.V3DataLiveChatMessageService(
    'dns:///youtube.googleapis.com:443',
    grpc.credentials.createSsl()
  );
}

async function readJsonResponse(response) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`Google returned unreadable JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const error = new Error(
      payload?.error?.message || `Google returned HTTP ${response.status}.`
    );
    error.status = response.status;
    error.reason = payload?.error?.errors?.[0]?.reason || payload?.error?.status || '';
    throw error;
  }
  return payload;
}

function getErrorText(error) {
  const metadata = error.metadata?.getMap?.() || {};
  const metadataText = Object.values(metadata).map((value) =>
    Buffer.isBuffer(value) ? value.toString('utf8') : String(value)
  );
  return [error.message, error.details, error.reason, error.status, ...metadataText]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function safeErrorMessage(error) {
  return String(error?.details || error?.message || 'Unknown YouTube error')
    .replace(/Bearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/((?:access|refresh)_token["'=:\s]+)[^&\s,"}]+/gi, '$1[redacted]');
}

export function classifyYouTubeError(error) {
  const text = getErrorText(error);
  const compact = text.replace(/[^a-z0-9]/g, '');
  if (
    compact.includes('quotaexceeded')
    || compact.includes('dailylimitexceeded')
    || (/quota/.test(text) && /(exhaust|exceed|daily limit)/.test(text))
  ) {
    return 'quota-exceeded';
  }
  if (
    compact.includes('ratelimitexceeded')
    || text.includes('too quickly')
    || text.includes('rate limit')
    || error.code === grpc.status.RESOURCE_EXHAUSTED
  ) {
    return 'rate-limit';
  }
  if (
    compact.includes('livechatended')
    || compact.includes('broadcastended')
    || compact.includes('livechatdisabled')
    || compact.includes('disabledlivechat')
    || error.code === grpc.status.FAILED_PRECONDITION
  ) {
    return 'broadcast-ended';
  }
  if (compact.includes('livestreamingnotenabled')) {
    return 'inactive-broadcast';
  }
  if (
    error.oauthError === 'invalid_grant'
    || compact.includes('invalidgrant')
    || compact.includes('invalidcredentials')
    || error.status === 401
    || error.code === grpc.status.UNAUTHENTICATED
  ) {
    return 'authorization-expired';
  }
  if ([401, 403, 404, 400].includes(error.status)) {
    return 'fatal';
  }
  if ([
    grpc.status.PERMISSION_DENIED,
    grpc.status.INVALID_ARGUMENT,
    grpc.status.NOT_FOUND
  ].includes(error.code)
    || compact.includes('permissiondenied')
    || compact.includes('invalidargument')
    || compact.includes('forbidden')
    || compact.includes('notfound')
  ) {
    return 'fatal';
  }
  return 'transient';
}

export function parseVideoId(value) {
  const input = String(value || '').trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  if (!input) return null;
  try {
    const url = new URL(input);
    const host = url.hostname.toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.split('/').filter(Boolean)[0];
      return /^[\w-]{11}$/.test(id || '') ? id : null;
    }
    if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) return null;
    const path = url.pathname.split('/').filter(Boolean);
    const id = url.searchParams.get('v')
      || (['live', 'shorts', 'embed'].includes(path[0]) ? path[1] : null);
    return /^[\w-]{11}$/.test(id || '') ? id : null;
  } catch {
    return null;
  }
}

export class YouTubeChatService {
  constructor({
    accessTokenProvider,
    onStatus = () => {},
    onMessage = () => {},
    onBroadcastEnded = () => {},
    fetcher = fetch,
    streamClient = createYouTubeStreamClient(),
    stats = null,
    random = Math.random,
    now = Date.now,
    retryResetAfterStableMs = RETRY_RESET_AFTER_STABLE_MS
  }) {
    this.accessTokenProvider = accessTokenProvider;
    this.onStatus = onStatus;
    this.onMessage = onMessage;
    this.onBroadcastEnded = onBroadcastEnded;
    this.fetcher = fetcher;
    this.streamClient = streamClient;
    this.stats = stats;
    this.random = random;
    this.now = now;
    this.retryResetAfterStableMs = retryResetAfterStableMs;
    this.refreshToken = null;
    this.videoId = null;
    this.liveChatId = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.forceAccessTokenRefresh = false;
    this.connectionStartedAt = 0;
    this.connectionOpenedAt = 0;
    this.lastStreamStartedAt = 0;
    this.nextPageToken = null;
    this.call = null;
    this.lookupController = null;
    this.accessTokenController = null;
    this.retryTimer = null;
    this.retryResetTimer = null;
    this.running = false;
    this.attempt = 0;
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.epoch = randomUUID();
    this.latestSequence = 0;
    this.messages = [];
    this.seenIds = new Set();
    this.liveChatIdsByVideoId = new Map();
    this.pageTokensByChatId = new Map();
    this.authorizationState = 'unauthorized';
    this.status = { state: 'disconnected', message: 'YouTube Live chat disconnected.' };
    this.lastDisconnectionReason = null;
    this.lastDisconnection = null;
    this.nextRetryAt = null;
    this.tokenRefreshGeneration = 0;
    this.streamRequestId = null;
    this.messageListeners = new Set();
    this.statusListeners = new Set();
  }

  setStatus(state, message) {
    this.status = { state, message };
    this.onStatus(this.status);
    for (const listener of this.statusListeners) {
      try {
        listener(this.status);
      } catch (error) {
        this.statusListeners.delete(listener);
        console.error('A YouTube status-event subscriber failed and was removed.', error);
      }
    }
  }

  subscribeMessages(listener) {
    if (typeof listener !== 'function') throw new TypeError('A message listener is required.');
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  subscribeStatus(listener) {
    if (typeof listener !== 'function') throw new TypeError('A status listener is required.');
    this.statusListeners.add(listener);
    return () => this.statusListeners.delete(listener);
  }

  setAuthorization(refreshToken) {
    this.stopLiveChat();
    this.refreshToken = refreshToken;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.authorizationState = 'authorized';
    this.setStatus('authorized', 'Google account authorized. Set a live URL to start chat.');
  }

  async getAccessToken(forceRefresh = false) {
    if (!forceRefresh && this.accessToken && this.now() < this.accessTokenExpiresAt - 30_000) {
      return this.accessToken;
    }
    this.accessTokenController?.abort();
    const controller = new AbortController();
    this.accessTokenController = controller;
    const generation = this.tokenRefreshGeneration;
    try {
      const result = await this.accessTokenProvider(
        this.refreshToken,
        forceRefresh,
        controller.signal
      );
      if (controller.signal.aborted || generation !== this.tokenRefreshGeneration) {
        const error = new Error('YouTube token refresh was cancelled.');
        error.name = 'AbortError';
        throw error;
      }
      const token = typeof result === 'string' ? result : result?.token;
      if (!token) throw new Error('Google did not return an access token.');
      this.accessToken = token;
      this.accessTokenExpiresAt = typeof result === 'object' && result.expiresAt
        ? result.expiresAt
        : this.now() + 55 * 60_000;
      return this.accessToken;
    } finally {
      if (this.accessTokenController === controller) this.accessTokenController = null;
    }
  }

  statusPayload() {
    const statistics = this.stats?.snapshot(
      this.connectionOpenedAt ? Math.floor((this.now() - this.connectionOpenedAt) / 1000) : 0
    );
    return {
      ...this.status,
      authorizationState: this.authorizationState,
      cursor: this.cursor(),
      activeYouTubeWorkers: this.running ? 1 : 0,
      activeGrpcConnections: this.call ? 1 : 0,
      pendingRetryTimers: this.retryTimer ? 1 : 0,
      lastDisconnectionReason: this.lastDisconnectionReason,
      lastDisconnection: this.lastDisconnection,
      retryCount: this.retryAttempt,
      nextRetryAt: this.nextRetryAt,
      connectionDurationMs: this.connectionOpenedAt
        ? Math.max(0, this.now() - this.connectionOpenedAt)
        : this.lastDisconnection?.connectionDurationMs || 0,
      statistics: statistics ? {
        ...statistics,
        currentSessionDiagnostics: statistics.currentSessionDiagnostics
          ? {
            ...statistics.currentSessionDiagnostics,
            consecutiveRetryCount: this.retryAttempt,
            nextRetryAt: this.nextRetryAt,
            lastDisconnectionReason: this.lastDisconnectionReason,
            lastDisconnection: this.lastDisconnection
          }
          : null
      } : {
        connectionMethod: 'gRPC Streaming',
        totalRequests: 0,
        dailyRequests: 0,
        estimatedDailyQuotaUsage: 0,
        dailyQuotaLimit: DAILY_QUOTA_LIMIT,
        remainingEstimatedQuota: DAILY_QUOTA_LIMIT,
        requestsByMethod: {},
        reconnections: 0,
        messagesReceived: 0,
        connectionUptimeSeconds: 0,
        quotaBlocked: false,
        requestsPerMinute: 0,
        successfulRequests: 0,
        failedRequests: 0,
        requestResultsByMethod: {},
        lastRequestAt: null,
        lastRequestReason: null
      }
    };
  }

  canRequest(units) {
    if (!this.stats) {
      this.running = false;
      this.cancelResources();
      this.lastDisconnectionReason = 'Persistent YouTube API quota statistics are unavailable.';
      this.setStatus('error', 'Quota safety state is unavailable; YouTube API requests are blocked.');
      return false;
    }
    if (this.stats.canRequest(units)) return true;
    this.blockForQuota('Daily YouTube API safety budget reached; requests are paused until Pacific midnight.');
    return false;
  }

  async persistQuotaReservation() {
    try {
      await this.stats.flush();
    } catch (cause) {
      console.error('Could not persist the YouTube API quota reservation.', cause);
      const error = new Error(
        'YouTube API quota safety state could not be persisted; live chat has been stopped.',
        { cause }
      );
      error.code = 'QUOTA_STATE_PERSISTENCE_FAILED';
      throw error;
    }
  }

  cancelResources() {
    this.tokenRefreshGeneration += 1;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    clearTimeout(this.retryResetTimer);
    this.retryResetTimer = null;
    this.accessTokenController?.abort();
    this.accessTokenController = null;
    this.lookupController?.abort();
    this.lookupController = null;
    const call = this.call;
    this.call = null;
    call?.cancel();
  }

  async requestVideo(attempt, signal) {
    let token = await this.getAccessToken();
    for (let tokenAttempt = 0; tokenAttempt < 2; tokenAttempt += 1) {
      if (attempt !== this.attempt) return null;
      if (!this.canRequest(1)) return null;
      const requestId = this.stats?.recordRequest(VIDEO_METHOD, 1, {
        reason: `Resolve live chat for video ${this.videoId}`
      });
      const query = new URLSearchParams({
        part: 'snippet,liveStreamingDetails',
        id: this.videoId
      });
      try {
        await this.persistQuotaReservation();
        const response = await this.fetcher(`${YOUTUBE_API}/videos?${query}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal
        });
        if (response.status === 401 && tokenAttempt === 0) {
          this.stats?.recordRequestResult?.(requestId, false);
          token = await this.getAccessToken(true);
          continue;
        }
        if (attempt !== this.attempt) {
          this.stats?.recordRequestResult?.(requestId, false);
          return null;
        }
        const payload = await readJsonResponse(response);
        this.stats?.recordRequestResult?.(requestId, true);
        return payload;
      } catch (error) {
        this.stats?.recordRequestResult?.(requestId, false);
        throw error;
      }
    }
    return null;
  }

  async findLiveChatId(attempt) {
    const cachedId = this.liveChatIdsByVideoId.get(this.videoId);
    if (cachedId) return cachedId;

    const controller = new AbortController();
    this.lookupController = controller;
    try {
      const payload = await this.requestVideo(attempt, controller.signal);
      if (!payload || attempt !== this.attempt) return null;
      const item = payload.items?.[0];
      const liveChatId = item?.liveStreamingDetails?.activeLiveChatId
        || item?.snippet?.liveChatId
        || null;
      if (!liveChatId) {
        const reason = item?.snippet?.liveBroadcastContent === 'live'
          ? 'The live broadcast does not expose an active live chat.'
          : 'The supplied video is not live or liveStreamingDetails is unavailable.';
        const error = new Error(reason);
        error.status = 404;
        error.reason = 'liveStreamingNotEnabled';
        throw error;
      }
      if (liveChatId) this.liveChatIdsByVideoId.set(this.videoId, liveChatId);
      return liveChatId;
    } finally {
      if (this.lookupController === controller) this.lookupController = null;
    }
  }

  async start({ refreshToken, videoId }) {
    if (this.running && this.refreshToken === refreshToken && this.videoId === videoId) return;
    this.stats?.ensureSession?.({ startedAt: this.now(), videoId });
    const attempt = ++this.attempt;
    this.cancelResources();
    this.running = true;
    this.refreshToken = refreshToken;
    this.authorizationState = 'authorized';
    this.videoId = videoId;
    this.liveChatId = this.liveChatIdsByVideoId.get(videoId) || null;
    this.nextPageToken = this.liveChatId
      ? this.pageTokensByChatId.get(this.liveChatId) || null
      : null;
    this.connectionStartedAt = this.now();
    this.connectionOpenedAt = 0;
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.nextRetryAt = null;
    this.lastDisconnection = null;
    this.forceAccessTokenRefresh = false;
    this.epoch = randomUUID();
    this.latestSequence = 0;
    this.messages = [];

    if (this.stats?.isQuotaBlocked()) {
      this.blockForQuota('Daily YouTube quota is exhausted; live chat is paused until quota resets.');
      return;
    }
    this.setStatus('connecting', 'Connecting to YouTube Live chat with gRPC streaming…');
    await this.openStream(attempt, false);
  }

  beginManualSession(videoId) {
    this.stopLiveChat('Starting a new manual YouTube session.');
    this.stats?.beginSession?.({ startedAt: this.now(), videoId });
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.nextRetryAt = null;
    this.lastDisconnectionReason = null;
    this.lastDisconnection = null;
  }

  async openStream(attempt, isReconnect, isNormalResume = false) {
    if (attempt !== this.attempt || !this.running) return;
    try {
      if (!this.liveChatId) {
        if (this.discoveryAttempt >= MAX_DISCOVERY_ATTEMPTS) {
          this.running = false;
          this.cancelResources();
          this.lastDisconnectionReason = 'Inactive broadcast discovery reached three attempts; manual restart required.';
          this.setStatus('offline', 'Live chat is inactive. Manual restart is required after the broadcast becomes live.');
          return;
        }
        this.discoveryAttempt += 1;
        try {
          this.liveChatId = await this.findLiveChatId(attempt);
        } catch (error) {
          if (attempt !== this.attempt || !this.running) return;
          const errorType = classifyYouTubeError(error);
          if (errorType === 'fatal' || errorType === 'authorization-expired'
            || errorType === 'broadcast-ended') {
            this.handleStreamError(error, attempt, null);
            return;
          }
          if (errorType === 'inactive-broadcast') {
            this.scheduleRetry(attempt, error, true);
            return;
          }
          throw error;
        }
        if (attempt !== this.attempt || !this.running) return;
        if (!this.liveChatId) {
          this.setStatus('connecting', 'Waiting for an active YouTube Live chat…');
          this.scheduleRetry(attempt, null, true);
          return;
        }
      }

      if (!this.canRequest(5)) return;
      const accessToken = await this.getAccessToken(this.forceAccessTokenRefresh);
      if (attempt !== this.attempt || !this.running) return;
      this.forceAccessTokenRefresh = false;
      if (!this.canRequest(5)) return;

      const metadata = new grpc.Metadata();
      metadata.set('authorization', `Bearer ${accessToken}`);
      const request = {
        liveChatId: this.liveChatId,
        part: ['id', 'snippet', 'authorDetails']
      };
      if (this.nextPageToken) request.pageToken = this.nextPageToken;

      const streamRequestId = this.stats?.recordRequest(STREAM_METHOD, 5, {
        reason: `Open gRPC stream for chat ${this.liveChatId}`
      });
      await this.persistQuotaReservation();
      this.streamRequestId = streamRequestId;
      if (isReconnect) this.stats?.recordReconnection();
      if (isNormalResume) {
        this.stats?.recordMessageDelivery?.('normalStreamResumptions');
        this.stats?.recordMessageDelivery?.(
          this.nextPageToken ? 'resumptionsWithPageToken' : 'resumptionsWithoutPageToken'
        );
      }
      const call = this.streamClient.streamList(request, metadata);
      this.call = call;
      this.connectionOpenedAt = this.now();
      this.lastStreamStartedAt = this.connectionOpenedAt;
      this.stats?.recordConnectionStart?.(this.connectionOpenedAt);
      this.setStatus('connected', 'Connected to YouTube Live chat using gRPC streaming.');
      call.once?.('metadata', () => {
        if (attempt !== this.attempt || this.call !== call || this.streamRequestId !== streamRequestId) return;
        this.stats?.recordRequestResult?.(streamRequestId, true);
        this.streamRequestId = null;
        clearTimeout(this.retryResetTimer);
        this.retryResetTimer = setTimeout(() => {
          this.retryResetTimer = null;
          if (attempt === this.attempt && this.call === call && this.running) {
            this.retryAttempt = 0;
            this.discoveryAttempt = 0;
          }
        }, this.retryResetAfterStableMs);
        this.retryResetTimer.unref?.();
      });
      call.on('data', (response) => this.handleStreamData(response, attempt, call));
      call.on('error', (error) => this.handleStreamError(error, attempt, call));
      let finalStatus = null;
      call.on('status', (status) => {
        finalStatus = status;
        if (status.code !== grpc.status.OK && this.call === call && attempt === this.attempt) {
          const error = new Error(status.details || `gRPC stream ended with status ${status.code}.`);
          error.code = status.code;
          error.details = status.details;
          this.handleStreamError(error, attempt, call);
        }
      });
      call.on('end', () => {
        if (this.call === call && attempt === this.attempt) {
          if (finalStatus?.code === grpc.status.OK) {
            this.handleStreamCompletion(attempt, call, finalStatus);
            return;
          }
          const error = new Error(finalStatus?.details || 'YouTube streaming connection ended.');
          if (finalStatus) {
            error.code = finalStatus.code;
            error.details = finalStatus.details;
          }
          this.handleStreamError(error, attempt, call);
        }
      });
    } catch (error) {
      if (attempt !== this.attempt) return;
      if (error.code === 'QUOTA_STATE_PERSISTENCE_FAILED') {
        this.running = false;
        this.cancelResources();
        this.lastDisconnectionReason = error.message;
        this.setStatus('error', error.message);
        return;
      }
      this.handleStreamError(error, attempt, this.call);
    }
  }

  handleStreamCompletion(attempt, call, finalStatus) {
    if (attempt !== this.attempt || this.call !== call || !this.running) return;
    this.stats?.recordRequestResult?.(this.streamRequestId, true);
    this.streamRequestId = null;
    const disconnectedAt = this.now();
    const connectionDurationMs = this.connectionOpenedAt
      ? Math.max(0, disconnectedAt - this.connectionOpenedAt)
      : 0;
    this.stats?.recordConnectionEnd?.(connectionDurationMs);
    this.call = null;
    this.connectionOpenedAt = 0;
    clearTimeout(this.retryResetTimer);
    this.retryResetTimer = null;

    const error = new Error('YouTube completed the gRPC stream normally.');
    error.code = finalStatus.code;
    error.details = finalStatus.details;
    this.lastDisconnectionReason = `normal-completion: ${error.message}`;
    this.lastDisconnection = {
      timestamp: new Date(disconnectedAt).toISOString(),
      reason: 'normal-completion',
      grpcErrorCode: finalStatus.code,
      errorMessage: error.message,
      errorDetails: null,
      connectionDurationMs,
      retryCount: this.retryAttempt,
      nextRetryAt: null,
      estimatedQuotaConsumption: this.stats?.snapshot().estimatedDailyQuotaUsage ?? null
    };
    this.stats?.recordDisconnection?.(this.lastDisconnectionReason, this.lastDisconnection);
    this.stats?.recordMessageDelivery?.('normalStreamCompletions');
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.scheduleNormalResume(attempt);
  }

  scheduleNormalResume(attempt) {
    if (attempt !== this.attempt || !this.running || this.retryTimer) return;
    const delay = Math.max(
      0,
      this.lastStreamStartedAt + MIN_STREAM_REQUEST_INTERVAL_MS - this.now()
    );
    const retryAt = this.now() + delay;
    this.nextRetryAt = retryAt;
    if (this.lastDisconnection) {
      this.lastDisconnection.retryCount = 0;
      this.lastDisconnection.nextRetryAt = new Date(retryAt).toISOString();
      this.stats?.updateSessionDisconnection?.({
        retryCount: 0,
        nextRetryAt: this.lastDisconnection.nextRetryAt
      });
    }
    const message = delay
      ? `YouTube completed the stream normally; resuming in ${Math.ceil(delay / 1000)} second.`
      : 'YouTube completed the stream normally; resuming immediately.';
    this.setStatus('reconnecting', message);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.nextRetryAt = null;
      void this.openStream(attempt, true, true);
    }, delay);
    this.retryTimer.unref?.();
  }

  handleStreamData(response, attempt, call) {
    if (attempt !== this.attempt || this.call !== call || !this.running) return;
    const items = response.items || [];
    this.stats?.recordMessageDelivery?.('grpcResponses');
    this.stats?.recordMessageDelivery?.('grpcItemsReceived', items.length);
    if (response.nextPageToken) {
      this.nextPageToken = response.nextPageToken;
      this.pageTokensByChatId.set(this.liveChatId, response.nextPageToken);
    }

    let received = 0;
    const receivedAt = this.now();
    for (const item of items) {
      if (!item.id) {
        this.stats?.recordMessageDelivery?.('grpcItemsWithoutId');
        continue;
      }
      if (this.seenIds.has(item.id)) {
        this.stats?.recordMessageDelivery?.('grpcDuplicatesFiltered');
        continue;
      }
      this.seenIds.add(item.id);
      if (this.seenIds.size > MAX_SEEN_MESSAGES) {
        this.seenIds.delete(this.seenIds.values().next().value);
      }
      const message = {
        id: item.id,
        text: item.snippet?.displayMessage || item.snippet?.textMessageDetails?.messageText || '',
        username: item.authorDetails?.displayName || 'YouTube viewer',
        voterId: item.authorDetails?.channelId || '',
        avatarUrl: item.authorDetails?.profileImageUrl || '',
        publishedAt: item.snippet?.publishedAt || '',
        receivedAt: new Date(receivedAt).toISOString()
      };
      const publishedAt = Date.parse(message.publishedAt);
      if (this.connectionStartedAt && Number.isFinite(publishedAt)
        && publishedAt < this.connectionStartedAt) {
        this.stats?.recordMessageDelivery?.('grpcMessagesFilteredAsStale');
        continue;
      }
      if (Number.isFinite(publishedAt)) {
        this.stats?.recordMessageDeliveryLatency?.(
          'youtube-to-grpc',
          Math.max(0, receivedAt - publishedAt)
        );
      }
      message.sequence = ++this.latestSequence;
      this.messages.push(message);
      received += 1;
      this.stats?.recordMessageDelivery?.('grpcMessagesQueued');
      this.onMessage?.(message);
      for (const listener of this.messageListeners) {
        try {
          listener(message);
        } catch (error) {
          this.messageListeners.delete(listener);
          console.error('A YouTube message-event subscriber failed and was removed.', error);
        }
      }
    }
    this.stats?.recordMessages(received);
    if (this.messages.length > MAX_QUEUED_MESSAGES) {
      const evicted = this.messages.length - MAX_QUEUED_MESSAGES;
      this.messages.splice(0, evicted);
      this.stats?.recordMessageDelivery?.('messageBufferEvictions', evicted);
    }

    if (response.offlineAt) {
      this.finishBroadcast('The YouTube Live broadcast has ended.');
      return;
    }
    this.setStatus('connected', 'Connected to YouTube Live chat using gRPC streaming.');
  }

  handleStreamError(error, attempt, call) {
    if (attempt !== this.attempt || (call && this.call !== call) || !this.running) return;
    this.stats?.recordRequestResult?.(this.streamRequestId, false);
    this.streamRequestId = null;
    const disconnectedAt = this.now();
    const connectionDurationMs = this.connectionOpenedAt
      ? Math.max(0, disconnectedAt - this.connectionOpenedAt)
      : 0;
    this.stats?.recordConnectionEnd?.(connectionDurationMs);
    this.call = null;
    this.connectionOpenedAt = 0;
    clearTimeout(this.retryResetTimer);
    this.retryResetTimer = null;
    call?.cancel();

    const errorType = classifyYouTubeError(error);
    const errorMessage = safeErrorMessage({ message: error.message || 'Unknown YouTube error' });
    const errorDetails = error.details ? safeErrorMessage({ message: error.details }) : null;
    this.lastDisconnectionReason = `${errorType}: ${errorMessage}`;
    this.lastDisconnection = {
      timestamp: new Date(disconnectedAt).toISOString(),
      reason: errorType,
      grpcErrorCode: error.code ?? null,
      errorMessage,
      errorDetails,
      connectionDurationMs,
      retryCount: this.retryAttempt,
      nextRetryAt: null,
      estimatedQuotaConsumption: this.stats?.snapshot().estimatedDailyQuotaUsage ?? null
    };
    this.stats?.recordDisconnection?.(this.lastDisconnectionReason, this.lastDisconnection);
    console.error('[YouTube Live chat] Connection failed.', this.lastDisconnection);
    if (errorType === 'quota-exceeded') {
      this.blockForQuota(`YouTube daily quota exceeded. Live chat is stopped: ${error.message}`);
      return;
    }
    if (errorType === 'broadcast-ended') {
      this.finishBroadcast('The YouTube Live broadcast has ended.');
      return;
    }
    if (errorType === 'inactive-broadcast') {
      this.scheduleRetry(attempt, error, true);
      return;
    }
    if (errorType === 'authorization-expired') {
      if (error.oauthError === 'invalid_grant' || error.status === 401) {
        this.running = false;
        this.authorizationState = 'expired';
        this.cancelResources();
        this.setStatus('error', 'Google refresh authorization expired or was revoked. Reconnect from Chrome.');
        return;
      }
      this.accessToken = null;
      this.accessTokenExpiresAt = 0;
      this.forceAccessTokenRefresh = true;
      this.scheduleRetry(attempt, error, false);
      return;
    }
    if (errorType === 'fatal') {
      this.running = false;
      this.cancelResources();
      this.setStatus('error', `YouTube streaming stopped: ${error.message}`);
      return;
    }
    this.scheduleRetry(attempt, error, false, errorType === 'rate-limit');
  }

  scheduleRetry(attempt, error, discovering, rateLimited = false) {
    if (attempt !== this.attempt || !this.running || this.retryTimer) return;
    const count = discovering ? this.discoveryAttempt : this.retryAttempt++;
    this.stats?.recordRetry?.();
    if (discovering && count >= MAX_DISCOVERY_ATTEMPTS) {
      this.running = false;
      this.cancelResources();
      this.lastDisconnectionReason = 'Inactive broadcast discovery reached three attempts; manual restart required.';
      this.nextRetryAt = null;
      this.setStatus('offline', 'Live chat is inactive. Manual restart is required after the broadcast becomes live.');
      this.discoveryAttempt = 0;
      return;
    }
    if (!discovering && count >= MAX_TRANSIENT_RETRIES) {
      this.running = false;
      this.cancelResources();
      this.lastDisconnectionReason = `Temporary YouTube reconnects reached ${MAX_TRANSIENT_RETRIES} attempts; manual restart required.`;
      this.nextRetryAt = null;
      this.setStatus('error', 'YouTube streaming stopped after bounded temporary retries. Restart live chat manually.');
      return;
    }
    const baseDelay = discovering ? 15_000 : (rateLimited ? 30_000 : MIN_RETRY_DELAY_MS);
    const delay = Math.min(MAX_RETRY_DELAY_MS, baseDelay * (2 ** Math.min(count, 10)));
    const jitteredDelay = Math.round(delay * (0.8 + this.random() * 0.4));
    const retryAt = this.now() + jitteredDelay;
    this.nextRetryAt = retryAt;
    if (this.lastDisconnection) {
      this.lastDisconnection.retryCount = discovering ? this.discoveryAttempt : this.retryAttempt;
      this.lastDisconnection.nextRetryAt = new Date(retryAt).toISOString();
      this.stats?.updateSessionDisconnection?.({
        retryCount: this.lastDisconnection.retryCount,
        nextRetryAt: this.lastDisconnection.nextRetryAt
      });
    }
    if (!discovering) this.setStatus('reconnecting', `Reconnecting to YouTube Live chat in ${Math.ceil(jitteredDelay / 1000)} seconds.`);
    else this.setStatus('connecting', `Waiting for the live chat; checking again in ${Math.ceil(jitteredDelay / 1000)} seconds.`);
    console.warn('[YouTube Live chat] Reconnect scheduled.', {
      reason: this.lastDisconnectionReason || safeErrorMessage(error),
      grpcErrorCode: error?.code ?? null,
      errorMessage: safeErrorMessage({ message: error?.message }),
      errorDetails: error?.details
        ? safeErrorMessage({ message: error.details })
        : null,
      connectionDurationMs: this.lastDisconnection?.connectionDurationMs ?? 0,
      retryCount: this.lastDisconnection?.retryCount ?? count + 1,
      nextRetryAt: new Date(retryAt).toISOString(),
      estimatedQuotaConsumption: this.stats?.snapshot().estimatedDailyQuotaUsage ?? null
    });
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.nextRetryAt = null;
      void this.openStream(attempt, !discovering);
    }, jitteredDelay);
    this.retryTimer.unref?.();
  }

  blockForQuota(message) {
    this.stats?.markQuotaExceeded();
    this.stats?.recordDisconnection?.(message, {
      timestamp: new Date(this.now()).toISOString(),
      reason: 'quota-exceeded',
      grpcErrorCode: null,
      errorMessage: message,
      errorDetails: null,
      connectionDurationMs: this.connectionOpenedAt
        ? Math.max(0, this.now() - this.connectionOpenedAt)
        : 0,
      retryCount: this.retryAttempt,
      nextRetryAt: null
    });
    this.lastDisconnectionReason = message;
    this.nextRetryAt = null;
    this.attempt += 1;
    this.running = false;
    this.cancelResources();
    this.connectionOpenedAt = 0;
    this.stats?.endSession?.({ endedAt: this.now(), reason: message });
    this.setStatus('quota_exceeded', message);
  }

  finishBroadcast(message) {
    const endedVideoId = this.videoId;
    const disconnectedAt = this.now();
    const connectionDurationMs = this.connectionOpenedAt
      ? Math.max(0, disconnectedAt - this.connectionOpenedAt)
      : 0;
    this.stats?.recordConnectionEnd?.(connectionDurationMs);
    this.stats?.recordDisconnection?.(message, {
      timestamp: new Date(disconnectedAt).toISOString(),
      reason: 'broadcast-ended',
      grpcErrorCode: null,
      errorMessage: message,
      errorDetails: null,
      connectionDurationMs,
      retryCount: this.retryAttempt,
      nextRetryAt: null
    });
    this.lastDisconnectionReason = message;
    this.nextRetryAt = null;
    this.attempt += 1;
    this.running = false;
    this.cancelResources();
    this.connectionStartedAt = 0;
    this.connectionOpenedAt = 0;
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.stats?.endSession?.({ endedAt: disconnectedAt, reason: message });
    this.liveChatIdsByVideoId.delete(endedVideoId);
    if (this.liveChatId) this.pageTokensByChatId.delete(this.liveChatId);
    this.liveChatId = null;
    this.nextPageToken = null;
    this.videoId = null;
    this.setStatus('offline', message);
    this.onBroadcastEnded(endedVideoId);
  }

  stopLiveChat(message = 'Live chat stopped. Google authorization remains saved.') {
    this.nextRetryAt = null;
    this.attempt += 1;
    this.running = false;
    this.stats?.recordRequestResult?.(this.streamRequestId, false);
    this.streamRequestId = null;
    const disconnectedAt = this.now();
    if (this.connectionOpenedAt) {
      this.stats?.recordConnectionEnd?.(Math.max(0, disconnectedAt - this.connectionOpenedAt));
    }
    this.cancelResources();
    this.connectionStartedAt = 0;
    this.connectionOpenedAt = 0;
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.stats?.endSession?.({ endedAt: disconnectedAt, reason: message });
    this.lastDisconnectionReason = null;
    this.lastDisconnection = null;
    this.videoId = null;
    this.liveChatId = null;
    this.nextPageToken = null;
    this.epoch = randomUUID();
    this.latestSequence = 0;
    this.messages = [];
    if (this.refreshToken) {
      this.authorizationState = 'authorized';
      this.setStatus('authorized', message);
    } else {
      this.setStatus('disconnected', 'YouTube Live chat disconnected.');
    }
  }

  stop(message = 'YouTube authorization revoked and disconnected.') {
    this.stopLiveChat(message);
    this.refreshToken = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.authorizationState = 'unauthorized';
    this.setStatus('disconnected', message);
  }

  cursor() {
    return `${this.epoch}:${this.latestSequence}`;
  }

  readMessages(cursorValue) {
    const [epoch, rawSequence] = String(cursorValue || '').split(':');
    const sequence = Number(rawSequence);
    const oldestAvailableSequence = this.messages[0]?.sequence || this.latestSequence + 1;
    if (epoch !== this.epoch || !Number.isSafeInteger(sequence) || sequence < 0) {
      return {
        messages: [],
        cursor: this.cursor(),
        replayGap: false,
        oldestAvailableSequence
      };
    }
    const messages = this.messages.filter((message) => message.sequence > sequence);
    return {
      messages,
      cursor: this.cursor(),
      replayGap: sequence < oldestAvailableSequence - 1,
      oldestAvailableSequence
    };
  }
}
