import { randomUUID } from 'node:crypto';

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';
const MAX_QUEUED_MESSAGES = 1000;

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
    error.oauthError = payload?.error;
    throw error;
  }
  return payload;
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
  constructor({ accessTokenProvider, onStatus = () => {}, fetcher = fetch }) {
    this.accessTokenProvider = accessTokenProvider;
    this.onStatus = onStatus;
    this.fetcher = fetcher;
    this.refreshToken = null;
    this.videoId = null;
    this.liveChatId = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.connectedAt = 0;
    this.pageToken = null;
    this.pollTimer = null;
    this.polling = false;
    this.pollingEnabled = false;
    this.attempt = 0;
    this.pollDelay = 5000;
    this.latestSequence = 0;
    this.epoch = randomUUID();
    this.messages = [];
    this.seenIds = new Set();
    this.authorizationState = 'unauthorized';
    this.status = { state: 'disconnected', message: 'YouTube Live chat disconnected.' };
  }

  setStatus(state, message) {
    this.status = { state, message };
    this.onStatus(this.status);
  }

  setAuthorization(refreshToken) {
    this.stopPolling();
    this.attempt += 1;
    this.messages = [];
    this.seenIds.clear();
    this.latestSequence = 0;
    this.epoch = randomUUID();
    this.refreshToken = refreshToken;
    this.videoId = null;
    this.liveChatId = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.pageToken = null;
    this.authorizationState = 'authorized';
    this.setStatus('authorized', 'Google account authorized. Set a live URL to start chat.');
  }

  async start({ refreshToken, videoId }) {
    this.stopPolling();
    this.attempt += 1;
    this.pollingEnabled = true;
    this.messages = [];
    this.seenIds.clear();
    this.latestSequence = 0;
    this.epoch = randomUUID();
    this.refreshToken = refreshToken;
    this.authorizationState = 'authorized';
    this.videoId = videoId;
    this.liveChatId = null;
    this.pageToken = null;
    this.connectedAt = Date.now();
    this.pollDelay = 5000;
    this.setStatus('connecting', 'Waiting for an active YouTube Live chat…');
    this.schedulePoll(0);
  }

  stopPolling() {
    this.polling = false;
    this.pollingEnabled = false;
    clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  stop(message = 'YouTube Live chat disconnected.') {
    this.attempt += 1;
    this.stopPolling();
    this.refreshToken = null;
    this.authorizationState = 'unauthorized';
    this.videoId = null;
    this.liveChatId = null;
    this.accessToken = null;
    this.accessTokenExpiresAt = 0;
    this.pageToken = null;
    this.messages = [];
    this.seenIds.clear();
    this.latestSequence = 0;
    this.epoch = randomUUID();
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

  schedulePoll(delay) {
    if (!this.refreshToken || !this.pollingEnabled || this.pollTimer) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.poll();
    }, delay);
    this.pollTimer.unref?.();
  }

  async getAccessToken(forceRefresh = false) {
    if (!forceRefresh && this.accessToken && Date.now() < this.accessTokenExpiresAt - 30_000) {
      return this.accessToken;
    }
    const result = await this.accessTokenProvider(this.refreshToken, forceRefresh);
    const token = typeof result === 'string' ? result : result?.token;
    if (!token) throw new Error('Google did not return an access token.');
    this.accessToken = token;
    this.accessTokenExpiresAt = typeof result === 'object' && result.expiresAt
      ? result.expiresAt
      : Date.now() + 55 * 60_000;
    return this.accessToken;
  }

  async googleApi(url, attempt) {
    let token = await this.getAccessToken();
    let response = await this.fetcher(url, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (response.status === 401) {
      token = await this.getAccessToken(true);
      response = await this.fetcher(url, {
        headers: { Authorization: `Bearer ${token}` }
      });
    }
    if (attempt !== this.attempt) return null;
    return readJsonResponse(response);
  }

  async findLiveChatId(attempt) {
    const query = new URLSearchParams({ part: 'snippet', id: this.videoId });
    const payload = await this.googleApi(`${YOUTUBE_API}/liveBroadcasts?${query}`, attempt);
    if (!payload) return null;
    return payload.items?.[0]?.snippet?.liveChatId || null;
  }

  async poll() {
    if (this.polling || !this.refreshToken) return;
    this.polling = true;
    const attempt = this.attempt;
    try {
      if (!this.liveChatId) {
        this.liveChatId = await this.findLiveChatId(attempt);
        if (attempt !== this.attempt) return;
        if (!this.liveChatId) {
          this.setStatus('connecting', 'Waiting for the YouTube stream to go live…');
          this.pollDelay = 15_000;
          return;
        }
        this.pageToken = null;
      }

      const query = new URLSearchParams({
        liveChatId: this.liveChatId,
        part: 'snippet,authorDetails',
        maxResults: '200'
      });
      if (this.pageToken) query.set('pageToken', this.pageToken);
      const payload = await this.googleApi(`${YOUTUBE_API}/liveChat/messages?${query}`, attempt);
      if (!payload || attempt !== this.attempt) return;

      this.pageToken = payload.nextPageToken || null;
      this.pollDelay = Math.max(1000, Number(payload.pollingIntervalMillis) || 5000);
      this.setStatus('connected', 'Connected to YouTube Live chat.');
      for (const item of payload.items || []) {
        if (!item.id || this.seenIds.has(item.id)) continue;
        this.seenIds.add(item.id);
        if (this.seenIds.size > 20_000) {
          this.seenIds.delete(this.seenIds.values().next().value);
        }
        const message = {
          id: item.id,
          text: item.snippet?.displayMessage || item.snippet?.textMessageDetails?.messageText || '',
          username: item.authorDetails?.displayName || 'YouTube viewer',
          voterId: item.authorDetails?.channelId || '',
          avatarUrl: item.authorDetails?.profileImageUrl || '',
          publishedAt: item.snippet?.publishedAt || ''
        };
        const publishedAt = Date.parse(message.publishedAt);
        if (Number.isFinite(publishedAt) && publishedAt < this.connectedAt) continue;
        message.sequence = ++this.latestSequence;
        this.messages.push(message);
      }
      if (this.messages.length > MAX_QUEUED_MESSAGES) {
        this.messages.splice(0, this.messages.length - MAX_QUEUED_MESSAGES);
      }
      if (payload.offlineAt) {
        this.stopPolling();
        this.setStatus('offline', 'The YouTube Live chat has ended.');
        return;
      }
    } catch (error) {
      if (attempt !== this.attempt) return;
      if (error.oauthError === 'invalid_grant') {
        this.stopPolling();
        this.authorizationState = 'expired';
        this.setStatus('error', 'Google authorization expired or was revoked. Reconnect from Chrome.');
        return;
      }
      this.pollDelay = Math.min(60_000, Math.max(5000, this.pollDelay * 2));
      this.setStatus('error', `${error.message} Retrying in ${Math.ceil(this.pollDelay / 1000)} seconds.`);
    } finally {
      this.polling = false;
      if (attempt === this.attempt && this.refreshToken && this.pollingEnabled) {
        this.schedulePoll(this.pollDelay);
      }
    }
  }
}
