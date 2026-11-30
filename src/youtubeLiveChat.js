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
    this.streamEnabled = false;
    this.eventSource = null;
    this.cursor = null;
    this.sessionId = this.createSessionId();
    this.votingEnabled = false;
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
      if (!response.ok) throw new Error(`Railway rejected the game-session state update (HTTP ${response.status}).`);
    } catch (error) {
      console.warn('Railway game-session state update failed.', error);
    }
  }

  setVotingEnabled(enabled) {
    const votingEnabled = Boolean(enabled);
    if (this.votingEnabled === votingEnabled) return;
    this.votingEnabled = votingEnabled;
    void this.updateSession(this.votingEnabled);
  }

  async connect() {
    if (this.connecting || this.eventSource) return;
    this.connecting = true;
    this.onStatus('connecting', 'Connecting to the persistent live event stream…', 'checking');
    if (!this.baseUrl) {
      this.connecting = false;
      this.onStatus(
        'error',
        'Railway YouTube backend URL is missing. Direct browser access is disabled.',
        'unknown'
      );
      return;
    }
    if (typeof globalThis.EventSource !== 'function') {
      this.connecting = false;
      this.onStatus('error', 'This browser does not support real-time live updates.', 'unknown');
      return;
    }

    this.streamEnabled = true;
    this.openEventStream();
  }

  openEventStream() {
    if (!this.streamEnabled || this.eventSource) return;
    const EventSourceConstructor = globalThis.EventSource;
    if (typeof EventSourceConstructor !== 'function') {
      this.connecting = false;
      this.onStatus('error', 'This browser does not support real-time live updates.', 'unknown');
      return;
    }

    const url = new URL(`${this.baseUrl}/api/events`);
    url.searchParams.set('sessionId', this.sessionId);
    if (this.cursor) url.searchParams.set('cursor', this.cursor);
    const eventSource = new EventSourceConstructor(url.toString());
    this.eventSource = eventSource;
    eventSource.addEventListener('ready', (event) => {
      const payload = this.parseEvent(event, 'ready');
      if (payload?.cursor) this.cursor = payload.cursor;
      this.connecting = false;
    });
    eventSource.addEventListener('status', (event) => {
      const status = this.parseEvent(event, 'status');
      if (!status) return;
      this.connected = status.state === 'connected';
      this.onStatus(
        status.state,
        status.message,
        status.authorizationState || 'unknown',
        status.statistics || null
      );
    });
    eventSource.addEventListener('message', (event) => {
      const message = this.parseEvent(event, 'message');
      if (!message) return;
      if (event.lastEventId) this.cursor = event.lastEventId;
      this.onMessage(message);
    });
    eventSource.addEventListener('open', () => {
      this.connecting = false;
      if (this.votingEnabled) {
        void this.updateSession(true);
      }
    });
    eventSource.addEventListener('error', () => {
      this.connected = false;
      if (eventSource.readyState === EventSourceConstructor.CLOSED) {
        this.eventSource = null;
        this.streamEnabled = false;
        this.connecting = false;
        this.onStatus('error', 'The Railway live event stream was closed.', 'unknown');
        return;
      }
      this.onStatus(
        'reconnecting',
        'Live updates are interrupted; reconnecting to Railway automatically.',
        'unknown'
      );
    });
  }

  parseEvent(event, eventName) {
    try {
      return JSON.parse(event.data);
    } catch (error) {
      console.error(`Could not parse a Railway ${eventName} event.`, error);
      return null;
    }
  }

  pause() {
    this.streamEnabled = false;
    this.connecting = false;
    this.eventSource?.close();
    this.eventSource = null;
  }

  resume() {
    if (this.streamEnabled || !this.baseUrl) return;
    this.streamEnabled = true;
    this.openEventStream();
  }

  closeSession() {
    this.votingEnabled = false;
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
