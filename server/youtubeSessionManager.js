export const GAME_SESSION_TTL_MS = 30_000;
export const MAX_ACTIVE_GAME_SESSIONS = 256;

export class YouTubeSessionManager {
  constructor({
    chat,
    getStreamConfiguration,
    now = Date.now,
    onError = (error) => console.error('Could not reconcile the YouTube stream.', error),
    sessionTtlMs = GAME_SESSION_TTL_MS,
    maxSessions = MAX_ACTIVE_GAME_SESSIONS
  }) {
    this.chat = chat;
    this.getStreamConfiguration = getStreamConfiguration;
    this.now = now;
    this.onError = onError;
    this.sessionTtlMs = sessionTtlMs;
    this.maxSessions = maxSessions;
    this.sessions = new Map();
    this.expiryTimer = null;
  }

  updateSession(sessionId, { active, votingEnabled }) {
    this.expireSessions();
    if (active) {
      if (!this.sessions.has(sessionId) && this.sessions.size >= this.maxSessions) {
        const error = new Error('Too many active game sessions.');
        error.status = 429;
        throw error;
      }
      this.sessions.set(sessionId, {
        lastSeenAt: this.now(),
        votingEnabled: Boolean(votingEnabled)
      });
    } else {
      this.sessions.delete(sessionId);
    }
    this.scheduleExpiry();
    this.reconcile();
    return this.snapshot();
  }

  touchSession(sessionId) {
    const expired = this.expireSessions();
    if (expired) {
      this.scheduleExpiry();
      this.reconcile();
    }
    const session = this.sessions.get(sessionId);
    if (!session) return false;
    session.lastSeenAt = this.now();
    this.scheduleExpiry();
    return true;
  }

  expireSessions() {
    const now = this.now();
    let expired = 0;
    for (const [sessionId, session] of this.sessions) {
      if (now - session.lastSeenAt >= this.sessionTtlMs) {
        this.sessions.delete(sessionId);
        expired += 1;
      }
    }
    return expired;
  }

  scheduleExpiry() {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    if (!this.sessions.size) return;
    const nextExpiry = Math.min(...[...this.sessions.values()].map(
      ({ lastSeenAt }) => lastSeenAt + this.sessionTtlMs
    ));
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      this.expireSessions();
      this.scheduleExpiry();
      this.reconcile();
    }, Math.max(0, nextExpiry - this.now()));
    this.expiryTimer.unref?.();
  }

  snapshot() {
    if (this.expireSessions()) {
      this.scheduleExpiry();
      this.reconcile();
    }
    let activeVotingSessions = 0;
    for (const session of this.sessions.values()) {
      if (session.votingEnabled) activeVotingSessions += 1;
    }
    return {
      activeBrowserSessions: this.sessions.size,
      activeVotingSessions
    };
  }

  reconcile() {
    const { streamingEnabled, manualRestartRequired, refreshToken, videoId } =
      this.getStreamConfiguration() || {};
    const { activeVotingSessions } = this.snapshotWithoutExpiring();
    const shouldStream = Boolean(
      streamingEnabled && !manualRestartRequired && refreshToken && videoId && activeVotingSessions > 0
    );

    if (shouldStream) {
      if (this.chat.running && this.chat.refreshToken === refreshToken && this.chat.videoId === videoId) return;
      void this.chat.start({ refreshToken, videoId }).catch(this.onError);
      return;
    }

    if (this.chat.running || this.chat.call || this.chat.retryTimer || this.chat.lookupController) {
      const reason = activeVotingSessions
        ? 'Live chat is stopped or requires a manual restart.'
        : 'No active live-voting game sessions remain.';
      this.chat.stopLiveChat(reason);
    }
  }

  snapshotWithoutExpiring() {
    let activeVotingSessions = 0;
    for (const session of this.sessions.values()) {
      if (session.votingEnabled) activeVotingSessions += 1;
    }
    return { activeBrowserSessions: this.sessions.size, activeVotingSessions };
  }

  dispose() {
    clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    this.sessions.clear();
    this.chat.stopLiveChat('YouTube session manager stopped.');
  }
}
