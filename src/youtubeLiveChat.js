const REMOTE_POLL_INTERVAL_MS = 2000;

export const YOUTUBE_CHAT_BACKEND_URL = String(
  import.meta.env?.VITE_YOUTUBE_CHAT_BACKEND_URL || ''
).replace(/\/+$/, '');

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

export class RemoteYouTubeLiveChat {
  constructor({ onMessage, onStatus }, baseUrl = YOUTUBE_CHAT_BACKEND_URL) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.baseUrl = baseUrl;
    this.isRemote = true;
    this.connected = false;
    this.connecting = false;
    this.pollingEnabled = false;
    this.polling = false;
    this.pollTimer = null;
    this.cursor = null;
    this.pollDelay = REMOTE_POLL_INTERVAL_MS;
    this.sessionId = this.createSessionId();
    this.votingEnabled = false;
    this.heartbeatTimer = null;
    this.visibilityHandler = null;
    this.pageShowHandler = null;
  }

  createSessionId() {
    return globalThis.crypto?.randomUUID?.()
      || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }

  async updateSession(votingEnabled) {
    if (!this.baseUrl) return;
    this.votingEnabled = Boolean(votingEnabled);
    try {
      const response = await fetch(`${this.baseUrl}/api/sessions/heartbeat`, {
        method: 'POST',
        headers: { 'content-type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify({
          sessionId: this.sessionId,
          votingEnabled: this.votingEnabled
        }),
        cache: 'no-store',
        keepalive: true
      });
      if (!response.ok) throw new Error(`Railway rejected the game-session heartbeat (HTTP ${response.status}).`);
    } catch {
      console.warn('Railway game-session heartbeat failed; it will retry on the next interval.');
    }
  }

  scheduleHeartbeat() {
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    if (!this.baseUrl) return;
    this.heartbeatTimer = setInterval(() => {
      void this.updateSession(this.votingEnabled);
    }, 10_000);
  }

  setVotingEnabled(enabled) {
    this.votingEnabled = Boolean(enabled);
    void this.updateSession(this.votingEnabled);
  }

  async connect() {
    if (this.connecting) return;
    this.connecting = true;
    this.onStatus('connecting', 'Checking the persistent YouTube connection…', 'checking');
    if (!this.baseUrl) {
      this.connecting = false;
      this.onStatus(
        'error',
        'Railway YouTube backend URL is missing. Direct browser polling is disabled.',
        'unknown'
      );
      return;
    }
    this.pollingEnabled = true;
    void this.updateSession(false);
    this.scheduleHeartbeat();
    this.visibilityHandler = () => {
      if (!globalThis.document?.hidden) void this.updateSession(this.votingEnabled);
    };
    this.pageShowHandler = () => {
      this.scheduleHeartbeat();
      void this.updateSession(this.votingEnabled);
    };
    globalThis.document?.addEventListener('visibilitychange', this.visibilityHandler);
    globalThis.window?.addEventListener('pageshow', this.pageShowHandler);
    await this.poll();
  }

  schedulePoll(delay = this.pollDelay) {
    if (!this.pollingEnabled || this.pollTimer) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      void this.poll();
    }, delay);
  }

  async poll() {
    if (!this.pollingEnabled || this.polling) return;
    this.polling = true;
    try {
      const statusResponse = await fetch(`${this.baseUrl}/api/status`, { cache: 'no-store' });
      if (!statusResponse.ok) {
        throw new Error(`YouTube backend returned HTTP ${statusResponse.status}.`);
      }
      const status = await statusResponse.json();
      const statusEpoch = String(status.cursor || '').split(':')[0];
      if (this.cursor === null) {
        this.cursor = status.cursor;
      } else if (statusEpoch && this.cursor.split(':')[0] !== statusEpoch) {
        this.cursor = `${statusEpoch}:0`;
      }
      this.connected = status.state === 'connected';
      this.onStatus(
        status.state,
        status.message,
        status.authorizationState || 'unknown',
        status.statistics || null
      );

      const readMessages = async (cursor) => {
        const query = new URLSearchParams({ cursor: cursor || '' });
        const response = await fetch(`${this.baseUrl}/api/messages?${query}`, {
          cache: 'no-store'
        });
        if (!response.ok) {
          throw new Error(`YouTube backend returned HTTP ${response.status}.`);
        }
        return response.json();
      };
      let result = await readMessages(this.cursor);
      const previousEpoch = this.cursor?.split(':')[0];
      const resultEpoch = String(result.cursor || '').split(':')[0];
      if (!result.messages?.length && resultEpoch && resultEpoch !== previousEpoch) {
        this.cursor = `${resultEpoch}:0`;
        result = await readMessages(this.cursor);
      }
      const messages = result.messages || [];
      for (let index = 0; index < messages.length; index += 1) {
        this.onMessage(messages[index]);
        if ((index + 1) % 50 === 0 && index + 1 < messages.length) {
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      }
      this.cursor = result.cursor || this.cursor;
      this.pollDelay = REMOTE_POLL_INTERVAL_MS;
      this.connecting = false;
    } catch (error) {
      this.connecting = false;
      this.connected = false;
      this.pollDelay = Math.min(30_000, Math.max(REMOTE_POLL_INTERVAL_MS, this.pollDelay * 2));
      this.onStatus(
        'error',
        `Persistent YouTube service unavailable: ${error.message}`,
        'unknown',
        null
      );
    } finally {
      this.polling = false;
      this.schedulePoll();
    }
  }

  pause() {
    this.pollingEnabled = false;
    clearTimeout(this.pollTimer);
    this.pollTimer = null;
  }

  resume() {
    if (this.pollingEnabled || !this.baseUrl) return;
    this.pollingEnabled = true;
    this.schedulePoll(0);
  }

  closeSession() {
    clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.votingEnabled = false;
    if (this.visibilityHandler) {
      globalThis.document?.removeEventListener('visibilitychange', this.visibilityHandler);
      this.visibilityHandler = null;
    }
    if (this.pageShowHandler) {
      globalThis.window?.removeEventListener('pageshow', this.pageShowHandler);
      this.pageShowHandler = null;
    }
    this.pause();
    if (!this.baseUrl) return;
    const payload = JSON.stringify({ sessionId: this.sessionId });
    if (globalThis.navigator?.sendBeacon?.(`${this.baseUrl}/api/sessions/unregister`, payload)) return;
    void fetch(`${this.baseUrl}/api/sessions/unregister`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain;charset=UTF-8' },
      body: payload,
      keepalive: true
    }).catch((error) => console.warn('Could not unregister the game session before closing.', error));
  }

  disconnect() {
    this.closeSession();
    this.connected = false;
    this.onStatus('disconnected', 'Manage the persistent YouTube connection in Chrome.');
  }
}

export function createYouTubeLiveChat(
  options,
  backendUrl = YOUTUBE_CHAT_BACKEND_URL
) {
  return new RemoteYouTubeLiveChat(options, backendUrl);
}
