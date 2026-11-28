import { randomUUID } from 'node:crypto';
import { loadSync } from '@grpc/proto-loader';
import * as grpc from '@grpc/grpc-js';
import { fileURLToPath } from 'node:url';
import { YouTubeApiStats } from './youtubeApiStats.js';

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const MAX_QUEUED_MESSAGES = 1000;
const MAX_SEEN_MESSAGES = 20_000;
const MAX_RECONNECT_DELAY_MS = 5 * 60_000;
const STREAM_METHOD = 'liveChatMessages.streamList';
const BROADCAST_METHOD = 'liveBroadcasts.list';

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
  return [error.message, error.details, error.reason, ...metadataText]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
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
    || error.code === grpc.status.FAILED_PRECONDITION
  ) {
    return 'broadcast-ended';
  }
  if (
    error.oauthError === 'invalid_grant'
    || compact.includes('invalidgrant')
  ) {
    return 'authorization-expired';
  }
  if ([
    grpc.status.PERMISSION_DENIED,
    grpc.status.INVALID_ARGUMENT,
    grpc.status.NOT_FOUND
  ].includes(error.code)) {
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
    now = Date.now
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
    this.refreshToken = null;
    this.videoId = null;
    this.liveChatId = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.connectionStartedAt = 0;
    this.connectionOpenedAt = 0;
    this.nextPageToken = null;
    this.call = null;
    this.lookupController = null;
    this.retryTimer = null;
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
  }

  setStatus(state, message) {
    this.status = { state, message };
    this.onStatus(this.status);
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
    const result = await this.accessTokenProvider(this.refreshToken, forceRefresh);
    const token = typeof result === 'string' ? result : result?.token;
    if (!token) throw new Error('Google did not return an access token.');
    this.accessToken = token;
    this.accessTokenExpiresAt = typeof result === 'object' && result.expiresAt
      ? result.expiresAt
      : this.now() + 55 * 60_000;
    return this.accessToken;
  }

  statusPayload() {
    return {
      ...this.status,
      authorizationState: this.authorizationState,
      cursor: this.cursor(),
      statistics: this.stats?.snapshot(
        this.connectionOpenedAt ? Math.floor((this.now() - this.connectionOpenedAt) / 1000) : 0
      ) || {
        connectionMethod: 'gRPC Streaming',
        totalRequests: 0,
        dailyRequests: 0,
        estimatedDailyQuotaUsage: 0,
        dailyQuotaLimit: 10_000,
        remainingEstimatedQuota: 10_000,
        requestsByMethod: {},
        reconnections: 0,
        messagesReceived: 0,
        connectionUptimeSeconds: 0,
        quotaBlocked: false
      }
    };
  }

  canRequest(units) {
    if (!this.stats || this.stats.canRequest(units)) return true;
    this.blockForQuota('Estimated daily quota limit reached; YouTube requests are paused.');
    return false;
  }

  cancelResources() {
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.lookupController?.abort();
    this.lookupController = null;
    const call = this.call;
    this.call = null;
    call?.cancel();
  }

  async requestLiveBroadcasts(attempt, signal) {
    let token = await this.getAccessToken();
    for (let tokenAttempt = 0; tokenAttempt < 2; tokenAttempt += 1) {
      if (attempt !== this.attempt) return null;
      if (!this.canRequest(1)) return null;
      this.stats?.recordRequest(BROADCAST_METHOD, 1);
      const query = new URLSearchParams({ part: 'snippet', id: this.videoId });
      let response = await this.fetcher(`${YOUTUBE_API}/liveBroadcasts?${query}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal
      });
      if (response.status === 401 && tokenAttempt === 0) {
        token = await this.getAccessToken(true);
        continue;
      }
      if (attempt !== this.attempt) return null;
      return readJsonResponse(response);
    }
    return null;
  }

  async findLiveChatId(attempt) {
    const cachedId = this.liveChatIdsByVideoId.get(this.videoId);
    if (cachedId) return cachedId;

    const controller = new AbortController();
    this.lookupController = controller;
    try {
      const payload = await this.requestLiveBroadcasts(attempt, controller.signal);
      if (!payload || attempt !== this.attempt) return null;
      const liveChatId = payload.items?.[0]?.snippet?.liveChatId || null;
      if (liveChatId) this.liveChatIdsByVideoId.set(this.videoId, liveChatId);
      return liveChatId;
    } finally {
      if (this.lookupController === controller) this.lookupController = null;
    }
  }

  async start({ refreshToken, videoId }) {
    if (this.running && this.refreshToken === refreshToken && this.videoId === videoId) return;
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

  async openStream(attempt, isReconnect) {
    if (attempt !== this.attempt || !this.running) return;
    try {
      if (!this.liveChatId) {
        this.liveChatId = await this.findLiveChatId(attempt);
        if (attempt !== this.attempt || !this.running) return;
        if (!this.liveChatId) {
          this.setStatus('connecting', 'Waiting for an active YouTube Live chat…');
          this.scheduleRetry(attempt, null, true);
          return;
        }
      }

      if (!this.canRequest(5)) return;
      const accessToken = await this.getAccessToken();
      if (attempt !== this.attempt || !this.running) return;
      if (!this.canRequest(5)) return;

      const metadata = new grpc.Metadata();
      metadata.set('authorization', `Bearer ${accessToken}`);
      const request = {
        liveChatId: this.liveChatId,
        part: ['id', 'snippet', 'authorDetails']
      };
      if (this.nextPageToken) request.pageToken = this.nextPageToken;

      this.stats?.recordRequest(STREAM_METHOD, 5);
      if (isReconnect) this.stats?.recordReconnection();
      const call = this.streamClient.streamList(request, metadata);
      this.call = call;
      this.connectionOpenedAt = this.now();
      this.setStatus('connected', 'Connected to YouTube Live chat using gRPC streaming.');
      call.on('data', (response) => this.handleStreamData(response, attempt, call));
      call.on('error', (error) => this.handleStreamError(error, attempt, call));
      call.on('end', () => {
        if (this.call === call && attempt === this.attempt) {
          this.handleStreamError(new Error('YouTube streaming connection ended.'), attempt, call);
        }
      });
    } catch (error) {
      if (attempt === this.attempt) this.handleStreamError(error, attempt, this.call);
    }
  }

  handleStreamData(response, attempt, call) {
    if (attempt !== this.attempt || this.call !== call || !this.running) return;
    if (response.nextPageToken) {
      this.nextPageToken = response.nextPageToken;
      this.pageTokensByChatId.set(this.liveChatId, response.nextPageToken);
    }

    let received = 0;
    for (const item of response.items || []) {
      if (!item.id || this.seenIds.has(item.id)) continue;
      this.seenIds.add(item.id);
      if (this.seenIds.size > MAX_SEEN_MESSAGES) {
        this.seenIds.delete(this.seenIds.values().next().value);
      }
      received += 1;
      const message = {
        id: item.id,
        text: item.snippet?.displayMessage || item.snippet?.textMessageDetails?.messageText || '',
        username: item.authorDetails?.displayName || 'YouTube viewer',
        voterId: item.authorDetails?.channelId || '',
        avatarUrl: item.authorDetails?.profileImageUrl || '',
        publishedAt: item.snippet?.publishedAt || ''
      };
      const publishedAt = Date.parse(message.publishedAt);
      if (this.connectionStartedAt && Number.isFinite(publishedAt)
        && publishedAt < this.connectionStartedAt) continue;
      message.sequence = ++this.latestSequence;
      this.messages.push(message);
      this.onMessage?.(message);
    }
    this.stats?.recordMessages(received);
    if (this.messages.length > MAX_QUEUED_MESSAGES) {
      this.messages.splice(0, this.messages.length - MAX_QUEUED_MESSAGES);
    }

    if (response.offlineAt) {
      this.finishBroadcast('The YouTube Live broadcast has ended.');
      return;
    }
    this.retryAttempt = 0;
    this.discoveryAttempt = 0;
    this.setStatus('connected', 'Connected to YouTube Live chat using gRPC streaming.');
  }

  handleStreamError(error, attempt, call) {
    if (attempt !== this.attempt || (call && this.call !== call) || !this.running) return;
    this.call = null;
    this.connectionOpenedAt = 0;
    call?.cancel();

    const errorType = classifyYouTubeError(error);
    if (errorType === 'quota-exceeded') {
      this.blockForQuota(`YouTube daily quota exceeded. Live chat is stopped: ${error.message}`);
      return;
    }
    if (errorType === 'broadcast-ended') {
      this.finishBroadcast('The YouTube Live broadcast has ended.');
      return;
    }
    if (errorType === 'authorization-expired') {
      this.running = false;
      this.authorizationState = 'expired';
      this.cancelResources();
      this.setStatus('error', 'Google authorization expired or was revoked. Reconnect from Chrome.');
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
    const count = discovering ? this.discoveryAttempt++ : this.retryAttempt++;
    const baseDelay = discovering ? 15_000 : (rateLimited ? 30_000 : 1000);
    const delay = Math.min(MAX_RECONNECT_DELAY_MS, baseDelay * (2 ** Math.min(count, 10)));
    const jitteredDelay = Math.round(delay * (0.8 + this.random() * 0.4));
    if (!discovering) this.setStatus('reconnecting', `Reconnecting to YouTube Live chat in ${Math.ceil(jitteredDelay / 1000)} seconds.`);
    else this.setStatus('connecting', `Waiting for the live chat; checking again in ${Math.ceil(jitteredDelay / 1000)} seconds.`);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.openStream(attempt, !discovering);
    }, jitteredDelay);
    this.retryTimer.unref?.();
  }

  blockForQuota(message) {
    this.stats?.markQuotaExceeded();
    this.attempt += 1;
    this.running = false;
    this.cancelResources();
    this.connectionOpenedAt = 0;
    this.setStatus('quota_exceeded', message);
  }

  finishBroadcast(message) {
    const endedVideoId = this.videoId;
    this.attempt += 1;
    this.running = false;
    this.cancelResources();
    this.connectionStartedAt = 0;
    this.connectionOpenedAt = 0;
    this.liveChatIdsByVideoId.delete(endedVideoId);
    if (this.liveChatId) this.pageTokensByChatId.delete(this.liveChatId);
    this.liveChatId = null;
    this.nextPageToken = null;
    this.videoId = null;
    this.setStatus('offline', message);
    this.onBroadcastEnded(endedVideoId);
  }

  stopLiveChat(message = 'Live chat stopped. Google authorization remains saved.') {
    this.attempt += 1;
    this.running = false;
    this.cancelResources();
    this.connectionStartedAt = 0;
    this.connectionOpenedAt = 0;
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
    if (epoch !== this.epoch || !Number.isSafeInteger(sequence) || sequence < 0) {
      return { messages: [], cursor: this.cursor() };
    }
    const messages = this.messages.filter((message) => message.sequence > sequence);
    return { messages, cursor: this.cursor() };
  }
}
