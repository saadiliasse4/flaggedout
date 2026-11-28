const GOOGLE_IDENTITY_SCRIPT = 'https://accounts.google.com/gsi/client';
const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
const MAX_SEEN_MESSAGES = 10000;

let identityServicesPromise = null;

export function parseYouTubeVideoId(value) {
  const input = String(value || '').trim();
  if (/^[\w-]{11}$/.test(input)) return input;
  if (!input) return null;

  try {
    const url = new URL(input);
    const hostname = url.hostname.toLowerCase();
    if (hostname === 'youtu.be') {
      const shortId = url.pathname.split('/').filter(Boolean)[0];
      return /^[\w-]{11}$/.test(shortId || '') ? shortId : null;
    }
    if (hostname !== 'youtube.com' && !hostname.endsWith('.youtube.com')) return null;
    const path = url.pathname.split('/').filter(Boolean);
    const videoId = url.searchParams.get('v')
      || (['live', 'shorts', 'embed'].includes(path[0]) ? path[1] : null);
    return /^[\w-]{11}$/.test(videoId || '') ? videoId : null;
  } catch {
    return null;
  }
}

export function preloadYouTubeIdentityServices() {
  if (window.google?.accounts?.oauth2) return Promise.resolve();
  if (!identityServicesPromise) {
    identityServicesPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GOOGLE_IDENTITY_SCRIPT;
      script.async = true;
      script.defer = true;
      script.dataset.youtubeIdentityServices = 'true';
      script.addEventListener('load', () => {
        if (window.google?.accounts?.oauth2) resolve();
        else reject(new Error('Google sign-in loaded without the OAuth token service.'));
      }, { once: true });
      script.addEventListener('error', () => {
        identityServicesPromise = null;
        reject(new Error('Could not load Google sign-in. Check the network and try again.'));
      }, { once: true });
      document.head.append(script);
    });
  }
  return identityServicesPromise;
}

function requestAccessToken(clientId) {
  const oauth = window.google?.accounts?.oauth2;
  if (!oauth) throw new Error('Google sign-in is still loading. Try connecting again in a moment.');

  return new Promise((resolve, reject) => {
    const client = oauth.initTokenClient({
      client_id: clientId,
      scope: YOUTUBE_READONLY_SCOPE,
      callback: (response) => {
        if (response.error) {
          reject(new Error(`Google authorization failed: ${response.error_description || response.error}`));
          return;
        }
        if (!response.access_token) {
          reject(new Error('Google authorization did not return an access token.'));
          return;
        }
        resolve(response.access_token);
      },
      error_callback: (error) => {
        reject(new Error(`Google sign-in could not open: ${error.type || 'unknown popup error'}.`));
      }
    });
    client.requestAccessToken();
  });
}

async function readApiResponse(response) {
  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error(`YouTube API returned unreadable JSON (HTTP ${response.status}).`);
  }
  if (!response.ok) {
    const error = new Error(payload?.error?.message || `YouTube API returned HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return payload;
}

export class YouTubeLiveChat {
  constructor({ onMessage, onStatus }) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.accessToken = null;
    this.liveChatId = null;
    this.pageToken = null;
    this.connected = false;
    this.connecting = false;
    this.pollingEnabled = false;
    this.connectionAttempt = 0;
    this.pollTimer = null;
    this.pollDelay = 5000;
    this.requestController = null;
    this.connectedAt = 0;
    this.seenIds = new Set();
    this.seenOrder = [];
  }

  async connect(clientIdValue, videoValue) {
    if (this.connecting) throw new Error('YouTube connection is already in progress.');
    if (this.connected) throw new Error('YouTube Live chat is already connected.');

    const clientId = String(clientIdValue || '').trim();
    if (!clientId) throw new Error('Enter a Google OAuth Web client ID first.');
    const videoId = parseYouTubeVideoId(videoValue);
    if (!videoId) throw new Error('Enter a valid YouTube live video URL or 11-character video ID.');

    const attempt = ++this.connectionAttempt;
    this.connecting = true;
    this.onStatus('connecting', 'Waiting for Google authorization…');
    try {
      const accessToken = await requestAccessToken(clientId);
      if (attempt !== this.connectionAttempt) return;
      this.accessToken = accessToken;
      this.liveChatId = await this.findLiveChatId(videoId, accessToken);
      if (attempt !== this.connectionAttempt) return;
      this.pageToken = null;
      this.connectedAt = Date.now();
      this.connected = true;
      this.pollingEnabled = true;
      this.pollDelay = 5000;
      this.onStatus('connected', 'Connected to YouTube Live chat.');
      this.schedulePoll(0);
    } catch (error) {
      if (attempt !== this.connectionAttempt) return;
      this.stop();
      this.onStatus('error', error.message);
      throw error;
    } finally {
      if (attempt === this.connectionAttempt) this.connecting = false;
    }
  }

  async findLiveChatId(videoId, accessToken) {
    const query = new URLSearchParams({ part: 'snippet', id: videoId });
    const response = await fetch(`https://www.googleapis.com/youtube/v3/liveBroadcasts?${query}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const payload = await readApiResponse(response);
    const liveChatId = payload.items?.[0]?.snippet?.liveChatId;
    if (!liveChatId) {
      throw new Error('No active YouTube Live chat was found for that video. Check that the stream is live and you own the broadcast.');
    }
    return liveChatId;
  }

  schedulePoll(delay) {
    if (!this.connected || !this.pollingEnabled) return;
    clearTimeout(this.pollTimer);
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.poll();
    }, delay);
  }

  rememberMessage(id) {
    if (!id || this.seenIds.has(id)) return false;
    this.seenIds.add(id);
    this.seenOrder.push(id);
    if (this.seenOrder.length > MAX_SEEN_MESSAGES) {
      this.seenIds.delete(this.seenOrder.shift());
    }
    return true;
  }

  async poll() {
    if (!this.connected || !this.pollingEnabled || this.requestController) return;
    const attempt = this.connectionAttempt;
    const controller = new AbortController();
    this.requestController = controller;
    try {
      const query = new URLSearchParams({
        liveChatId: this.liveChatId,
        part: 'snippet,authorDetails',
        maxResults: '200'
      });
      if (this.pageToken) query.set('pageToken', this.pageToken);

      const response = await fetch(`https://www.googleapis.com/youtube/v3/liveChat/messages?${query}`, {
        headers: { Authorization: `Bearer ${this.accessToken}` },
        signal: controller.signal
      });
      const payload = await readApiResponse(response);
      if (!this.connected || attempt !== this.connectionAttempt) return;
      this.pageToken = payload.nextPageToken || null;
      this.pollDelay = Math.max(1000, Number(payload.pollingIntervalMillis) || 5000);

      for (const item of payload.items || []) {
        if (!this.rememberMessage(item.id)) continue;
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
        this.onMessage(message);
      }

      if (payload.offlineAt) {
        this.stop();
        this.onStatus('offline', 'The YouTube Live chat has ended.');
        return;
      }
      this.onStatus('connected', 'Connected to YouTube Live chat.');
    } catch (error) {
      if (!this.connected || attempt !== this.connectionAttempt || error.name === 'AbortError') return;
      if ([401, 403, 404].includes(error.status)) {
        this.stop();
        this.onStatus('error', error.message);
        return;
      }
      this.pollDelay = Math.min(30000, Math.max(5000, this.pollDelay * 2));
      this.onStatus('error', `${error.message} Retrying in ${Math.ceil(this.pollDelay / 1000)} seconds.`);
    } finally {
      if (this.requestController === controller) this.requestController = null;
      if (this.connected && this.pollingEnabled && attempt === this.connectionAttempt) {
        this.schedulePoll(this.pollDelay);
      }
    }
  }

  pause() {
    if (!this.connected && !this.connecting) return;
    const wasConnecting = this.connecting;
    this.connecting = false;
    this.pollingEnabled = false;
    this.connectionAttempt += 1;
    clearTimeout(this.pollTimer);
    this.pollTimer = null;
    const controller = this.requestController;
    this.requestController = null;
    controller?.abort();
    if (wasConnecting) {
      this.onStatus('disconnected', 'YouTube connection paused while Game 2 is inactive.');
    }
  }

  resume() {
    if (!this.connected || this.pollingEnabled) return;
    this.pollingEnabled = true;
    this.connectionAttempt += 1;
    this.schedulePoll(0);
  }

  stop() {
    this.connected = false;
    this.pollingEnabled = false;
    this.accessToken = null;
    this.liveChatId = null;
    this.pageToken = null;
    clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.requestController?.abort();
    this.requestController = null;
  }

  disconnect() {
    this.connectionAttempt += 1;
    this.connecting = false;
    this.stop();
    this.onStatus('disconnected', 'YouTube Live chat disconnected.');
  }
}
