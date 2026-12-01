import { getFlagUrl } from './flags.js';
import {
  chooseGrandFinalCountries,
  chooseRegularCountries,
  matchCountryVote
} from './voting.js';
import {
  createYouTubeLiveChat,
  YOUTUBE_CHAT_BACKEND_URL
} from './youtubeLiveChat.js';

const SETTINGS_KEY = 'flaggedout.tournament.settings.v1';
const TOURNAMENT_NUMBER_KEY = 'flaggedout.tournament.number.v1';
const CHAMPION_KEY = 'flaggedout.tournament.champion.v1';
const REGULAR_COUNTRY_COUNT = 5;
const MAX_RECENT_VOTES = 3;
const MAX_SEEN_MESSAGE_IDS = 20000;
const MAX_TOP_VOTERS = 10;
const TOP_VOTER_WINDOW_MS = 10 * 60_000;
const SPEED_BOOST_PERCENT = 10;
const SPEED_BOOST_PROMPT = 'TYPE SPEED = 10% BOOST TO YOUR COUNTRY';
const SPEED_BOOST_ANNOUNCEMENT_INTERVAL_MS = 3000;
const TOP_VOTER_REVEAL_INTERVAL_MS = 500;
const TOP_VOTER_REVEAL_DURATION_MS = 900;
const SPEED_KING_DURATION_MS = 3000;
const TOP_VOTE_SPOTLIGHT_MS = 2000;
const WINNER_FLAG_REVEAL_MS = 1700;
const WINNER_VOTER_DISPLAY_MS = 4000;
const WINNER_ANNOUNCEMENT_MS = WINNER_FLAG_REVEAL_MS + WINNER_VOTER_DISPLAY_MS;
const SIMULATED_FEED_INTERVAL_MS = 2000;
const SIMULATED_FEED_COUNTRY_CYCLE = 21;
const SIMULATED_SPEED_BOOST_INTERVAL = 4;
function createVoteDeliveryDiagnostics() {
  return {
    messagesDeliveredToController: 0,
    messagesWithoutId: 0,
    duplicateMessagesRejected: 0,
    messagesIgnoredWhileDisabled: 0,
    messagesRejectedByPhase: 0,
    messagesRejectedByContent: 0,
    votesProcessed: 0,
    speedCommandsProcessed: 0,
    speedCommandsRejected: 0,
    voteDeliveryLatencyMs: { samples: 0, total: 0, maximum: 0, latest: null },
    lastVoteProcessedAt: null
  };
}
const SIMULATED_VOTER_NAMES = [
  'AtlasFan', 'PixelPilot', 'WorldWatcher', 'NorthStar', 'ArenaAce',
  'MapExplorer', 'CometCrew', 'BallWatcher', 'GlobalVote', 'SunnyFan',
  'NovaGuest', 'LunaVote', 'FieldSide', 'CosmoFan', 'EchoPlay',
  'RallyVoter', 'BlueComet', 'NoriFan', 'TropicLive', 'ViewCrew'
];

function getSimulatedFeedCountry(countries, voteIndex) {
  let batch = 0;
  let batchStart = 0;
  let batchSize = 1;
  while (voteIndex >= batchStart + batchSize) {
    batchStart += batchSize;
    batchSize += 1;
    batch += 1;
  }
  return countries[(batch * 7) % countries.length];
}

function clampInteger(value, minimum, maximum, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

function clampNumber(value, minimum, maximum, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.min(maximum, Math.max(minimum, parsed)) : fallback;
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (error) {
    console.error(`Could not load ${key} from this browser.`, error);
    return fallback;
  }
}

function loadStoredValue(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch (error) {
    console.error(`Could not read ${key} from this browser.`, error);
    return fallback;
  }
}

function makeFlagImage(country, className) {
  const image = document.createElement('img');
  image.className = className;
  image.src = getFlagUrl(country.code);
  image.alt = `${country.name} flag`;
  image.loading = 'eager';
  image.decoding = 'async';
  return image;
}

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

export class TournamentController {
  constructor({
    countries,
    startBattle,
    isActive = () => true,
    onAnnouncementStage = () => {},
    onVote = () => {},
    onVoterReveal = () => {},
    onSpeedBoost = () => true,
    onArenaSpeedChange = () => {},
    showAnnouncements = true
  }) {
    this.countries = [...new Map(countries.map((country) => [country.code, country])).values()];
    if (this.countries.length < REGULAR_COUNTRY_COUNT) {
      throw new Error(`The tournament requires at least ${REGULAR_COUNTRY_COUNT} available countries.`);
    }
    this.startArenaBattle = startBattle;
    this.isActive = isActive;
    this.incomingMessageHandler = null;
    this.onAnnouncementStage = onAnnouncementStage;
    this.onVote = onVote;
    this.onVoterReveal = onVoterReveal;
    this.onSpeedBoost = onSpeedBoost;
    this.onArenaSpeedChange = onArenaSpeedChange;
    this.votePanelRenderScheduled = false;
    this.elements = this.getElements();
    const storedSettings = loadJson(SETTINGS_KEY, {});
    this.settings = storedSettings && typeof storedSettings === 'object' && !Array.isArray(storedSettings)
      ? storedSettings
      : {};
    this.durationMinutes = clampInteger(this.settings.durationMinutes, 1, 180, 10);
    this.grandFinalCount = clampInteger(this.settings.grandFinalCount, 1, 6, 6);
    this.arenaSpeed = clampNumber(this.settings.arenaSpeed, 0.2, 0.9, 0.45);
    this.showAnnouncements = showAnnouncements;
    this.tournamentNumber = clampInteger(
      loadStoredValue(TOURNAMENT_NUMBER_KEY, '0'),
      0,
      Number.MAX_SAFE_INTEGER,
      0
    );
    const savedChampion = loadJson(CHAMPION_KEY, null);
    this.champion = this.countries.find((country) => country.code === savedChampion?.code) || null;
    this.phase = 'idle';
    this.battleType = null;
    this.started = false;
    this.enabled = true;
    this.tournamentFinished = false;
    this.activeBattleId = 0;
    this.resolvedBattleId = -1;
    this.tournamentStartedAt = 0;
    this.tournamentEndsAt = 0;
    this.nextActionAt = 0;
    this.activeParticipants = [];
    this.finalists = [];
    this.votes = new Map();
    this.votersByCountry = new Map();
    this.battleVotersByCountry = new Map();
    this.roundWins = new Map(this.countries.map((country) => [country.code, 0]));
    this.recentVotes = [];
    this.voterActivity = [];
    this.voterActivityStart = 0;
    this.speedBoostActivity = [];
    this.votedCountryByVoter = new Map();
    this.speedBoostedVoters = new Set();
    this.pendingSpeedBoosts = new Map();
    this.roundSpeedBoosts = [];
    this.lastSpeedBoostAnnouncement = '';
    this.speedBoostPromptVisible = true;
    this.nextSpeedBoostAnnouncementAt = 0;
    this.voteTotal = 0;
    this.currentVoteLeaderCode = null;
    this.voteSpotlightCountry = null;
    this.voteSpotlightVotes = 0;
    this.voteSpotlightUntil = 0;
    this.announcementStage = null;
    this.announcementCountry = null;
    this.announcementVotersAt = 0;
    this.announcementHoldAt = 0;
    this.announcementIsChampion = false;
    this.announcementNextLabel = '';
    this.seenMessageIds = new Set();
    this.messageDeliverySessionId = null;
    this.messageDeliveryDiagnostics = createVoteDeliveryDiagnostics();
    this.simulatedMessageCounter = 0;
    this.simulatedFeedEnabled = false;
    this.simulatedFeedRunning = false;
    this.simulatedFeedVoteCount = 0;
    this.nextSimulatedVoteAt = 0;
    this.chatState = 'disconnected';
    this.chatMessage = 'YouTube Live chat disconnected.';
    this.lastRenderedSecond = null;

    this.loadSettingsIntoForm();
    this.createCountrySelectOptions();
    this.bindSettings();
    this.onArenaSpeedChange(this.arenaSpeed);
    if (!this.showAnnouncements) this.elements.speedBoostAnnouncement.hidden = true;
    this.youtubeChat = createYouTubeLiveChat({
      onMessage: (message) => this.receiveMessage(message),
      onStatus: (state, message, authorizationState, statistics) =>
        this.setChatStatus(state, message, authorizationState, statistics)
    });
    if (this.youtubeChat.isRemote) {
      this.elements.youtubeClientIdInput.closest('.setting').hidden = true;
      this.elements.youtubeVideoIdInput.closest('.setting').hidden = true;
      this.elements.youtubeConnectButton.hidden = true;
      this.elements.youtubeDisconnectButton.hidden = true;
      this.elements.youtubeBackendMode.hidden = false;
      this.elements.youtubeSetupNote.hidden = true;
      this.elements.youtubeBackendAdminLink.hidden = !YOUTUBE_CHAT_BACKEND_URL;
      if (YOUTUBE_CHAT_BACKEND_URL) {
        this.elements.youtubeBackendAdminLink.href = `${YOUTUBE_CHAT_BACKEND_URL}/admin`;
      }
      void this.youtubeChat.connect();
    }
    this.renderAll();
  }

  getElements() {
    const ids = [
      'tournament-number', 'tournament-chat-mode',
      'speed-boost-announcement', 'vote-total', 'recent-voters', 'vote-leaders',
      'tournament-countdown-label', 'tournament-countdown', 'tournament-progress',
      'last-round-winner-flag', 'last-round-winner-name', 'round-leaderboard',
      'previous-champion-panel', 'previous-champion-label', 'previous-champion-flag',
      'previous-champion-name', 'top-voted-count', 'champion-announcement',
      'champion-announcement-label', 'champion-announcement-flag',
      'champion-announcement-name', 'champion-voter-count', 'champion-voters',
      'champion-voter-more', 'last-ten-voter-list', 'last-ten-voter-total',
      'last-ten-voter-more', 'last-ten-voter-empty', 'champion-restart-label',
      'tournament-duration-input', 'grand-final-count-input',
      'youtube-client-id-input', 'youtube-video-id-input', 'youtube-connect-button',
      'youtube-disconnect-button', 'youtube-connection-status', 'youtube-backend-mode',
      'youtube-backend-admin-link', 'youtube-setup-note', 'youtube-backend-auth-status',
      'youtube-api-current-session', 'youtube-api-previous-session',
      'youtube-api-daily-quota', 'youtube-api-lifetime-statistics',
      'simulated-voting-input', 'simulated-country-input', 'simulated-username-input',
      'simulated-vote-button', 'simulated-speed-boost-button',
      'arena-speed-input', 'arena-speed-value', 'speed-king-announcement',
      'speed-king-avatar', 'speed-king-username', 'speed-king-count',
      'speed-king-power', 'speed-king-boosted', 'speed-king-country-flag',
      'speed-king-country'
    ];
    const elements = Object.fromEntries(ids.map((id) => [
      id.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()),
      document.getElementById(id)
    ]));
    const missing = ids.filter((id) => !document.getElementById(id));
    if (missing.length) throw new Error(`Tournament interface is missing: ${missing.join(', ')}.`);
    return elements;
  }

  loadSettingsIntoForm() {
    this.elements.tournamentDurationInput.value = String(this.durationMinutes);
    this.elements.grandFinalCountInput.value = String(this.grandFinalCount);
    this.elements.arenaSpeedInput.value = String(this.arenaSpeed);
    this.elements.arenaSpeedValue.textContent = `${this.arenaSpeed.toFixed(2)}x`;
    this.elements.youtubeClientIdInput.value = YOUTUBE_CHAT_BACKEND_URL
      ? ''
      : (typeof this.settings.clientId === 'string' ? this.settings.clientId : '');
    this.elements.youtubeVideoIdInput.value = YOUTUBE_CHAT_BACKEND_URL
      ? ''
      : (typeof this.settings.videoId === 'string' ? this.settings.videoId : '');
  }

  createCountrySelectOptions() {
    const select = this.elements.simulatedCountryInput;
    select.replaceChildren();
    for (const country of this.countries) {
      const option = document.createElement('option');
      option.value = country.code;
      option.textContent = country.name;
      select.append(option);
    }
    if (this.countries.some((country) => country.code === 'MA')) select.value = 'MA';
  }

  bindSettings() {
    this.elements.tournamentDurationInput.addEventListener('change', () => {
      if (!this.isActive()) return;
      this.durationMinutes = clampInteger(this.elements.tournamentDurationInput.value, 1, 180, 10);
      this.elements.tournamentDurationInput.value = String(this.durationMinutes);
      this.saveSettings();
      if (this.started && this.phase !== 'champion') {
        this.tournamentEndsAt = this.tournamentStartedAt + this.durationMinutes * 60_000;
        this.lastRenderedSecond = null;
      }
    });
    this.elements.grandFinalCountInput.addEventListener('change', () => {
      if (!this.isActive()) return;
      this.grandFinalCount = clampInteger(this.elements.grandFinalCountInput.value, 1, 6, 6);
      this.elements.grandFinalCountInput.value = String(this.grandFinalCount);
      this.saveSettings();
    });
    this.elements.arenaSpeedInput.addEventListener('input', () => {
      if (!this.isActive()) return;
      this.arenaSpeed = clampNumber(this.elements.arenaSpeedInput.value, 0.2, 0.9, 0.45);
      this.elements.arenaSpeedInput.value = String(this.arenaSpeed);
      this.elements.arenaSpeedValue.textContent = `${this.arenaSpeed.toFixed(2)}x`;
      this.onArenaSpeedChange(this.arenaSpeed);
      this.saveSettings();
    });
    this.elements.youtubeClientIdInput.addEventListener('change', () => this.saveSettings());
    this.elements.youtubeVideoIdInput.addEventListener('change', () => this.saveSettings());
    this.elements.youtubeConnectButton.addEventListener('click', () => {
      this.saveSettings();
      this.connectYouTube();
    });
    this.elements.youtubeDisconnectButton.addEventListener('click', () => this.youtubeChat.disconnect());
    this.elements.simulatedVotingInput.addEventListener('change', () => this.renderChatMode());
    this.elements.simulatedVoteButton.addEventListener('click', () => this.castSimulatedVote());
    this.elements.simulatedSpeedBoostButton.addEventListener('click', () => this.simulateSpeedBoost());
  }

  saveSettings() {
    const settings = {
      durationMinutes: this.durationMinutes,
      grandFinalCount: this.grandFinalCount,
      arenaSpeed: this.arenaSpeed
    };
    if (!YOUTUBE_CHAT_BACKEND_URL) {
      settings.clientId = this.elements.youtubeClientIdInput.value.trim();
      settings.videoId = this.elements.youtubeVideoIdInput.value.trim();
    }
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.error('Could not save tournament settings to this browser.', error);
      this.setChatStatus('error', 'Tournament settings could not be saved in this browser.');
    }
  }

  async connectYouTube() {
    this.elements.youtubeConnectButton.disabled = true;
    try {
      await this.youtubeChat.connect(
        this.elements.youtubeClientIdInput.value,
        this.elements.youtubeVideoIdInput.value
      );
    } catch (error) {
      console.error('Could not connect to YouTube Live chat.', error);
      this.setChatStatus('error', error.message);
    } finally {
      this.elements.youtubeConnectButton.disabled = false;
    }
  }

  setChatStatus(state, message, authorizationState, statistics) {
    this.chatState = state;
    this.chatMessage = message;
    this.elements.youtubeConnectionStatus.textContent = message;
    this.elements.youtubeConnectionStatus.dataset.state = state;
    if (authorizationState) {
      const authStatus = this.elements.youtubeBackendAuthStatus;
      const authorizationMessages = {
        authorized: 'GOOGLE AUTHORIZED. Change the live URL from the manager when needed.',
        unauthorized: 'GOOGLE NOT CONNECTED. Connect once from desktop Chrome.',
        expired: 'GOOGLE AUTHORIZATION EXPIRED. Re-authorize in Chrome.',
        checking: 'CHECKING GOOGLE AUTHORIZATION…',
        unknown: 'COULD NOT VERIFY GOOGLE AUTHORIZATION. Check the backend connection.'
      };
      const managerButtonLabels = {
        authorized: 'CHANGE LIVE CHAT',
        unauthorized: 'CONNECT GOOGLE',
        expired: 'RECONNECT GOOGLE',
        checking: 'CHECKING CONNECTION…',
        unknown: 'OPEN CONNECTION MANAGER'
      };
      authStatus.dataset.state = authorizationState;
      authStatus.textContent = authorizationMessages[authorizationState]
        || authorizationMessages.unknown;
      this.elements.youtubeBackendAdminLink.textContent =
        managerButtonLabels[authorizationState] || managerButtonLabels.unknown;
    }
    if (this.youtubeChat?.isRemote) this.renderYouTubeApiStatistics(state, statistics);
    this.renderChatMode();
  }

  renderYouTubeApiStatistics(state, statistics) {
    const stateLabels = {
      authorized: 'Authorized - not streaming',
      connecting: 'Connecting',
      connected: 'Connected',
      reconnecting: 'Reconnecting',
      quota_exceeded: 'Stopped - quota exhausted',
      offline: 'Broadcast ended',
      disconnected: 'Stopped',
      error: 'Error'
    };
    const renderJson = (element, value, emptyMessage) => {
      element.textContent = value
        ? JSON.stringify(value, null, 2)
        : emptyMessage;
    };
    const diagnosticsSessionId = statistics?.currentSessionDiagnostics?.id;
    if (this.messageDeliveryDiagnostics
      && diagnosticsSessionId
      && diagnosticsSessionId !== this.messageDeliverySessionId) {
      this.messageDeliverySessionId = diagnosticsSessionId;
      this.messageDeliveryDiagnostics = createVoteDeliveryDiagnostics();
    }
    const currentSession = statistics?.currentSessionDiagnostics
      ? {
        ...statistics.currentSessionDiagnostics,
        connectionMethod: statistics.connectionMethod || 'gRPC Streaming',
        connectionState: stateLabels[state] || state,
        activeYouTubeWorkers: statistics.activeYouTubeWorkers,
        activeGrpcConnections: statistics.activeGrpcConnections,
        pendingRetryTimers: statistics.pendingRetryTimers,
        currentConnectionDurationMs: statistics.connectionDurationMs,
        consecutiveRetryCount: statistics.retryCount,
        messageDeliveryDiagnostics: {
          backend: statistics.currentSessionDiagnostics.messageDelivery || null,
          browser: statistics.browserDeliveryDiagnostics || null,
          voteProcessing: this.messageDeliveryDiagnostics
            ? {
              ...this.messageDeliveryDiagnostics,
              voteDeliveryLatencyMs: { ...this.messageDeliveryDiagnostics.voteDeliveryLatencyMs }
            }
            : null
        }
      }
      : null;

    renderJson(this.elements.youtubeApiCurrentSession, currentSession, 'No active session.');
    renderJson(
      this.elements.youtubeApiPreviousSession,
      statistics?.previousSessionDiagnostics,
      'No previous session.'
    );
    renderJson(
      this.elements.youtubeApiDailyQuota,
      statistics?.dailyApiQuotaUsage || {
        dailyRequests: statistics?.dailyRequests || 0,
        estimatedDailyQuotaUsage: statistics?.estimatedDailyQuotaUsage || 0,
        dailyQuotaLimit: statistics?.dailyQuotaLimit ?? 10_000,
        remainingEstimatedQuota: statistics?.remainingEstimatedQuota ?? 10_000,
        quotaBlocked: Boolean(statistics?.quotaBlocked)
      },
      'Daily quota diagnostics unavailable.'
    );
    renderJson(
      this.elements.youtubeApiLifetimeStatistics,
      statistics?.lifetimeStatistics || {
        totalRequests: statistics?.totalRequests || 0,
        reconnections: statistics?.reconnections || 0,
        messagesReceived: statistics?.messagesReceived || 0
      },
      'Lifetime statistics unavailable.'
    );
  }

  renderChatMode() {
    const simulated = this.elements.simulatedVotingInput.checked;
    if (this.chatState === 'connected') {
      this.elements.tournamentChatMode.textContent = 'YOUTUBE LIVE';
      this.elements.tournamentChatMode.dataset.state = 'connected';
    } else if (simulated) {
      this.elements.tournamentChatMode.textContent = 'TEST VOTING';
      this.elements.tournamentChatMode.dataset.state = 'simulated';
    } else {
      this.elements.tournamentChatMode.textContent = 'CHAT OFFLINE';
      this.elements.tournamentChatMode.dataset.state = this.chatState === 'error' ? 'error' : 'offline';
    }
    const game3ChatMode = document.getElementById('game3-tournament-chat-mode');
    if (game3ChatMode) {
      game3ChatMode.textContent = this.elements.tournamentChatMode.textContent;
      game3ChatMode.dataset.state = this.elements.tournamentChatMode.dataset.state;
    }
  }

  rememberMessage(id) {
    if (!id || this.seenMessageIds.has(id)) return false;
    this.seenMessageIds.add(id);
    if (this.seenMessageIds.size > MAX_SEEN_MESSAGE_IDS) {
      this.seenMessageIds.delete(this.seenMessageIds.values().next().value);
    }
    return true;
  }

  handleSpeedCommand(voterKey, username, avatarUrl = '') {
    if (![
      'regular', 'waiting-final', 'intermission', 'intro',
      'final-intermission', 'grand-final', 'champion'
    ].includes(this.phase)) {
      return false;
    }
    const country = this.votedCountryByVoter.get(voterKey);
    if (
      !country
      || this.speedBoostedVoters.has(voterKey)
      || this.pendingSpeedBoosts.has(voterKey)
    ) return false;
    const isActive = this.activeParticipants.some(
      (participant) => participant.code === country.code
    );
    if (this.phase === 'intro') {
      if (!isActive) return false;
      return this.queueSpeedBoost(voterKey, username, avatarUrl, country, this.activeBattleId);
    }
    if (['intermission', 'final-intermission', 'champion'].includes(this.phase)) {
      if (
        this.phase === 'final-intermission'
        && !this.finalists.some((finalist) => finalist.code === country.code)
      ) return false;
      return this.queueSpeedBoost(voterKey, username, avatarUrl, country, this.activeBattleId + 1);
    }
    if (['regular', 'waiting-final'].includes(this.phase) && !isActive) {
      return this.queueSpeedBoost(voterKey, username, avatarUrl, country, this.activeBattleId + 1);
    }
    if (!isActive || this.onSpeedBoost(country, {
      voterKey,
      username,
      boostPercent: SPEED_BOOST_PERCENT
    }) === false) return false;

    this.recordSpeedBoost(voterKey, username, avatarUrl, country);
    return true;
  }

  queueSpeedBoost(voterKey, username, avatarUrl, country, battleId) {
    this.pendingSpeedBoosts.set(voterKey, {
      voterKey,
      username,
      avatarUrl,
      country,
      battleId
    });
    this.speedBoostedVoters.add(voterKey);
    return true;
  }

  recordSpeedBoost(voterKey, username, avatarUrl, country) {
    this.speedBoostedVoters.add(voterKey);
    const at = Date.now();
    this.speedBoostActivity = this.speedBoostActivity.filter(
      (activity) => activity.at >= at - TOP_VOTER_WINDOW_MS
    );
    this.speedBoostActivity.push({
      voterKey,
      username,
      country,
      boostPercent: SPEED_BOOST_PERCENT,
      avatarUrl: /^https:\/\//i.test(avatarUrl) ? avatarUrl : '',
      at
    });
    this.roundSpeedBoosts.push({
      username,
      country,
      boostPercent: SPEED_BOOST_PERCENT
    });
    this.showSpeedBoostAnnouncement(this.roundSpeedBoosts.at(-1));
  }

  applyPendingSpeedBoosts(battleId, countryCode = null) {
    for (const [voterKey, boost] of this.pendingSpeedBoosts) {
      if (boost.battleId < battleId) {
        this.pendingSpeedBoosts.delete(voterKey);
        continue;
      }
      if (boost.battleId !== battleId) continue;
      if (countryCode && boost.country.code !== countryCode) continue;
      if (!this.activeParticipants.some((participant) => participant.code === boost.country.code)) {
        this.pendingSpeedBoosts.delete(voterKey);
        continue;
      }
      if (this.onSpeedBoost(boost.country, {
        voterKey,
        username: boost.username,
        boostPercent: SPEED_BOOST_PERCENT
      }) === false) continue;

      this.pendingSpeedBoosts.delete(voterKey);
      this.recordSpeedBoost(voterKey, boost.username, boost.avatarUrl, boost.country);
    }
  }

  onCountryEnteredArena(countryCode) {
    if (this.phase !== 'intro') return;
    this.applyPendingSpeedBoosts(this.activeBattleId, String(countryCode).toUpperCase());
  }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled && this.started) {
      this.youtubeChat.setVotingEnabled?.(true);
      this.youtubeChat.resume();
    } else {
      this.youtubeChat.setVotingEnabled?.(false);
      this.youtubeChat.pause();
      this.votedCountryByVoter.clear();
    }
  }

  closeYouTubeSession() {
    this.youtubeChat.setVotingEnabled?.(false);
    this.youtubeChat.closeSession?.();
  }

  setIncomingMessageHandler(handler) {
    this.incomingMessageHandler = handler;
  }

  setExternalVotingEnabled(enabled) {
    this.youtubeChat.setVotingEnabled?.(enabled);
    if (enabled) this.youtubeChat.resume();
  }

  receiveMessage(message) {
    const diagnostics = message?.source === 'simulated'
      ? null
      : this.messageDeliveryDiagnostics;
    if (diagnostics) diagnostics.messagesDeliveredToController += 1;
    if (!this.enabled) {
      if (diagnostics) diagnostics.messagesIgnoredWhileDisabled += 1;
      return false;
    }
    const id = String(message?.id || '');
    if (!id) {
      if (diagnostics) diagnostics.messagesWithoutId += 1;
      return false;
    }
    if (!this.rememberMessage(id)) {
      if (diagnostics) diagnostics.duplicateMessagesRejected += 1;
      return false;
    }

    if (this.incomingMessageHandler) {
      const handled = this.incomingMessageHandler(message);
      if (handled !== null && handled !== undefined) {
        if (diagnostics && handled) this.recordVoteProcessed(message, diagnostics, Date.now());
        return Boolean(handled);
      }
    }

    const username = String(message.username || 'YouTube viewer').trim() || 'YouTube viewer';
    const avatarUrl = String(message.avatarUrl || '');
    const voterId = String(message.voterId || '').trim();
    const voterKey = voterId ? `id:${voterId}` : `name:${username.toLowerCase()}`;
    const isSpeedCommand = String(message.text || '').trim().toLowerCase() === 'speed';
    if (isSpeedCommand) {
      const handled = this.handleSpeedCommand(voterKey, username, avatarUrl);
      if (diagnostics) {
        if (handled) diagnostics.speedCommandsProcessed += 1;
        else diagnostics.speedCommandsRejected += 1;
      }
      return handled;
    }
    if (![
      'regular', 'waiting-final', 'intermission', 'intro',
      'grand-final', 'final-intermission', 'champion'
    ].includes(this.phase)) {
      if (diagnostics) diagnostics.messagesRejectedByPhase += 1;
      return false;
    }

    const country = matchCountryVote(message.text, this.countries);
    if (!country) {
      if (diagnostics) diagnostics.messagesRejectedByContent += 1;
      return false;
    }

    this.votedCountryByVoter.set(voterKey, country);
    this.votes.set(country.code, (this.votes.get(country.code) || 0) + 1);
    this.voteTotal += 1;
    let countryVoters = this.votersByCountry.get(country.code);
    if (!countryVoters) {
      countryVoters = new Map();
      this.votersByCountry.set(country.code, countryVoters);
    }
    let voter = countryVoters.get(voterKey);
    if (!voter) {
      voter = { username, avatarUrl: '', votes: 0 };
      countryVoters.set(voterKey, voter);
    }
    voter.username = username;
    if (/^https:\/\//i.test(avatarUrl)) voter.avatarUrl = avatarUrl;
    voter.votes += 1;
    if (
      ['intro', 'regular', 'waiting-final', 'grand-final'].includes(this.phase)
      && this.activeParticipants.some((participant) => participant.code === country.code)
    ) {
      let battleVoters = this.battleVotersByCountry.get(country.code);
      if (!battleVoters) {
        battleVoters = new Map();
        this.battleVotersByCountry.set(country.code, battleVoters);
      }
      let battleVoter = battleVoters.get(voterKey);
      if (!battleVoter) {
        battleVoter = { username, avatarUrl: '', votes: 0 };
        battleVoters.set(voterKey, battleVoter);
      }
      battleVoter.username = username;
      if (/^https:\/\//i.test(avatarUrl)) battleVoter.avatarUrl = avatarUrl;
      battleVoter.votes += 1;
    }
    const voteAt = Date.now();
    this.recordVoterActivity(voterKey, username, voter.avatarUrl, country, voteAt);
    this.recentVotes.unshift({
      username,
      country,
      avatarUrl: voter.avatarUrl,
      at: voteAt
    });
    this.recentVotes.length = Math.min(this.recentVotes.length, MAX_RECENT_VOTES);
    this.elements.voteTotal.textContent = `${this.voteTotal} ${this.voteTotal === 1 ? 'VOTE' : 'VOTES'}`;
    this.scheduleVotePanelRender();
    if (this.announcementStage) this.onVote();
    this.recordVoteProcessed(message, diagnostics, voteAt);
    return true;
  }

  recordVoteProcessed(message, diagnostics, voteAt) {
    if (!diagnostics) return;
    diagnostics.votesProcessed += 1;
    diagnostics.lastVoteProcessedAt = new Date(voteAt).toISOString();
    const receivedAt = Date.parse(message.receivedAt);
    if (!Number.isFinite(receivedAt)) return;
    const latency = Math.max(0, voteAt - receivedAt);
    const voteLatency = diagnostics.voteDeliveryLatencyMs;
    voteLatency.samples += 1;
    voteLatency.total += latency;
    voteLatency.maximum = Math.max(voteLatency.maximum, latency);
    voteLatency.latest = latency;
  }

  scheduleVotePanelRender() {
    if (this.votePanelRenderScheduled) return;
    this.votePanelRenderScheduled = true;
    const render = () => {
      this.votePanelRenderScheduled = false;
      this.renderVotePanel();
    };
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(render);
    } else {
      render();
    }
  }

  recordVoterActivity(voterKey, username, avatarUrl, country, at) {
    const cutoff = at - TOP_VOTER_WINDOW_MS;
    while (
      this.voterActivityStart < this.voterActivity.length
      && this.voterActivity[this.voterActivityStart].at < cutoff
    ) {
      this.voterActivityStart += 1;
    }
    if (
      this.voterActivityStart > 1024
      && this.voterActivityStart * 2 >= this.voterActivity.length
    ) {
      this.voterActivity = this.voterActivity.slice(this.voterActivityStart);
      this.voterActivityStart = 0;
    }
    this.voterActivity.push({ voterKey, username, avatarUrl, country, at });
  }

  getTopVotersLastTenMinutes(now = Date.now()) {
    const cutoff = now - TOP_VOTER_WINDOW_MS;
    const voters = new Map();
    for (let index = this.voterActivityStart; index < this.voterActivity.length; index += 1) {
      const activity = this.voterActivity[index];
      if (activity.at < cutoff) continue;
      let voter = voters.get(activity.voterKey);
      if (!voter) {
        voter = {
          username: activity.username,
          avatarUrl: activity.avatarUrl,
          votes: 0,
          speedPercent: 0,
          countryVotes: new Map()
        };
        voters.set(activity.voterKey, voter);
      }
      voter.username = activity.username;
      if (activity.avatarUrl) voter.avatarUrl = activity.avatarUrl;
      voter.votes += 1;
      const countryStats = voter.countryVotes.get(activity.country.code) || {
        country: activity.country,
        votes: 0,
        lastVoteAt: 0
      };
      countryStats.votes += 1;
      countryStats.lastVoteAt = activity.at;
      voter.countryVotes.set(activity.country.code, countryStats);
    }
    for (const activity of this.speedBoostActivity) {
      if (activity.at < cutoff) continue;
      let voter = voters.get(activity.voterKey);
      if (!voter) {
        voter = {
          username: activity.username,
          avatarUrl: '',
          votes: 0,
          speedPercent: 0,
          countryVotes: new Map()
        };
        voters.set(activity.voterKey, voter);
      }
      voter.username = activity.username;
      if (activity.avatarUrl) voter.avatarUrl = activity.avatarUrl;
      voter.speedPercent += activity.boostPercent;
      const countryStats = voter.countryVotes.get(activity.country.code) || {
        country: activity.country,
        votes: 0,
        lastVoteAt: 0
      };
      countryStats.lastVoteAt = Math.max(countryStats.lastVoteAt, activity.at);
      voter.countryVotes.set(activity.country.code, countryStats);
    }
    const ranked = [...voters.values()]
      .map((voter) => ({
        ...voter,
        favoriteCountry: [...voter.countryVotes.values()].sort((first, second) =>
          second.votes - first.votes || second.lastVoteAt - first.lastVoteAt
        )[0].country,
        speedPercent: voter.speedPercent || 0
      }))
      .sort((first, second) => second.votes - first.votes
        || second.speedPercent - first.speedPercent
        || first.username.localeCompare(second.username));
    if (this.elements.simulatedVotingInput.checked) {
      let testViewerNumber = 1;
      while (ranked.length < 4) {
        const username = `Test Viewer ${testViewerNumber++}`;
        if (ranked.some((voter) => voter.username === username)) continue;
        ranked.push({
          username,
          avatarUrl: '',
          votes: 1,
          speedPercent: 0,
          favoriteCountry: this.countries[(testViewerNumber - 2) % this.countries.length]
        });
      }
    }
    return ranked;
  }

  getTopSpeedContributorsLastTenMinutes(now = Date.now()) {
    const cutoff = now - TOP_VOTER_WINDOW_MS;
    const contributors = new Map();
    for (const activity of this.speedBoostActivity) {
      if (activity.at < cutoff) continue;
      let contributor = contributors.get(activity.voterKey);
      if (!contributor) {
        contributor = {
          voterKey: activity.voterKey,
          username: activity.username,
          avatarUrl: '',
          boostCount: 0,
          boostPercent: 0,
          countryBoosts: new Map(),
          lastBoostAt: activity.at
        };
        contributors.set(activity.voterKey, contributor);
      }
      contributor.username = activity.username;
      if (activity.avatarUrl) contributor.avatarUrl = activity.avatarUrl;
      contributor.boostCount += 1;
      contributor.boostPercent += activity.boostPercent;
      contributor.lastBoostAt = Math.max(contributor.lastBoostAt, activity.at);
      const countryStats = contributor.countryBoosts.get(activity.country.code) || {
        country: activity.country,
        boostCount: 0,
        lastBoostAt: 0
      };
      countryStats.boostCount += 1;
      countryStats.lastBoostAt = Math.max(countryStats.lastBoostAt, activity.at);
      contributor.countryBoosts.set(activity.country.code, countryStats);
    }
    return [...contributors.values()]
      .map((contributor) => ({
        ...contributor,
        country: [...contributor.countryBoosts.values()].sort((first, second) =>
          second.boostCount - first.boostCount || second.lastBoostAt - first.lastBoostAt
        )[0].country
      }))
      .sort((first, second) => second.boostPercent - first.boostPercent
        || second.lastBoostAt - first.lastBoostAt
        || first.username.localeCompare(second.username));
  }

  renderLastTenVoters() {
    const voters = this.getTopVotersLastTenMinutes();
    const list = document.createDocumentFragment();
    const visibleVoters = Math.min(voters.length, MAX_TOP_VOTERS);
    const totalVotes = voters.reduce((total, voter) => total + voter.votes, 0);
    this.elements.championAnnouncement.dataset.topVoterTier = visibleVoters === 1
      ? 'solo'
      : visibleVoters <= 3
        ? 'pair'
        : visibleVoters <= 6
          ? 'group'
          : 'compact';
    this.elements.lastTenVoterTotal.textContent =
      `${voters.length} ${voters.length === 1 ? 'VOTER' : 'VOTERS'} · ${totalVotes} VOTES`;
    this.elements.lastTenVoterEmpty.hidden = voters.length > 0;
    this.elements.lastTenVoterEmpty.textContent = voters.length
      ? ''
      : 'NO VOTES IN THE LAST 10 MINUTES';
    for (const [index, voter] of voters.slice(0, MAX_TOP_VOTERS).entries()) {
      const row = makeElement('li', 'last-ten-voter');
      row.addEventListener('animationstart', (event) => {
        if (event.animationName === 'top-voter-surprise') this.onVoterReveal(voter);
      }, { once: true });
      row.setAttribute(
        'aria-label',
        `Rank ${index + 1}: @${voter.username}, ${voter.votes} votes, `
          + `gave +${voter.speedPercent}% speed, `
          + `most votes for ${voter.favoriteCountry.name}`
      );
      const rank = makeElement('span', 'last-ten-voter-rank', `#${index + 1}`);
      rank.dataset.rank = String(index + 1);
      const initial = (voter.username[0] || '•').toUpperCase();
      const avatar = makeElement('span', 'last-ten-voter-avatar', initial);
      avatar.setAttribute('aria-hidden', 'true');
      if (voter.avatarUrl) {
        const image = makeElement('img', 'last-ten-voter-avatar-image');
        image.src = voter.avatarUrl;
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => {
          image.remove();
          avatar.textContent = initial;
        }, { once: true });
        avatar.textContent = '';
        avatar.append(image);
      }
      const copy = makeElement('span', 'last-ten-voter-copy');
      copy.append(
        makeElement('span', 'last-ten-voter-name', `@${voter.username}`),
        makeElement(
          'strong',
          'last-ten-voter-stats',
          `${voter.votes} ${voter.votes === 1 ? 'VOTE' : 'VOTES'}  ·  +${voter.speedPercent}% SPEED`
        )
      );
      const country = makeElement('span', 'last-ten-voter-country');
      country.append(
        makeFlagImage(voter.favoriteCountry, 'last-ten-voter-flag'),
        makeElement('span', 'last-ten-voter-country-name', voter.favoriteCountry.name)
      );
      row.append(rank, avatar, copy, country);
      list.append(row);
    }
    this.elements.lastTenVoterList.replaceChildren(list);
    const moreVoters = voters.length - visibleVoters;
    this.elements.lastTenVoterMore.hidden = moreVoters <= 0;
    this.elements.lastTenVoterMore.textContent = moreVoters > 0
      ? `+ ${moreVoters} MORE ${moreVoters === 1 ? 'VOTER' : 'VOTERS'}`
      : '';
    return visibleVoters;
  }

  castSimulatedVote(countryCode, username) {
    if (!this.elements.simulatedVotingInput.checked) {
      this.setChatStatus(this.chatState, 'Enable simulated voting mode before adding test votes.');
      return false;
    }
    const country = this.countries.find((candidate) =>
      candidate.code === (countryCode || this.elements.simulatedCountryInput.value)
    );
    if (!country) {
      this.setChatStatus('error', 'Choose a valid country for the simulated vote.');
      return false;
    }
    this.simulatedMessageCounter += 1;
    return this.receiveMessage({
      id: `simulated-${Date.now()}-${this.simulatedMessageCounter}`,
      text: country.name,
      username: username || this.elements.simulatedUsernameInput.value.trim() || 'TestViewer',
      source: 'simulated'
    });
  }

  simulateSpeedBoost() {
    if (!this.elements.simulatedVotingInput.checked) {
      this.setChatStatus(this.chatState, 'Enable simulated voting mode before testing a speed boost.');
      return false;
    }
    if (!['regular', 'grand-final'].includes(this.phase)) {
      this.setChatStatus('error', 'Start a battle before testing a speed boost.');
      return false;
    }
    if (!this.activeParticipants.length) {
      this.setChatStatus('error', 'There are no active countries to boost.');
      return false;
    }

    const baseName = this.elements.simulatedUsernameInput.value.trim() || 'TestViewer';
    let username = baseName.slice(0, 32);
    let suffix = 1;
    while (this.speedBoostedVoters.has(`name:${username.toLowerCase()}`)) {
      const ending = ` ${suffix++}`;
      username = `${baseName.slice(0, 32 - ending.length)}${ending}`;
    }

    const selectedCountry = this.activeParticipants.find(
      (country) => country.code === this.elements.simulatedCountryInput.value
    );
    const candidates = selectedCountry
      ? [selectedCountry, ...this.activeParticipants.filter((country) => country !== selectedCountry)]
      : this.activeParticipants;
    for (const country of candidates) {
      if (!this.castSimulatedVote(country.code, username)) return false;
      this.simulatedMessageCounter += 1;
      if (this.receiveMessage({
        id: `test-speed-${Date.now()}-${this.simulatedMessageCounter}`,
        text: 'speed',
        username,
        source: 'simulated'
      })) {
        this.elements.simulatedUsernameInput.value = username;
        this.elements.simulatedCountryInput.value = country.code;
        return true;
      }
    }

    this.setChatStatus('error', 'No active country ball could receive the test speed boost.');
    return false;
  }

  clearVotes() {
    this.votes.clear();
    this.votersByCountry.clear();
    this.speedBoostedVoters.clear();
    this.roundSpeedBoosts = [];
    this.lastSpeedBoostAnnouncement = '';
    this.speedBoostPromptVisible = true;
    this.nextSpeedBoostAnnouncementAt = 0;
    this.elements.speedBoostAnnouncement.textContent = SPEED_BOOST_PROMPT;
    this.elements.speedBoostAnnouncement.classList.remove('speed-boost-message-visible');
    this.voteTotal = 0;
    this.currentVoteLeaderCode = null;
    this.voteSpotlightCountry = null;
    this.voteSpotlightVotes = 0;
    this.voteSpotlightUntil = 0;
    this.renderVotePanel();
  }

  start() {
    if (this.started || !this.enabled) return;
    this.started = true;
    this.youtubeChat.setVotingEnabled?.(true);
    this.youtubeChat.resume();
    this.startTournament(performance.now());
  }

  startTournament(now) {
    this.tournamentNumber += 1;
    this.tournamentFinished = false;
    this.tournamentStartedAt = now;
    this.tournamentEndsAt = now + this.durationMinutes * 60_000;
    this.nextActionAt = 0;
    this.roundWins = new Map(this.countries.map((country) => [country.code, 0]));
    this.finalists = [];
    this.elements.championAnnouncement.classList.add('hidden');
    this.persistTournamentNumber();
    this.startBattle(
      chooseRegularCountries(this.countries, this.votes, REGULAR_COUNTRY_COUNT),
      'regular'
    );
  }

  startBattle(participants, type) {
    this.elements.championAnnouncement.classList.add('hidden');
    this.elements.championAnnouncement.dataset.stage = 'hidden';
    this.announcementStage = null;
    this.announcementCountry = null;
    this.announcementVotersAt = 0;
    this.announcementHoldAt = 0;
    this.announcementIsChampion = false;
    this.announcementNextLabel = '';
    this.activeParticipants = participants;
    this.battleVotersByCountry = new Map(
      participants.map((country) => [
        country.code,
        new Map(
          [...(this.votersByCountry.get(country.code)?.entries() || [])]
            .map(([voterKey, voter]) => [voterKey, { ...voter }])
        )
      ])
    );
    this.battleType = type;
    this.phase = 'intro';
    this.activeBattleId += 1;
    this.resolvedBattleId = -1;
    this.nextActionAt = 0;
    this.clearVotes();
    this.votedCountryByVoter.clear();
    this.renderAll();
    const battleId = this.activeBattleId;
    const finishBattleStart = () => {
      if (this.activeBattleId !== battleId || this.phase !== 'intro') return;
      this.phase = type === 'grand-final' ? 'grand-final' : 'regular';
      this.applyPendingSpeedBoosts(battleId);
      this.renderAll();
    };
    const skipIntro = (error) => {
      if (this.activeBattleId !== battleId || this.phase !== 'intro') return;
      console.error('Could not animate the selected countries into the arena; starting without the transition.', error);
      let fallback;
      try {
        fallback = this.startArenaBattle(participants, { skipIntro: true, type });
      } catch (fallbackError) {
        console.error('Could not start the arena after the intro animation failed.', fallbackError);
        this.phase = 'intro-error';
        return;
      }
      if (fallback && typeof fallback.then === 'function') {
        Promise.resolve(fallback).then(finishBattleStart).catch((fallbackError) => {
          console.error('Could not start the arena after the intro animation failed.', fallbackError);
          if (this.activeBattleId === battleId) {
            this.phase = 'intro-error';
          }
        });
      } else {
        finishBattleStart();
      }
    };
    try {
      const intro = this.startArenaBattle(participants, { type });
      if (intro && typeof intro.then === 'function') {
        Promise.resolve(intro).then(finishBattleStart).catch(skipIntro);
      } else {
        finishBattleStart();
      }
    } catch (error) {
      skipIntro(error);
    }
  }

  handleWinner(ball) {
    if (!this.battleType || this.resolvedBattleId === this.activeBattleId) return false;
    const now = performance.now();
    if (!ball) {
      this.resolvedBattleId = this.activeBattleId;
      if (this.battleType === 'grand-final') {
        this.phase = 'final-intermission';
        this.nextActionAt = now + 1800;
      } else if (this.phase === 'waiting-final' || now >= this.tournamentEndsAt) {
        this.beginGrandFinal(now);
      } else {
        this.phase = 'intermission';
        this.speedBoostedVoters.clear();
        this.nextActionAt = now + 1800;
      }
      return true;
    }
    const winner = this.countries.find((country) => country.code === ball.code);
    if (!winner || !this.activeParticipants.some((participant) => participant.code === winner.code)) {
      console.error(`String Arena returned a winner that did not participate in the active battle: ${ball.code}.`);
      return false;
    }
    this.resolvedBattleId = this.activeBattleId;
    this.lastWinner = winner;
    this.renderWinner(winner);

    if (this.battleType === 'grand-final') {
      this.finishTournament(winner, now);
      return true;
    }

    this.roundWins.set(winner.code, (this.roundWins.get(winner.code) || 0) + 1);
    this.renderLeaderboard();
    if (this.phase === 'waiting-final' || now >= this.tournamentEndsAt) {
      this.nextActionAt = now + (this.showAnnouncements !== false ? WINNER_ANNOUNCEMENT_MS : 1800);
      this.showWinnerAnnouncement(winner, {
        nextLabel: `GRAND FINAL STARTS IN ${WINNER_VOTER_DISPLAY_MS / 1000} SECONDS`
      });
      this.beginGrandFinal(now, this.showAnnouncements !== false ? WINNER_ANNOUNCEMENT_MS : 1800);
    } else {
      this.phase = 'intermission';
      this.speedBoostedVoters.clear();
      this.nextActionAt = now + (this.showAnnouncements !== false ? WINNER_ANNOUNCEMENT_MS : 1800);
      this.showWinnerAnnouncement(winner, {
        nextLabel: `NEXT ROUND STARTS IN ${WINNER_VOTER_DISPLAY_MS / 1000} SECONDS`
      });
    }
    return true;
  }

  beginGrandFinal(now, intermissionMs = 1800) {
    if (['final-intermission', 'grand-final', 'champion'].includes(this.phase)) return;
    this.clearVotes();
    this.finalists = chooseGrandFinalCountries(
      this.countries,
      this.roundWins,
      this.grandFinalCount
    );
    if (!this.finalists.length) {
      this.pendingSpeedBoosts.clear();
      this.phase = 'champion';
      this.nextActionAt = now + (this.showAnnouncements !== false ? 5000 : 0);
      return;
    }
    this.phase = 'final-intermission';
    this.nextActionAt = now + intermissionMs;
    this.renderCountdown(now);
  }

  finishTournament(winner, now) {
    this.champion = winner;
    this.tournamentFinished = true;
    this.pendingSpeedBoosts.clear();
    try {
      localStorage.setItem(CHAMPION_KEY, JSON.stringify({
        code: winner.code,
        name: winner.name
      }));
    } catch (error) {
      console.error('Could not save the tournament champion.', error);
    }
    this.phase = 'champion';
    if (this.showAnnouncements !== false) this.showWinnerAnnouncement(winner, { champion: true, now });
    else this.nextActionAt = now;
    this.renderChampion();
    this.renderCountdown(now);
  }

  setShowAnnouncements(enabled, now = performance.now()) {
    if (this.showAnnouncements === enabled) return;
    this.showAnnouncements = enabled;
    if (enabled) {
      this.elements.speedBoostAnnouncement.hidden = false;
      this.renderSpeedBoostAnnouncement(this.lastSpeedBoostAnnouncement || SPEED_BOOST_PROMPT);
      return;
    }

    const hadAnnouncement = Boolean(this.announcementStage);
    this.elements.championAnnouncement.classList.add('hidden');
    this.elements.championAnnouncement.dataset.stage = 'hidden';
    this.elements.championRestartLabel.textContent = '';
    this.announcementStage = null;
    this.announcementCountry = null;
    this.announcementVotersAt = 0;
    this.announcementHoldAt = 0;
    this.announcementIsChampion = false;
    this.elements.speedBoostAnnouncement.hidden = true;
    this.elements.speedBoostAnnouncement.classList.remove('speed-boost-message-visible');

    if (hadAnnouncement && ['intermission', 'final-intermission', 'champion'].includes(this.phase)) {
      this.nextActionAt = now;
    }

    if (this.phase === 'intro') {
      let intro;
      try {
        intro = this.startArenaBattle(this.activeParticipants, {
          skipIntro: true,
          type: this.battleType
        });
      } catch (error) {
        console.error('Could not skip the country entry announcement; starting the arena failed.', error);
        this.phase = 'intro-error';
        return;
      }
      const finishBattleStart = () => {
        if (this.phase !== 'intro') return;
        this.phase = this.battleType === 'grand-final' ? 'grand-final' : 'regular';
        this.applyPendingSpeedBoosts(this.activeBattleId);
        this.renderAll();
      };
      if (intro && typeof intro.then === 'function') {
        Promise.resolve(intro).then(finishBattleStart).catch((error) => {
          console.error('Could not skip the country entry announcement; starting the arena failed.', error);
          if (this.phase === 'intro') this.phase = 'intro-error';
        });
      } else {
        finishBattleStart();
      }
    }
  }

  showWinnerAnnouncement(winner, {
    champion = false,
    nextLabel = '',
    now = performance.now()
  } = {}) {
    if (this.showAnnouncements === false) {
      this.elements.championAnnouncement.classList.add('hidden');
      this.elements.championAnnouncement.dataset.stage = 'hidden';
      if (champion) this.nextActionAt = now;
      return;
    }

    const votersByName = new Map();
    for (const voter of this.battleVotersByCountry.get(winner.code)?.values() || []) {
      const usernameKey = String(voter.username || '').trim().toLowerCase();
      if (!usernameKey) continue;
      const existing = votersByName.get(usernameKey);
      if (existing) {
        existing.votes += voter.votes;
        if (voter.avatarUrl) existing.avatarUrl = voter.avatarUrl;
      } else {
        votersByName.set(usernameKey, { ...voter });
      }
    }
    const voters = [...votersByName.values()];
    if (this.elements.simulatedVotingInput.checked) {
      const voterNames = new Set(voters.map((voter) => voter.username.toLowerCase()));
      let testViewerNumber = 1;
      while (voters.length < 4) {
        const username = `Test Viewer ${testViewerNumber++}`;
        if (voterNames.has(username.toLowerCase())) continue;
        voterNames.add(username.toLowerCase());
        voters.push({ username, avatarUrl: '', votes: 1 });
      }
    }
    voters.sort((first, second) => second.votes - first.votes
      || first.username.localeCompare(second.username));
    this.elements.championAnnouncement.dataset.voterCount = String(voters.length);
    this.elements.championAnnouncementLabel.textContent = champion
      ? 'TOURNAMENT CHAMPION'
      : 'COUNTRY WINS!';
    this.elements.championAnnouncementFlag.src = getFlagUrl(winner.code);
    this.elements.championAnnouncementFlag.alt = `${winner.name} flag`;
    this.elements.championAnnouncementName.textContent = winner.name;
    this.elements.championVoterCount.textContent = voters.length
      ? `VOTED BY ${voters.length} ${voters.length === 1 ? 'PERSON' : 'PEOPLE'}`
      : 'NO VOTERS';
    const voterRows = document.createDocumentFragment();
    for (const voter of voters.slice(0, 4)) {
      const singleVoter = voters.length === 1;
      const row = makeElement(
        'li',
        singleVoter ? 'winner-voter winner-voter-featured' : 'winner-voter'
      );
      row.addEventListener('animationstart', (event) => {
        if (this.showAnnouncements !== false && event.animationName === 'winner-voter-surprise') {
          this.onVoterReveal(voter);
        }
      }, { once: true });
      row.setAttribute(
        'aria-label',
        `@${voter.username}, ${voter.votes} ${voter.votes === 1 ? 'comment' : 'comments'}`
      );
      const initial = (voter.username[0] || '•').toUpperCase();
      const avatar = makeElement('span', 'winner-voter-avatar', initial);
      avatar.setAttribute('aria-hidden', 'true');
      if (voter.avatarUrl) {
        const image = makeElement('img', 'winner-voter-avatar-image');
        image.src = voter.avatarUrl;
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => {
          image.remove();
          avatar.textContent = initial;
        }, { once: true });
        avatar.textContent = '';
        avatar.append(image);
      }
      const copy = makeElement('span', 'winner-voter-copy');
      copy.append(
        makeElement('span', 'winner-voter-name', `@${voter.username}`),
        makeElement(
          'strong',
          'winner-voter-votes',
          `${voter.votes} ${voter.votes === 1 ? 'COMMENT' : 'COMMENTS'}`
        )
      );
      row.append(avatar, copy);
      if (singleVoter) {
        const country = makeElement('span', 'winner-voter-country');
        country.append(
          makeFlagImage(winner, 'winner-voter-country-flag'),
          makeElement('span', 'winner-voter-country-name', winner.name)
        );
        row.append(country);
      }
      voterRows.append(row);
    }
    this.elements.championVoters.replaceChildren(voterRows);
    const moreVoters = voters.length - 4;
    this.elements.championVoterMore.hidden = moreVoters <= 0;
    this.elements.championVoterMore.textContent = moreVoters > 0
      ? `+ ${moreVoters} MORE ${moreVoters === 1 ? 'VOTER' : 'VOTERS'}`
      : '';
    this.announcementNextLabel = champion
      ? `NEXT TOURNAMENT IN ${WINNER_VOTER_DISPLAY_MS / 1000} SECONDS`
      : nextLabel;
    this.elements.championRestartLabel.textContent = '';
    this.announcementStage = 'flag';
    this.announcementCountry = winner;
    this.announcementIsChampion = champion;
    this.announcementHoldAt = 0;
    if (champion) {
      const visibleVoters = this.renderLastTenVoters();
      const revealDuration = visibleVoters > 0
        ? (visibleVoters - 1) * TOP_VOTER_REVEAL_INTERVAL_MS + TOP_VOTER_REVEAL_DURATION_MS
        : 0;
      this.announcementVotersAt = now + WINNER_FLAG_REVEAL_MS;
      this.announcementHoldAt =
        this.announcementVotersAt + revealDuration + WINNER_VOTER_DISPLAY_MS;
      this.nextActionAt = this.announcementHoldAt + SPEED_KING_DURATION_MS;
    } else {
      this.announcementVotersAt = this.nextActionAt - WINNER_VOTER_DISPLAY_MS;
    }
    this.elements.championAnnouncement.dataset.stage = this.announcementStage;
    this.elements.championAnnouncement.classList.remove('hidden');
    this.onAnnouncementStage('flag', winner);
  }

  updateWinnerAnnouncement(now) {
    if (this.showAnnouncements === false) return;
    if (this.announcementStage === 'top-voters') {
      if (now >= this.announcementHoldAt) {
        const speedKing = this.getTopSpeedContributorsLastTenMinutes()[0] || null;
        if (!speedKing) {
          this.announcementStage = null;
          this.announcementCountry = null;
          this.nextActionAt = now;
          this.elements.championAnnouncement.dataset.stage = 'hidden';
          this.elements.championAnnouncement.classList.add('hidden');
          this.elements.championRestartLabel.textContent = '';
          return;
        }
        this.renderSpeedKingAnnouncement(speedKing);
        this.announcementStage = 'speed-king';
        this.elements.championAnnouncement.dataset.stage = this.announcementStage;
        this.elements.championRestartLabel.textContent =
          `NEXT TOURNAMENT IN ${SPEED_KING_DURATION_MS / 1000} SECONDS`;
        this.onAnnouncementStage(this.announcementStage, this.announcementCountry);
      }
      return;
    }
    if (this.announcementStage !== 'flag' || now < this.announcementVotersAt) return;
    this.announcementStage = this.announcementIsChampion ? 'top-voters' : 'voters';
    this.elements.championAnnouncement.dataset.stage = this.announcementStage;
    this.elements.championRestartLabel.textContent = this.announcementIsChampion
      ? 'REVEALING TOP VOTERS'
      : this.announcementNextLabel;
    this.onAnnouncementStage(this.announcementStage, this.announcementCountry);
  }

  showSpeedBoostAnnouncement(boost) {
    this.lastSpeedBoostAnnouncement =
      `@${boost.username}  +${boost.boostPercent}% SPEED · ${boost.country.name.toUpperCase()}`;
    this.speedBoostPromptVisible = false;
    this.nextSpeedBoostAnnouncementAt = performance.now() + SPEED_BOOST_ANNOUNCEMENT_INTERVAL_MS;
    if (this.showAnnouncements !== false) this.renderSpeedBoostAnnouncement(this.lastSpeedBoostAnnouncement);
  }

  updateSpeedBoostAnnouncement(now) {
    if (this.showAnnouncements === false
      || !this.lastSpeedBoostAnnouncement
      || now < this.nextSpeedBoostAnnouncementAt) return;

    this.speedBoostPromptVisible = !this.speedBoostPromptVisible;
    this.nextSpeedBoostAnnouncementAt = now + SPEED_BOOST_ANNOUNCEMENT_INTERVAL_MS;
    this.renderSpeedBoostAnnouncement(this.speedBoostPromptVisible
      ? SPEED_BOOST_PROMPT
      : this.lastSpeedBoostAnnouncement);
  }

  renderSpeedBoostAnnouncement(text) {
    const announcement = this.elements.speedBoostAnnouncement;
    announcement.textContent = text;
    announcement.classList.remove('speed-boost-message-visible');
    void announcement.offsetWidth;
    announcement.classList.add('speed-boost-message-visible');
  }

  renderSpeedKingAnnouncement(speedKing) {
    const avatar = this.elements.speedKingAvatar;
    const initial = speedKing ? (speedKing.username[0] || '?').toUpperCase() : '?';
    avatar.replaceChildren();
    avatar.textContent = initial;
    this.elements.speedKingUsername.textContent = speedKing
      ? `@${speedKing.username}`
      : 'NO SPEED BOOSTS YET';
    this.elements.speedKingCount.textContent = speedKing
      ? `${speedKing.boostCount} ${speedKing.boostCount === 1 ? 'SPEED' : 'SPEEDS'}`
      : '0 SPEEDS';
    this.elements.speedKingPower.textContent = speedKing
      ? `GIVEN: +${speedKing.boostPercent}% BOOST POWER`
      : 'NO BOOST POWER GIVEN';
    this.elements.speedKingBoosted.hidden = !speedKing;
    if (!speedKing) {
      this.elements.speedKingCountry.textContent = '';
      this.elements.speedKingCountryFlag.removeAttribute('src');
      return;
    }

    if (speedKing.avatarUrl) {
      const image = makeElement('img', 'speed-king-avatar-image');
      image.src = speedKing.avatarUrl;
      image.alt = '';
      image.referrerPolicy = 'no-referrer';
      image.addEventListener('error', () => {
        avatar.replaceChildren();
        avatar.textContent = initial;
      }, { once: true });
      avatar.textContent = '';
      avatar.append(image);
    }
    this.elements.speedKingCountry.textContent = speedKing.country.name;
    this.elements.speedKingCountryFlag.src = getFlagUrl(speedKing.country.code);
    this.elements.speedKingCountryFlag.alt = `${speedKing.country.name} flag`;
  }

  tick(now = performance.now()) {
    this.updateSpeedBoostAnnouncement(now);
    this.updateWinnerAnnouncement(now);
    if (this.voteSpotlightCountry && now >= this.voteSpotlightUntil) {
      this.voteSpotlightCountry = null;
      this.voteSpotlightUntil = 0;
      this.renderChampion(now);
    }
    if (!this.started || !this.enabled) return;
    this.updateSimulatedVoting(now);
    if (['regular', 'grand-final'].includes(this.phase)) {
      this.applyPendingSpeedBoosts(this.activeBattleId);
    }
    if (this.phase === 'regular' && now >= this.tournamentEndsAt) {
      this.phase = 'waiting-final';
    }
    if (this.phase === 'intermission') {
      if (now >= this.tournamentEndsAt) {
        this.beginGrandFinal(now);
      } else if (now >= this.nextActionAt) {
        this.startBattle(
          chooseRegularCountries(this.countries, this.votes, REGULAR_COUNTRY_COUNT),
          'regular'
        );
      }
    } else if (this.phase === 'final-intermission' && now >= this.nextActionAt) {
      this.startBattle(this.finalists, 'grand-final');
    } else if (this.phase === 'champion' && now >= this.nextActionAt) {
      if (this.announcementStage === 'speed-king') {
        this.onAnnouncementStage('speed-king-dismiss', this.announcementCountry);
      }
      this.startTournament(now);
    }
    this.renderCountdown(now);
  }

  updateSimulatedVoting(now) {
    const enabled = this.elements.simulatedVotingInput.checked;
    if (enabled !== this.simulatedFeedEnabled) {
      this.simulatedFeedEnabled = enabled;
      this.simulatedFeedRunning = enabled;
      this.simulatedFeedVoteCount = 0;
      this.nextSimulatedVoteAt = enabled ? now : 0;
    }
    if (!this.simulatedFeedRunning || now < this.nextSimulatedVoteAt) return;

    const voteIndex = this.simulatedFeedVoteCount % SIMULATED_FEED_COUNTRY_CYCLE;
    const username = SIMULATED_VOTER_NAMES[voteIndex % SIMULATED_VOTER_NAMES.length];
    const shouldSimulateSpeedBoost = this.simulatedFeedVoteCount % SIMULATED_SPEED_BOOST_INTERVAL === 0
      && ['regular', 'grand-final'].includes(this.phase)
      && this.activeParticipants.length > 0;
    const country = shouldSimulateSpeedBoost
      ? this.activeParticipants[voteIndex % this.activeParticipants.length]
      : getSimulatedFeedCountry(this.countries, voteIndex);
    this.nextSimulatedVoteAt = now + SIMULATED_FEED_INTERVAL_MS;
    if (!this.castSimulatedVote(country.code, username)) return;

    if (shouldSimulateSpeedBoost) {
      const sendSpeedCommand = () => {
        this.simulatedMessageCounter += 1;
        return this.receiveMessage({
          id: `simulated-speed-${Date.now()}-${this.simulatedMessageCounter}`,
          text: 'speed',
          username,
          source: 'simulated'
        });
      };
      if (!sendSpeedCommand() && !this.speedBoostedVoters.has(`name:${username.toLowerCase()}`)) {
        const targetIndex = this.activeParticipants.findIndex(
          (participant) => participant.code === country.code
        );
        for (let offset = 1; offset < this.activeParticipants.length; offset += 1) {
          const fallback = this.activeParticipants[
            (targetIndex + offset) % this.activeParticipants.length
          ];
          if (!this.castSimulatedVote(fallback.code, username)) continue;
          if (sendSpeedCommand()) break;
        }
      }
    }
    this.simulatedFeedVoteCount += 1;
  }

  restartCurrentBattle() {
    if (!this.activeParticipants.length || !this.battleType
      || ['intermission', 'final-intermission', 'champion'].includes(this.phase)) return;
    if (this.battleType === 'regular' && performance.now() >= this.tournamentEndsAt) {
      this.phase = 'waiting-final';
    }
    this.startBattle(this.activeParticipants, this.battleType);
  }

  persistTournamentNumber() {
    try {
      localStorage.setItem(TOURNAMENT_NUMBER_KEY, String(this.tournamentNumber));
    } catch (error) {
      console.error('Could not persist the tournament number.', error);
    }
  }

  renderAll() {
    this.elements.tournamentNumber.textContent = String(this.tournamentNumber).padStart(3, '0');
    this.renderChatMode();
    this.renderVotePanel();
    this.renderWinner(this.lastWinner || null);
    this.renderLeaderboard();
    this.renderChampion();
    this.renderCountdown(performance.now());
  }

  renderVotePanel() {
    this.elements.voteTotal.textContent = `${this.voteTotal} ${this.voteTotal === 1 ? 'VOTE' : 'VOTES'}`;
    const recent = document.createDocumentFragment();
    for (const vote of this.recentVotes) {
      const row = makeElement('li', 'recent-vote-row');
      const initial = (vote.username[0] || '•').toUpperCase();
      const avatar = makeElement('span', 'voter-avatar', initial);
      avatar.setAttribute('aria-hidden', 'true');
      if (vote.avatarUrl) {
        const image = makeElement('img', 'voter-avatar-image');
        image.src = vote.avatarUrl;
        image.alt = '';
        image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => {
          image.remove();
          avatar.textContent = initial;
        }, { once: true });
        avatar.textContent = '';
        avatar.append(image);
      }
      const flag = makeFlagImage(vote.country, 'tournament-flag recent-vote-flag');
      const username = makeElement('span', 'recent-vote-name', vote.username);
      const count = makeElement('strong', 'recent-vote-count', '+1 Vote');
      row.append(avatar, flag, username, count);
      recent.append(row);
    }
    if (!this.recentVotes.length) {
      recent.append(makeElement('li', 'recent-votes-empty', 'Waiting for votes…'));
    }
    this.elements.recentVoters.replaceChildren(recent);

    const rankings = [...this.countries].sort((first, second) =>
      (this.votes.get(second.code) || 0) - (this.votes.get(first.code) || 0)
      || first.name.localeCompare(second.name)
    ).slice(0, 5);
    this.updateVoteSpotlight(rankings[0]);
    const displayedCountries = this.phase === 'intro' ? this.activeParticipants : rankings;
    this.elements.voteLeaders.dataset.introCount = this.phase === 'intro'
      ? String(displayedCountries.length)
      : '';
    const leaders = document.createDocumentFragment();
    for (const [index, country] of displayedCountries.entries()) {
      const card = makeElement('li', 'vote-leader-card');
      card.dataset.countryCode = country.code;
      card.setAttribute('aria-label', `${country.name}: ${this.votes.get(country.code) || 0} votes`);
      card.append(
        makeFlagImage(country, 'tournament-flag vote-leader-flag'),
        makeElement('strong', 'vote-leader-count', String(this.votes.get(country.code) || 0)),
        makeElement('span', 'vote-leader-label', index === 0 && this.voteTotal > 0 ? 'LEADING' : 'VOTES')
      );
      leaders.append(card);
    }
    this.elements.voteLeaders.replaceChildren(leaders);
    this.renderChampion();
  }

  updateVoteSpotlight(leader) {
    if (!leader || this.voteTotal === 0) {
      this.currentVoteLeaderCode = null;
      this.voteSpotlightCountry = null;
      this.voteSpotlightVotes = 0;
      this.voteSpotlightUntil = 0;
      return;
    }

    const now = performance.now();
    const votes = this.votes.get(leader.code) || 0;
    if (leader.code !== this.currentVoteLeaderCode) {
      this.currentVoteLeaderCode = leader.code;
      this.voteSpotlightCountry = leader;
      this.voteSpotlightVotes = votes;
      this.voteSpotlightUntil = now + TOP_VOTE_SPOTLIGHT_MS;
    } else if (this.voteSpotlightUntil > now) {
      this.voteSpotlightVotes = votes;
    }
  }

  renderWinner(winner) {
    if (!winner) {
      this.elements.previousChampionPanel.dataset.state = 'champion';
      this.elements.previousChampionPanel.setAttribute('aria-label', 'Last round winner');
      this.elements.previousChampionLabel.textContent = 'LAST ROUND WINNER';
      this.elements.topVotedCount.hidden = true;
      this.elements.previousChampionFlag.removeAttribute('src');
      this.elements.previousChampionFlag.alt = '';
      this.elements.previousChampionName.textContent = 'WAITING FOR WINNER';
      return;
    }
    this.elements.previousChampionPanel.dataset.state = 'champion';
    this.elements.previousChampionPanel.setAttribute('aria-label', 'Last round winner');
    this.elements.previousChampionLabel.textContent = 'LAST ROUND WINNER';
    this.elements.topVotedCount.hidden = true;
    this.elements.previousChampionFlag.src = getFlagUrl(winner.code);
    this.elements.previousChampionFlag.alt = `${winner.name} flag`;
    this.elements.previousChampionName.textContent = winner.name;
  }

  renderLeaderboard() {
    const ranked = [...this.countries].sort((first, second) =>
      (this.roundWins.get(second.code) || 0) - (this.roundWins.get(first.code) || 0)
      || first.name.localeCompare(second.name)
    ).slice(0, 5);
    const rows = document.createDocumentFragment();
    for (const [index, country] of ranked.entries()) {
      const row = makeElement('li', 'leaderboard-row');
      row.append(
        makeElement('span', 'leaderboard-rank', `${index + 1}.`),
        makeFlagImage(country, 'tournament-flag leaderboard-flag'),
        makeElement('span', 'leaderboard-country', country.name),
        makeElement('strong', 'leaderboard-wins', `${this.roundWins.get(country.code) || 0} W`)
      );
      rows.append(row);
    }
    this.elements.roundLeaderboard.replaceChildren(rows);
  }

  renderChampion(now = performance.now()) {
    const spotlightActive = Boolean(
      this.voteSpotlightCountry && now < this.voteSpotlightUntil
    );
    this.elements.lastRoundWinnerFlag.removeAttribute('src');
    this.elements.lastRoundWinnerFlag.alt = '';
    this.elements.lastRoundWinnerName.textContent = 'NO CHAMPION YET';
    if (this.champion) {
      this.elements.lastRoundWinnerFlag.src = getFlagUrl(this.champion.code);
      this.elements.lastRoundWinnerFlag.alt = `${this.champion.name} flag`;
      this.elements.lastRoundWinnerName.textContent = this.champion.name;
    }

    if (spotlightActive) {
      const spotlightCountry = this.voteSpotlightCountry;
      this.elements.previousChampionPanel.dataset.state = 'spotlight';
      this.elements.previousChampionPanel.setAttribute('aria-label', 'Top voted country');
      this.elements.previousChampionLabel.textContent = 'TOP VOTED COUNTRY';
      this.elements.topVotedCount.textContent =
        `${this.voteSpotlightVotes} ${this.voteSpotlightVotes === 1 ? 'VOTE' : 'VOTES'}`;
      this.elements.topVotedCount.hidden = false;
      if (spotlightCountry) {
        this.elements.previousChampionFlag.src = getFlagUrl(spotlightCountry.code);
        this.elements.previousChampionFlag.alt = `${spotlightCountry.name} flag`;
        this.elements.previousChampionName.textContent = spotlightCountry.name;
      }
    } else {
      this.elements.previousChampionPanel.dataset.state = 'champion';
      this.elements.previousChampionPanel.setAttribute('aria-label', 'Last round winner');
      this.elements.previousChampionLabel.textContent = 'LAST ROUND WINNER';
      this.elements.topVotedCount.hidden = true;
      this.renderWinner(this.lastWinner || null);
    }
  }

  renderCountdown(now) {
    const isChampionDelay = this.phase === 'champion';
    const remaining = isChampionDelay
      ? Math.max(0, this.nextActionAt - now)
      : Math.max(0, this.tournamentEndsAt - now);
    const total = isChampionDelay ? WINNER_ANNOUNCEMENT_MS : this.durationMinutes * 60_000;
    const minutes = Math.floor(remaining / 60_000);
    const seconds = Math.floor((remaining % 60_000) / 1000);
    const display = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
    const secondKey = `${this.phase}:${display}`;
    if (secondKey !== this.lastRenderedSecond) {
      this.lastRenderedSecond = secondKey;
      this.elements.tournamentCountdown.textContent = display;
      if (this.phase === 'grand-final') {
        this.elements.tournamentCountdownLabel.textContent = 'GRAND FINAL IN PROGRESS';
      } else if (isChampionDelay) {
        this.elements.tournamentCountdownLabel.textContent = 'NEXT TOURNAMENT IN';
        this.elements.tournamentCountdown.textContent = `00:${String(Math.ceil(remaining / 1000)).padStart(2, '0')}`;
      } else if (this.phase === 'waiting-final' || this.phase === 'final-intermission') {
        this.elements.tournamentCountdownLabel.textContent = 'GRAND FINAL AFTER THIS BATTLE';
      } else {
        this.elements.tournamentCountdownLabel.textContent = 'GRAND FINAL IN';
      }
      this.elements.tournamentProgress.style.width = `${Math.max(0, Math.min(1, 1 - remaining / total)) * 100}%`;
    }
  }
}

export function createTournamentController(options) {
  return new TournamentController(options);
}
