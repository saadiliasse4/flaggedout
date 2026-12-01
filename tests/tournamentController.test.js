import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountries, getFlagUrl } from '../src/flags.js';
import { TournamentController } from '../src/tournamentController.js';

class FakeElement {
  constructor() {
    this.value = '';
    this.textContent = '';
    this.checked = false;
    this.disabled = false;
    this.dataset = {};
    this.style = {};
    this.children = [];
    this.attributes = new Map();
    this.classNames = new Set();
    this.listeners = new Map();
    this.classList = {
      add: (name) => this.classNames.add(name),
      remove: (name) => this.classNames.delete(name)
    };
  }

  addEventListener(type, listener, options = {}) {
    const listeners = this.listeners.get(type) || [];
    listeners.push({ listener, once: Boolean(options.once) });
    this.listeners.set(type, listeners);
  }
  dispatchEvent(event) {
    const listeners = this.listeners.get(event.type) || [];
    for (const entry of [...listeners]) {
      entry.listener.call(this, event);
      if (entry.once) listeners.splice(listeners.indexOf(entry), 1);
    }
  }
  append(...children) { this.children.push(...children); }
  closest() { return this; }
  replaceChildren(...children) { this.children = children; }
  setAttribute(name, value) { this.attributes.set(name, value); }
  removeAttribute(name) { this.attributes.delete(name); }
}

function installGlobal(name, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { configurable: true, value });
  return () => {
    if (previous) Object.defineProperty(globalThis, name, previous);
    else delete globalThis[name];
  };
}

test('shows saved Google authorization independently of the live-chat error', () => {
  const authStatus = new FakeElement();
  const controller = {
    elements: {
      youtubeConnectionStatus: new FakeElement(),
      youtubeBackendAuthStatus: authStatus,
      youtubeBackendAdminLink: new FakeElement()
    },
    renderChatMode() {}
  };

  TournamentController.prototype.setChatStatus.call(
    controller,
    'error',
    'YouTube API quota exceeded.',
    'authorized'
  );

  assert.equal(authStatus.dataset.state, 'authorized');
  assert.match(authStatus.textContent, /GOOGLE AUTHORIZED/);
  assert.equal(controller.elements.youtubeBackendAdminLink.textContent, 'CHANGE LIVE CHAT');
  assert.equal(controller.elements.youtubeConnectionStatus.textContent, 'YouTube API quota exceeded.');
});

test('turning announcements off dismisses the active overlay and advances its stage immediately', () => {
  const elements = {
    championAnnouncement: new FakeElement(),
    championRestartLabel: new FakeElement(),
    speedBoostAnnouncement: new FakeElement()
  };
  const controller = {
    showAnnouncements: true,
    announcementStage: 'voters',
    announcementCountry: getCountries()[0],
    announcementVotersAt: 5000,
    announcementHoldAt: 6000,
    announcementIsChampion: false,
    phase: 'intermission',
    nextActionAt: 9000,
    elements
  };

  TournamentController.prototype.setShowAnnouncements.call(controller, false, 2000);

  assert.equal(controller.announcementStage, null);
  assert.equal(controller.announcementCountry, null);
  assert.equal(controller.nextActionAt, 2000);
  assert.equal(elements.championAnnouncement.dataset.stage, 'hidden');
  assert.ok(elements.championAnnouncement.classNames.has('hidden'));
  assert.equal(elements.speedBoostAnnouncement.hidden, true);
});

test('does not render or play a winner announcement when announcements are disabled', () => {
  const announcement = new FakeElement();
  const stages = [];
  const controller = {
    showAnnouncements: false,
    nextActionAt: 9000,
    elements: {
      championAnnouncement: announcement
    },
    onAnnouncementStage: (...args) => stages.push(args)
  };

  TournamentController.prototype.showWinnerAnnouncement.call(
    controller,
    getCountries()[0],
    { champion: true, now: 2000 }
  );

  assert.equal(controller.nextActionAt, 2000);
  assert.equal(announcement.dataset.stage, 'hidden');
  assert.ok(announcement.classNames.has('hidden'));
  assert.deepEqual(stages, []);
});

test('renders Railway gRPC streaming statistics', () => {
  const statistics = {
    connectionMethod: 'gRPC Streaming',
    activeYouTubeWorkers: 1,
    activeGrpcConnections: 1,
    pendingRetryTimers: 0,
    connectionDurationMs: 1200,
    retryCount: 1,
    currentSessionDiagnostics: {
      id: 'session-1',
      totalRequests: 3,
      reconnections: 1,
      messagesReceived: 5,
      retryCount: 1,
      messageDelivery: { grpcMessagesQueued: 5 }
    },
    browserDeliveryDiagnostics: { sseMessagesReceived: 4 },
    previousSessionDiagnostics: { totalRequests: 8, endReason: 'Manual stop' },
    dailyApiQuotaUsage: { estimatedDailyQuotaUsage: 37, dailyQuotaLimit: 10_000 },
    lifetimeStatistics: { totalRequests: 12, reconnections: 2, messagesReceived: 45 }
  };
  const elements = Object.fromEntries([
    'youtubeConnectionStatus', 'youtubeBackendAuthStatus', 'youtubeBackendAdminLink',
    'youtubeApiCurrentSession', 'youtubeApiPreviousSession',
    'youtubeApiDailyQuota', 'youtubeApiLifetimeStatistics'
  ].map((key) => [key, new FakeElement()]));
  const controller = {
    elements,
    youtubeChat: { isRemote: true },
    messageDeliverySessionId: 'old-session',
    messageDeliveryDiagnostics: {
      votesProcessed: 7,
      voteDeliveryLatencyMs: { samples: 1, total: 25, maximum: 25, latest: 25 }
    },
    renderYouTubeApiStatistics: TournamentController.prototype.renderYouTubeApiStatistics,
    renderChatMode() {}
  };

  TournamentController.prototype.setChatStatus.call(
    controller,
    'connected',
    'Connected',
    'authorized',
    statistics
  );

  const currentSession = JSON.parse(elements.youtubeApiCurrentSession.textContent);
  assert.equal(currentSession.connectionMethod, 'gRPC Streaming');
  assert.equal(currentSession.connectionState, 'Connected');
  assert.equal(currentSession.totalRequests, 3);
  assert.equal(currentSession.currentConnectionDurationMs, 1200);
  assert.equal(currentSession.messageDeliveryDiagnostics.backend.grpcMessagesQueued, 5);
  assert.deepEqual(currentSession.messageDeliveryDiagnostics.browser, { sseMessagesReceived: 4 });
  assert.equal(currentSession.messageDeliveryDiagnostics.voteProcessing.votesProcessed, 0);
  assert.equal(JSON.parse(elements.youtubeApiPreviousSession.textContent).endReason, 'Manual stop');
  assert.equal(JSON.parse(elements.youtubeApiDailyQuota.textContent).estimatedDailyQuotaUsage, 37);
  assert.equal(JSON.parse(elements.youtubeApiLifetimeStatistics.textContent).totalRequests, 12);
});

test('processes each eligible YouTube vote once and records delivery rejections', () => {
  const controller = Object.create(TournamentController.prototype);
  controller.messageDeliveryDiagnostics = {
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
  controller.enabled = true;
  controller.phase = 'regular';
  controller.seenMessageIds = new Set();
  controller.countries = getCountries();
  controller.votedCountryByVoter = new Map();
  controller.votes = new Map();
  controller.voteTotal = 0;
  controller.votersByCountry = new Map();
  controller.battleVotersByCountry = new Map();
  controller.activeParticipants = [];
  controller.recentVotes = [];
  controller.announcementStage = null;
  controller.elements = { voteTotal: new FakeElement() };
  controller.scheduleVotePanelRender = () => {};
  controller.recordVoterActivity = () => {};

  const message = {
    id: 'youtube-message-1',
    text: 'Morocco',
    voterId: 'viewer-1',
    receivedAt: new Date(Date.now() - 10).toISOString()
  };
  assert.equal(controller.receiveMessage(message), true);
  assert.equal(controller.receiveMessage(message), false);
  assert.equal(controller.receiveMessage({ id: 'not-a-vote', text: 'hello' }), false);

  assert.equal(controller.voteTotal, 1);
  assert.equal(controller.elements.voteTotal.textContent, '1 VOTE');
  assert.equal(controller.messageDeliveryDiagnostics.votesProcessed, 1);
  assert.equal(controller.messageDeliveryDiagnostics.duplicateMessagesRejected, 1);
  assert.equal(controller.messageDeliveryDiagnostics.messagesRejectedByContent, 1);
  assert.equal(controller.messageDeliveryDiagnostics.voteDeliveryLatencyMs.samples, 1);
});

test('hides empty winner voters and features only a single voter', () => {
  const winner = getCountries().find(({ code }) => code === 'JP');
  const elements = {
    simulatedVotingInput: new FakeElement(),
    championAnnouncement: new FakeElement(),
    championAnnouncementLabel: new FakeElement(),
    championAnnouncementFlag: new FakeElement(),
    championAnnouncementName: new FakeElement(),
    championVoterCount: new FakeElement(),
    championVoters: new FakeElement(),
    championVoterMore: new FakeElement(),
    championRestartLabel: new FakeElement()
  };
  const controller = {
    elements,
    battleVotersByCountry: new Map(),
    nextActionAt: 5000,
    onVoterReveal() {},
    onAnnouncementStage() {}
  };
  const restoreDocument = installGlobal('document', {
    createElement: () => new FakeElement(),
    createDocumentFragment: () => new FakeElement()
  });
  const renderWinner = (voters) => {
    controller.battleVotersByCountry.set(winner.code, new Map(
      voters.map((voter, index) => [`voter-${index}`, voter])
    ));
    TournamentController.prototype.showWinnerAnnouncement.call(controller, winner, { now: 1000 });
    return elements.championVoters.children[0].children;
  };

  try {
    let rows = renderWinner([]);
    assert.equal(elements.championAnnouncement.dataset.voterCount, '0');
    assert.equal(elements.championVoterCount.textContent, 'NO VOTERS');
    assert.equal(rows.length, 0);

    const soloVoter = { username: 'Solo', avatarUrl: 'https://example.com/avatar.png', votes: 1 };
    rows = renderWinner([soloVoter]);
    assert.equal(elements.championAnnouncement.dataset.voterCount, '1');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].className, 'winner-voter winner-voter-featured');
    assert.equal(rows[0].children[0].children[0].src, soloVoter.avatarUrl);
    assert.equal(rows[0].children[1].children[0].textContent, '@Solo');
    assert.equal(rows[0].children[2].children[0].src, getFlagUrl(winner.code));
    assert.equal(rows[0].children[2].children[1].textContent, winner.name);

    rows = renderWinner([
      { username: 'First', avatarUrl: '', votes: 1 },
      { username: 'Second', avatarUrl: '', votes: 1 }
    ]);
    assert.equal(elements.championAnnouncement.dataset.voterCount, '2');
    assert.equal(rows.length, 2);
    assert.ok(rows.every((row) => row.className === 'winner-voter'));

    rows = renderWinner(Array.from({ length: 4 }, (_, index) => ({
      username: `Voter ${index + 1}`,
      avatarUrl: '',
      votes: 1
    })));
    assert.equal(elements.championAnnouncement.dataset.voterCount, '4');
    assert.equal(rows.length, 4);
    assert.ok(rows.every((row) => row.className === 'winner-voter'));
  } finally {
    restoreDocument();
  }
});

test('shows ten recent voters and scales the announcement duration to the reveal sequence', () => {
  const winner = getCountries().find(({ code }) => code === 'JP');
  let voters = Array.from({ length: 12 }, (_, index) => ({
    username: `Recent ${index + 1}`,
    avatarUrl: '',
    votes: 1,
    speedPercent: 0,
    favoriteCountry: winner
  }));
  const elements = {
    championAnnouncement: new FakeElement(),
    lastTenVoterTotal: new FakeElement(),
    lastTenVoterEmpty: new FakeElement(),
    lastTenVoterList: new FakeElement(),
    lastTenVoterMore: new FakeElement(),
    simulatedVotingInput: new FakeElement(),
    championAnnouncementLabel: new FakeElement(),
    championAnnouncementFlag: new FakeElement(),
    championAnnouncementName: new FakeElement(),
    championVoterCount: new FakeElement(),
    championVoters: new FakeElement(),
    championVoterMore: new FakeElement(),
    championRestartLabel: new FakeElement()
  };
  const controller = {
    elements,
    battleVotersByCountry: new Map(),
    getTopVotersLastTenMinutes: () => voters,
    renderLastTenVoters: TournamentController.prototype.renderLastTenVoters,
    onVoterReveal() {},
    onAnnouncementStage() {}
  };
  const restoreDocument = installGlobal('document', {
    createElement: () => new FakeElement(),
    createDocumentFragment: () => new FakeElement()
  });

  try {
    assert.equal(TournamentController.prototype.renderLastTenVoters.call(controller), 10);
    assert.equal(elements.championAnnouncement.dataset.topVoterTier, 'compact');
    let rows = elements.lastTenVoterList.children[0].children;
    assert.equal(rows.length, 10);
    assert.equal(rows[9].children[0].textContent, '#10');
    assert.equal(elements.lastTenVoterMore.textContent, '+ 2 MORE VOTERS');

    voters = voters.slice(0, 2);
    TournamentController.prototype.renderLastTenVoters.call(controller);
    assert.equal(elements.championAnnouncement.dataset.topVoterTier, 'pair');
    voters = voters.slice(0, 1);
    TournamentController.prototype.renderLastTenVoters.call(controller);
    assert.equal(elements.championAnnouncement.dataset.topVoterTier, 'solo');

    voters = [];
    TournamentController.prototype.showWinnerAnnouncement.call(controller, winner, {
      champion: true,
      now: 1000
    });
    assert.equal(
      controller.announcementHoldAt - controller.announcementVotersAt,
      4000
    );

    voters = Array.from({ length: 12 }, (_, index) => ({
      username: `Recent ${index + 1}`,
      avatarUrl: '',
      votes: 1,
      speedPercent: 0,
      favoriteCountry: winner
    }));
    TournamentController.prototype.showWinnerAnnouncement.call(controller, winner, {
      champion: true,
      now: 1000
    });
    assert.equal(
      controller.announcementHoldAt - controller.announcementVotersAt,
      9400
    );
    assert.equal(controller.nextActionAt - controller.announcementVotersAt, 12400);
    assert.equal(controller.nextActionAt - 1000, 14100);
  } finally {
    restoreDocument();
  }
});

test('skips the Speed King stage and resumes immediately when there are no eligible boosts', () => {
  const country = getCountries().find(({ code }) => code === 'JP');
  const announcement = new FakeElement();
  announcement.dataset.stage = 'top-voters';
  announcement.classList.add('top-voters');
  const restartLabel = new FakeElement();
  restartLabel.textContent = 'REVEALING TOP VOTERS';
  let resumedAt = null;
  let votePipelineUpdated = false;
  let announcementStages = 0;
  const controller = {
    announcementStage: 'top-voters',
    announcementHoldAt: 1000,
    announcementCountry: country,
    nextActionAt: 5000,
    phase: 'champion',
    started: true,
    enabled: true,
    voteSpotlightCountry: null,
    speedBoostActivity: [{
      voterKey: 'id:expired',
      username: 'Expired Booster',
      country,
      boostPercent: 10,
      at: Date.now() - 600_001
    }],
    elements: {
      championAnnouncement: announcement,
      championRestartLabel: restartLabel
    },
    getTopSpeedContributorsLastTenMinutes:
      TournamentController.prototype.getTopSpeedContributorsLastTenMinutes,
    updateWinnerAnnouncement: TournamentController.prototype.updateWinnerAnnouncement,
    updateSpeedBoostAnnouncement() {},
    updateSimulatedVoting() { votePipelineUpdated = true; },
    renderCountdown() {},
    startTournament(now) { resumedAt = now; },
    onAnnouncementStage() { announcementStages += 1; }
  };

  TournamentController.prototype.tick.call(controller, 1000);

  assert.equal(announcement.classNames.has('hidden'), true);
  assert.equal(announcement.dataset.stage, 'hidden');
  assert.equal(restartLabel.textContent, '');
  assert.equal(controller.announcementStage, null);
  assert.equal(controller.announcementCountry, null);
  assert.equal(controller.nextActionAt, 1000);
  assert.equal(resumedAt, 1000);
  assert.equal(votePipelineUpdated, true);
  assert.equal(announcementStages, 0);
});

test('applies a queued speed boost when its country enters the next arena', () => {
  const countries = getCountries();
  const country = countries.find(({ code }) => code === 'JP');
  const currentCountry = countries.find(({ code }) => code === 'MA');
  const appliedBoosts = [];
  const announcements = [];
  const controller = {
    phase: 'regular',
    activeBattleId: 4,
    activeParticipants: [currentCountry],
    votedCountryByVoter: new Map([['id:viewer', country]]),
    speedBoostedVoters: new Set(),
    pendingSpeedBoosts: new Map(),
    speedBoostActivity: [],
    roundSpeedBoosts: [],
    onSpeedBoost: (boostCountry, details) => {
      appliedBoosts.push({ country: boostCountry, ...details });
      return true;
    },
    showSpeedBoostAnnouncement: (boost) => announcements.push(boost),
    queueSpeedBoost: TournamentController.prototype.queueSpeedBoost,
    recordSpeedBoost: TournamentController.prototype.recordSpeedBoost,
    applyPendingSpeedBoosts: TournamentController.prototype.applyPendingSpeedBoosts,
    onCountryEnteredArena: TournamentController.prototype.onCountryEnteredArena
  };

  assert.equal(
    TournamentController.prototype.handleSpeedCommand.call(controller, 'id:viewer', 'Viewer'),
    true
  );
  assert.equal(appliedBoosts.length, 0);
  assert.equal(controller.pendingSpeedBoosts.get('id:viewer').battleId, 5);
  assert.equal(
    TournamentController.prototype.handleSpeedCommand.call(controller, 'id:viewer', 'Viewer'),
    false
  );

  controller.phase = 'intro';
  controller.activeBattleId = 5;
  controller.activeParticipants = [country];
  controller.onCountryEnteredArena('JP');

  assert.deepEqual(appliedBoosts, [{
    country,
    voterKey: 'id:viewer',
    username: 'Viewer',
    boostPercent: 10
  }]);
  assert.equal(controller.pendingSpeedBoosts.size, 0);
  assert.equal(announcements[0].country, country);
});

test('renders vote leaders with zero votes and multiple active voting countries', () => {
  const countries = getCountries();
  const elements = {
    voteTotal: new FakeElement(),
    recentVoters: new FakeElement(),
    voteLeaders: new FakeElement()
  };
  const controller = {
    elements,
    countries,
    votes: new Map(),
    voteTotal: 0,
    recentVotes: [],
    phase: 'regular',
    activeParticipants: [],
    updateVoteSpotlight() {},
    renderChampion() {}
  };
  const restoreDocument = installGlobal('document', {
    createElement: () => new FakeElement(),
    createDocumentFragment: () => new FakeElement()
  });
  try {
    TournamentController.prototype.renderVotePanel.call(controller);
    let cards = elements.voteLeaders.children[0].children;
    assert.ok(cards.length > 0);
    assert.ok(cards.every((card) => card.children[2].textContent === 'VOTES'));

    controller.votes = new Map([['MA', 2], ['JP', 1]]);
    controller.voteTotal = 3;
    TournamentController.prototype.renderVotePanel.call(controller);
    cards = elements.voteLeaders.children[0].children;
    assert.equal(cards[0].dataset.countryCode, 'MA');
    assert.equal(cards[0].children[2].textContent, 'LEADING');
    assert.equal(cards[1].dataset.countryCode, 'JP');
    assert.equal(cards[1].children[2].textContent, 'VOTES');
  } finally {
    restoreDocument();
  }
});

test('coalesces repeated vote-panel updates into one animation-frame render', () => {
  const callbacks = [];
  let renderCount = 0;
  const controller = {
    votePanelRenderScheduled: false,
    renderVotePanel() { renderCount += 1; }
  };
  const restoreAnimationFrame = installGlobal('requestAnimationFrame', (callback) => {
    callbacks.push(callback);
  });
  try {
    TournamentController.prototype.scheduleVotePanelRender.call(controller);
    TournamentController.prototype.scheduleVotePanelRender.call(controller);
    TournamentController.prototype.scheduleVotePanelRender.call(controller);

    assert.equal(callbacks.length, 1);
    assert.equal(renderCount, 0);
    callbacks[0]();
    assert.equal(renderCount, 1);
    assert.equal(controller.votePanelRenderScheduled, false);
  } finally {
    restoreAnimationFrame();
  }
});

test('votes carry into the next round, winners qualify, and a champion starts a fresh tournament', async (t) => {
  const ids = [
    'tournament-number', 'tournament-chat-mode',
    'speed-boost-announcement', 'vote-total', 'recent-voters', 'vote-leaders',
    'tournament-countdown-label', 'tournament-countdown', 'tournament-progress',
    'last-round-winner-flag', 'last-round-winner-name', 'round-leaderboard',
    'previous-champion-panel', 'previous-champion-label', 'previous-champion-flag',
    'previous-champion-name', 'top-voted-count', 'champion-announcement',
    'champion-announcement-label', 'champion-announcement-flag', 'champion-announcement-name',
    'champion-voter-count', 'champion-voters', 'champion-voter-more',
    'last-ten-voter-list', 'last-ten-voter-total', 'last-ten-voter-more',
    'last-ten-voter-empty', 'champion-restart-label',
    'speed-king-announcement', 'speed-king-avatar', 'speed-king-username',
    'speed-king-count', 'speed-king-power', 'speed-king-boosted',
    'speed-king-country-flag', 'speed-king-country',
    'tournament-duration-input', 'grand-final-count-input',
    'arena-speed-input', 'arena-speed-value',
    'youtube-client-id-input', 'youtube-video-id-input', 'youtube-connect-button',
    'youtube-disconnect-button', 'youtube-connection-status',
    'simulated-voting-input', 'simulated-country-input', 'simulated-username-input',
    'simulated-vote-button', 'simulated-speed-boost-button',
    'youtube-backend-mode', 'youtube-backend-admin-link', 'youtube-setup-note',
    'youtube-backend-auth-status', 'youtube-api-current-session',
    'youtube-api-previous-session', 'youtube-api-daily-quota',
    'youtube-api-lifetime-statistics'
  ];
  const elements = new Map(ids.map((id) => [id, new FakeElement()]));
  const storage = new Map();
  const restoreDocument = installGlobal('document', {
    getElementById: (id) => elements.get(id) || null,
    createElement: () => new FakeElement(),
    createDocumentFragment: () => new FakeElement()
  });
  const restoreStorage = installGlobal('localStorage', {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, String(value))
  });
  t.after(() => {
    restoreDocument();
    restoreStorage();
  });

  const battles = [];
  const announcementStages = [];
  const speedBoosts = [];
  const arenaSpeedUpdates = [];
  let announcementVoteSounds = 0;
  let voterRevealSounds = 0;
  const controller = new TournamentController({
    countries: getCountries(),
    startBattle: (participants, options) => battles.push({ participants, options }),
    onAnnouncementStage: (stage, country) => {
      announcementStages.push({ stage, countryCode: country.code });
    },
    onVote: () => { announcementVoteSounds += 1; },
    onVoterReveal: () => { voterRevealSounds += 1; },
    onSpeedBoost: (country, details) => {
      speedBoosts.push({ country, details });
      return true;
    },
    onArenaSpeedChange: (speed) => arenaSpeedUpdates.push(speed)
  });
  assert.equal(arenaSpeedUpdates[0], 0.45);
  assert.equal(elements.get('arena-speed-value').textContent, '0.45x');
  elements.get('arena-speed-input').value = '0.7';
  elements.get('arena-speed-input').dispatchEvent({ type: 'input' });
  assert.equal(controller.arenaSpeed, 0.7);
  assert.equal(arenaSpeedUpdates.at(-1), 0.7);
  assert.equal(elements.get('arena-speed-value').textContent, '0.70x');
  assert.equal(JSON.parse(storage.get('flaggedout.tournament.settings.v1')).arenaSpeed, 0.7);
  elements.get('arena-speed-input').value = '2';
  elements.get('arena-speed-input').dispatchEvent({ type: 'input' });
  assert.equal(controller.arenaSpeed, 0.9);
  elements.get('arena-speed-input').value = '0.7';
  elements.get('arena-speed-input').dispatchEvent({ type: 'input' });
  const initialParticipants = [
    ...controller.countries.filter(({ code }) => code === 'JP' || code === 'MA'),
    ...controller.countries.filter(({ code }) => code !== 'JP' && code !== 'MA').slice(0, 3)
  ];
  assert.equal(initialParticipants.length, 5);
  for (const [index, country] of initialParticipants.entries()) {
    controller.votes.set(country.code, 1);
    controller.votersByCountry.set(country.code, new Map([[
      `prebattle-${country.code}`,
      { username: `Prebattle ${index + 1}`, avatarUrl: '', votes: 1 }
    ]]));
  }
  controller.start();

  assert.equal(battles[0].participants.length, 5);
  assert.equal(battles[0].options.type, 'regular');
  assert.deepEqual(
    new Set(controller.activeParticipants.map(({ code }) => code)),
    new Set(initialParticipants.map(({ code }) => code))
  );
  assert.ok(
    [...controller.battleVotersByCountry.get(controller.activeParticipants[0].code).values()]
      .some(({ username }) => username.startsWith('Prebattle '))
  );
  controller.setEnabled(false);
  assert.equal(controller.receiveMessage({ id: 'inactive-vote', text: 'Morocco', username: 'Inactive' }), false);
  assert.equal(controller.receiveMessage({ id: 'inactive-speed', text: 'speed', username: 'Inactive' }), false);
  assert.equal(controller.voteTotal, 0);
  controller.tick(performance.now() + 60_000);
  assert.equal(controller.phase, 'regular');
  controller.setEnabled(true);
  assert.equal(controller.receiveMessage({
    id: 'speed-before-vote', text: 'speed', username: 'Unvoted Viewer'
  }), false);
  assert.equal(speedBoosts.length, 0);
  assert.equal(controller.receiveMessage({ id: 'vote-1', text: 'Morocco', username: 'First' }), true);
  assert.equal(announcementVoteSounds, 0);
  assert.equal(elements.get('vote-total').textContent, '1 VOTE');
  assert.equal(controller.receiveMessage({ id: 'vote-1', text: 'Morocco', username: 'First' }), false);
  assert.equal(controller.messageDeliveryDiagnostics.messagesDeliveredToController, 5);
  assert.equal(controller.messageDeliveryDiagnostics.messagesIgnoredWhileDisabled, 2);
  assert.equal(controller.messageDeliveryDiagnostics.duplicateMessagesRejected, 1);
  assert.equal(controller.messageDeliveryDiagnostics.votesProcessed, 1);
  const avatarUrl = 'https://yt3.googleusercontent.com/viewer-avatar';
  assert.equal(controller.receiveMessage({
    id: 'vote-2', text: 'MA', username: 'Second', avatarUrl
  }), true);
  assert.equal(controller.recentVotes[0].avatarUrl, avatarUrl);
  assert.equal(elements.get('vote-total').textContent, '2 VOTES');
  const recentRow = elements.get('recent-voters').children[0].children[0];
  assert.equal(recentRow.children[0].children[0].src, avatarUrl);
  assert.equal(controller.receiveMessage({
    id: 'vote-3', text: 'Japan', username: 'First'
  }), true);
  assert.equal(controller.receiveMessage({
    id: 'speed-1', text: '  SPEED  ', username: 'First', avatarUrl
  }), true);
  assert.equal(speedBoosts.length, 1);
  assert.equal(speedBoosts[0].country.code, 'JP');
  assert.equal(speedBoosts[0].details.boostPercent, 10);
  assert.equal(controller.speedBoostActivity.at(-1).avatarUrl, avatarUrl);
  assert.equal(controller.receiveMessage({
    id: 'speed-2', text: 'speed', username: 'First'
  }), false);
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    '@First  +10% SPEED · JAPAN'
  );
  assert.equal(controller.receiveMessage({
    id: 'speed-second-user', text: 'speed', username: 'Second', avatarUrl
  }), true);
  assert.equal(speedBoosts[1].country.code, 'MA');
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    '@Second  +10% SPEED · MOROCCO'
  );
  controller.votedCountryByVoter.set(
    'name:third',
    getCountries().find((country) => country.code === 'JP')
  );
  assert.equal(controller.receiveMessage({
    id: 'speed-third-user', text: 'speed', username: 'Third'
  }), true);
  assert.equal(speedBoosts[2].country.code, 'JP');
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    '@Third  +10% SPEED · JAPAN'
  );
  assert.equal(controller.receiveMessage({
    id: 'speed-overlay-vote', text: 'Brazil', username: 'Speed Overlay Voter'
  }), true);
  assert.equal(controller.recentVotes[0].username, 'Speed Overlay Voter');
  assert.equal(elements.get('vote-total').textContent, '4 VOTES');
  controller.tick(performance.now() + 2000);
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    '@Third  +10% SPEED · JAPAN'
  );
  const speedAnnouncementNextToggle = controller.nextSpeedBoostAnnouncementAt;
  controller.updateSpeedBoostAnnouncement(speedAnnouncementNextToggle);
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    'TYPE SPEED = 10% BOOST TO YOUR COUNTRY'
  );
  controller.updateSpeedBoostAnnouncement(speedAnnouncementNextToggle + 3000);
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    '@Third  +10% SPEED · JAPAN'
  );

  const firstWinner = controller.activeParticipants.find((country) => country.code !== 'MA');
  assert.ok(firstWinner);
  assert.equal(controller.handleWinner(firstWinner), true);
  assert.equal(elements.get('champion-announcement').dataset.stage, 'flag');
  assert.equal(announcementStages.at(-1).stage, 'flag');
  assert.equal(controller.nextActionAt - controller.announcementVotersAt, 4000);
  const voteSoundsBeforeFlagStage = announcementVoteSounds;
  assert.equal(controller.receiveMessage({
    id: 'flag-stage-vote', text: 'MA', username: 'Flag Stage Voter'
  }), true);
  assert.equal(announcementVoteSounds, voteSoundsBeforeFlagStage + 1);
  assert.equal(controller.recentVotes[0].username, 'Flag Stage Voter');
  assert.equal(elements.get('vote-total').textContent, '5 VOTES');
  controller.tick(controller.announcementVotersAt);
  assert.equal(elements.get('champion-announcement').dataset.stage, 'voters');
  assert.equal(announcementStages.at(-1).stage, 'voters');
  const announcementVote = {
    id: 'voter-stage-vote-1', text: 'MA', username: 'Voter Stage 1'
  };
  const voteSoundsBeforeAnnouncement = announcementVoteSounds;
  assert.equal(controller.receiveMessage(announcementVote), true);
  assert.equal(announcementVoteSounds, voteSoundsBeforeAnnouncement + 1);
  assert.equal(controller.receiveMessage(announcementVote), false);
  assert.equal(announcementVoteSounds, voteSoundsBeforeAnnouncement + 1);
  assert.equal(controller.receiveMessage({
    id: 'voter-stage-vote-2', text: 'MA', username: 'Voter Stage 2'
  }), true);
  assert.equal(announcementVoteSounds, voteSoundsBeforeAnnouncement + 2);
  assert.equal(elements.get('vote-total').textContent, '7 VOTES');
  assert.equal(
    elements.get('vote-leaders').children[0].children.find(
      (card) => card.dataset.countryCode === 'MA'
    ).children[1].textContent,
    '5'
  );
  controller.tick(controller.nextActionAt + 1);
  assert.equal(controller.activeParticipants[0].code, 'MA');
  assert.equal(controller.voteTotal, 0);
  assert.equal(controller.receiveMessage({
    id: 'after-announcement-vote', text: 'MA', username: 'After Announcement'
  }), true);
  assert.equal(announcementVoteSounds, voteSoundsBeforeAnnouncement + 2);

  controller.tournamentEndsAt = performance.now() - 1;
  controller.tick();
  assert.equal(controller.phase, 'waiting-final');
  assert.equal(controller.handleWinner(controller.activeParticipants[0]), true);
  assert.equal(controller.phase, 'final-intermission');
  assert.equal(controller.nextActionAt - controller.announcementVotersAt, 4000);
  assert.equal(elements.get('champion-announcement').dataset.stage, 'flag');
  assert.equal(controller.receiveMessage({
    id: 'final-intermission-vote', text: 'MA', username: 'Final Intermission Voter'
  }), true);
  assert.equal(elements.get('vote-total').textContent, '1 VOTE');
  controller.tick(controller.announcementVotersAt);
  assert.equal(elements.get('champion-announcement').dataset.stage, 'voters');
  assert.ok(controller.finalists.some((country) => country.code === 'MA'));
  assert.ok(controller.finalists.some((country) => country.code === firstWinner.code));

  controller.tick(controller.nextActionAt + 1);
  const champion = controller.activeParticipants[0];
  assert.equal(controller.phase, 'grand-final');
  assert.equal(battles.at(-1).options.type, 'grand-final');
  assert.equal(controller.receiveMessage({
    id: 'grand-final-vote',
    text: champion.name,
    username: 'Final Voter',
    voterId: 'final-channel'
  }), true);
  const finalVote = controller.voterActivity.at(-1);
  controller.voterActivity = [
    { ...finalVote, voterKey: 'id:expired', username: 'Expired Viewer', at: Date.now() - 600_001 },
    {
      ...finalVote,
      country: getCountries().find((country) => country.code === 'JP'),
      at: finalVote.at - 1_000
    },
    ...Array.from({ length: 9 }, (_, index) => ({
      ...finalVote,
      voterKey: `id:recent-${index}`,
      username: `Recent Voter ${index + 1}`,
      at: finalVote.at - 5_000 + index
    })),
    finalVote
  ];
  controller.voterActivityStart = 0;
  controller.speedBoostActivity = [
    { voterKey: 'id:final-channel', username: 'Final Voter', avatarUrl, country: champion, boostPercent: 10, at: finalVote.at - 1 },
    { voterKey: 'id:final-channel', username: 'Final Voter', avatarUrl, country: champion, boostPercent: 10, at: finalVote.at },
    { voterKey: 'id:recent-0', username: 'Recent Voter 1', country: champion, boostPercent: 10, at: finalVote.at },
    { voterKey: 'id:expired-speed', username: 'Expired Speedster', country: champion, boostPercent: 100, at: Date.now() - 600_001 }
  ];
  assert.equal(controller.handleWinner(champion), true);
  assert.equal(controller.phase, 'champion');
  assert.equal(elements.get('champion-announcement-label').textContent, 'TOURNAMENT CHAMPION');
  assert.equal(elements.get('champion-voter-count').textContent, 'VOTED BY 1 PERSON');
  assert.equal(elements.get('last-ten-voter-total').textContent, '10 VOTERS · 11 VOTES');
  const lastTenRows = elements.get('last-ten-voter-list').children[0].children;
  assert.equal(lastTenRows.length, 10);
  assert.match(lastTenRows[0].attributes.get('aria-label'), /@Final Voter, 2 votes/);
  assert.match(lastTenRows[0].attributes.get('aria-label'), new RegExp(champion.name));
  assert.equal(lastTenRows[0].children[2].children[1].textContent, '2 VOTES  ·  +20% SPEED');
  assert.equal(controller.handleWinner(champion), false);
  assert.equal(controller.receiveMessage({
    id: 'champion-overlay-vote', text: champion.name, username: 'Champion Overlay Voter'
  }), true);
  assert.equal(controller.phase, 'champion');
  assert.equal(controller.recentVotes[0].username, 'Champion Overlay Voter');
  assert.equal(elements.get('vote-total').textContent, '2 VOTES');
  assert.equal(controller.receiveMessage({
    id: 'champion-overlay-speed', text: 'speed', username: 'Champion Overlay Voter'
  }), true);
  assert.equal(
    controller.pendingSpeedBoosts.get('name:champion overlay voter').battleId,
    controller.activeBattleId + 1
  );
  assert.equal(controller.receiveMessage({
    id: 'champion-overlay-speed-duplicate', text: 'speed', username: 'Champion Overlay Voter'
  }), false);

  const revealSoundsBeforeFinal = voterRevealSounds;
  controller.tick(controller.announcementVotersAt);
  assert.equal(elements.get('champion-announcement').dataset.stage, 'top-voters');
  assert.equal(announcementStages.at(-1).stage, 'top-voters');
  assert.equal(elements.get('champion-restart-label').textContent, 'REVEALING TOP VOTERS');
  assert.ok(Math.abs(controller.nextActionAt - controller.announcementHoldAt - 3000) < 1e-6);
  assert.ok(Math.abs(controller.announcementHoldAt - controller.announcementVotersAt - 9400) < 1e-6);
  for (const row of lastTenRows) {
    row.dispatchEvent({ type: 'animationstart', animationName: 'top-voter-surprise' });
  }
  assert.equal(voterRevealSounds, revealSoundsBeforeFinal + 10);
  controller.tick(controller.announcementHoldAt - 1);
  assert.equal(elements.get('champion-restart-label').textContent, 'REVEALING TOP VOTERS');
  controller.tick(controller.announcementHoldAt);
  assert.equal(elements.get('champion-restart-label').textContent, 'NEXT TOURNAMENT IN 3 SECONDS');
  assert.equal(elements.get('champion-announcement').dataset.stage, 'speed-king');
  assert.equal(controller.receiveMessage({
    id: 'speed-king-overlay-vote', text: 'Brazil', username: 'Speed King Overlay Voter'
  }), true);
  assert.equal(controller.recentVotes[0].username, 'Speed King Overlay Voter');
  assert.equal(elements.get('vote-total').textContent, '3 VOTES');
  assert.equal(elements.get('speed-king-username').textContent, '@Final Voter');
  assert.equal(elements.get('speed-king-count').textContent, '2 SPEEDS');
  assert.equal(elements.get('speed-king-power').textContent, 'GIVEN: +20% BOOST POWER');
  assert.equal(elements.get('speed-king-country').textContent, champion.name);
  assert.equal(elements.get('speed-king-avatar').children[0].src, avatarUrl);
  assert.equal(elements.get('speed-king-country-flag').src, getFlagUrl(champion.code));
  controller.renderSpeedKingAnnouncement(null);
  assert.equal(elements.get('speed-king-username').textContent, 'NO SPEED BOOSTS YET');
  assert.equal(elements.get('speed-king-boosted').hidden, true);
  controller.tick(controller.nextActionAt + 1);
  assert.equal(announcementStages.at(-1).stage, 'speed-king-dismiss');
  assert.equal(controller.phase, 'regular');
  assert.equal(controller.roundWins.get('MA'), 0);
  assert.equal(controller.champion.code, champion.code);
  assert.equal(battles.at(-1).participants.length, 5);
  assert.equal(battles.at(-1).options.type, 'regular');

  assert.equal(controller.receiveMessage({ id: 'spotlight-ma', text: 'Morocco', username: 'Voter1' }), true);
  assert.equal(elements.get('previous-champion-panel').dataset.state, 'spotlight');
  assert.equal(elements.get('previous-champion-name').textContent, 'Morocco');
  assert.equal(controller.receiveMessage({ id: 'spotlight-jp-1', text: 'Japan', username: 'Voter2' }), true);
  assert.equal(elements.get('previous-champion-name').textContent, 'Japan');
  assert.equal(elements.get('top-voted-count').textContent, '1 VOTE');
  assert.equal(controller.receiveMessage({ id: 'spotlight-jp-2', text: 'Japan', username: 'Voter3' }), true);
  assert.equal(elements.get('top-voted-count').textContent, '2 VOTES');

  const spotlightEndsAt = controller.voteSpotlightUntil;
  controller.tick(spotlightEndsAt - 1);
  assert.equal(elements.get('previous-champion-panel').dataset.state, 'spotlight');
  controller.tick(spotlightEndsAt);
  assert.equal(elements.get('previous-champion-panel').dataset.state, 'champion');
  assert.equal(elements.get('previous-champion-name').textContent, champion.name);
  assert.equal(elements.get('top-voted-count').hidden, true);

  const simulatedVoting = elements.get('simulated-voting-input');
  simulatedVoting.checked = true;
  const feedStart = performance.now();
  const speedBoostsBeforeTestFeed = speedBoosts.length;
  controller.tick(feedStart);
  assert.equal(controller.simulatedFeedVoteCount, 1);
  assert.equal(speedBoosts.length, speedBoostsBeforeTestFeed + 1);
  assert.equal(controller.roundSpeedBoosts.at(-1).username, 'AtlasFan');
  assert.equal(
    controller.roundSpeedBoosts.at(-1).country.code,
    controller.activeParticipants[0].code
  );
  assert.equal(controller.recentVotes[0].username, 'AtlasFan');
  controller.tick(feedStart + 1999);
  assert.equal(controller.simulatedFeedVoteCount, 1);
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    `@AtlasFan  +10% SPEED · ${controller.activeParticipants[0].name.toUpperCase()}`
  );
  for (let voteIndex = 1; voteIndex <= 21; voteIndex += 1) {
    controller.tick(feedStart + voteIndex * 2000);
  }
  assert.ok(
    controller.simulatedFeedVoteCount > 20,
    `simulated feed stopped at ${controller.simulatedFeedVoteCount} votes in ${controller.phase}`
  );
  assert.equal(controller.simulatedFeedRunning, true);
  const votesBeforeStoppingFeed = controller.voteTotal;
  simulatedVoting.checked = false;
  controller.tick(feedStart + 44_000);
  assert.equal(controller.simulatedFeedRunning, false);
  assert.equal(controller.voteTotal, votesBeforeStoppingFeed);

  simulatedVoting.checked = true;
  const speedBoostsBeforeManualTest = speedBoosts.length;
  assert.equal(controller.simulateSpeedBoost(), true);
  assert.equal(speedBoosts.length, speedBoostsBeforeManualTest + 1);
  assert.equal(controller.roundSpeedBoosts.at(-1).username, 'TestViewer');
  assert.match(elements.get('speed-boost-announcement').textContent, /^@TestViewer  \+10% SPEED · /);
  simulatedVoting.checked = false;

  assert.equal(controller.phase, 'regular');
  controller.clearVotes();
  const announcedWinner = controller.activeParticipants[0];
  const expectedVoters = [9, 8, 7, 6, 5];
  const preBattleVoters = [
    ...(controller.battleVotersByCountry.get(announcedWinner.code)?.values() || [])
  ];
  for (const [voterIndex, voteCount] of expectedVoters.entries()) {
    for (let voteIndex = 0; voteIndex < voteCount; voteIndex += 1) {
      controller.receiveMessage({
        id: `winner-vote-${voterIndex}-${voteIndex}`,
        text: announcedWinner.name,
        username: `Voter ${voterIndex + 1}`,
        voterId: `channel-${voterIndex + 1}`,
        avatarUrl: voterIndex === 0 ? avatarUrl : ''
      });
    }
  }
  controller.receiveMessage({
    id: 'winner-vote-duplicate-name',
    text: announcedWinner.name,
    username: 'vOtEr 1',
    voterId: 'channel-duplicate-name'
  });
  assert.equal(controller.handleWinner(announcedWinner), true);
  assert.equal(elements.get('champion-announcement-label').textContent, 'COUNTRY WINS!');
  const expectedWinnerNames = new Set([
    ...preBattleVoters.map(({ username }) => username.toLowerCase()),
    ...expectedVoters.map((_, index) => `voter ${index + 1}`),
    'voter 1'
  ]);
  assert.equal(
    elements.get('champion-voter-count').textContent,
    `VOTED BY ${expectedWinnerNames.size} PEOPLE`
  );
  const winnerVoters = elements.get('champion-voters').children[0].children;
  assert.equal(winnerVoters.length, 4);
  assert.equal(
    new Set(winnerVoters.map((row) => row.children[1].children[0].textContent.toLowerCase())).size,
    winnerVoters.length
  );
  controller.tick(controller.announcementVotersAt);
  const revealSoundsBeforeWinnerVoters = voterRevealSounds;
  for (const voter of winnerVoters) {
    voter.dispatchEvent({ type: 'animationstart', animationName: 'winner-voter-surprise' });
  }
  assert.equal(voterRevealSounds, revealSoundsBeforeWinnerVoters + 4);
  assert.equal(winnerVoters[0].children[0].children[0].src, avatarUrl);
  assert.equal(winnerVoters[0].children[1].children[0].textContent, '@Voter 1');
  assert.equal(winnerVoters[0].children[1].children[1].textContent, '10 COMMENTS');
  assert.equal(
    elements.get('champion-voter-more').textContent,
    `+ ${expectedWinnerNames.size - 4} MORE VOTERS`
  );

  const winnerVoterCount = elements.get('champion-voter-count').textContent;
  controller.clearVotes();
  simulatedVoting.checked = true;
  controller.showWinnerAnnouncement(announcedWinner);
  assert.equal(elements.get('champion-voter-count').textContent, winnerVoterCount);
  const testWinnerVoters = elements.get('champion-voters').children[0].children;
  assert.equal(testWinnerVoters.length, Math.min(4, expectedWinnerNames.size));

  const introParticipants = [...controller.activeParticipants];
  assert.equal(controller.receiveMessage({
    id: 'intro-vote', text: introParticipants[0].name, username: 'Intro Voter'
  }), true);
  let finishIntro;
  const introPromise = new Promise((resolve) => { finishIntro = resolve; });
  controller.startArenaBattle = () => introPromise;
  controller.startBattle(introParticipants, 'regular');
  assert.equal(controller.phase, 'intro');
  assert.equal(controller.voteTotal, 0);
  assert.deepEqual(
    [...controller.battleVotersByCountry.get(introParticipants[0].code).values()]
      .map(({ username }) => username),
    ['Intro Voter']
  );
  assert.ok(
    ![...controller.battleVotersByCountry.get(introParticipants[0].code).values()]
      .some(({ username }) => username === 'Voter 1')
  );
  const selectionCards = elements.get('vote-leaders').children[0].children;
  assert.deepEqual(
    selectionCards.map((card) => card.dataset.countryCode),
    introParticipants.map((country) => country.code)
  );
  assert.equal(controller.receiveMessage({
    id: 'blocked-intro-vote', text: introParticipants[0].name, username: 'Blocked Intro Voter'
  }), true);
  assert.equal(controller.voteTotal, 1);
  finishIntro();
  await introPromise;
  assert.equal(controller.phase, 'regular');
  assert.equal(controller.voteTotal, 1);
  assert.equal(controller.speedBoostedVoters.size, 0);
  assert.equal(controller.votedCountryByVoter.has('name:intro voter'), false);
  assert.equal(controller.votedCountryByVoter.has('name:blocked intro voter'), true);
  assert.equal(controller.receiveMessage({
    id: 'stale-speed', text: 'speed', username: 'Intro Voter'
  }), false);
  assert.equal(controller.receiveMessage({
    id: 'new-round-vote', text: introParticipants[0].name, username: 'Intro Voter'
  }), true);
  assert.equal(controller.votedCountryByVoter.get('name:intro voter').code, introParticipants[0].code);
  assert.equal(controller.receiveMessage({
    id: 'new-round-speed', text: 'speed', username: 'Intro Voter'
  }), true);
  assert.equal(speedBoosts.at(-1).country.code, introParticipants[0].code);
  assert.equal(
    elements.get('speed-boost-announcement').textContent,
    `@Intro Voter  +10% SPEED · ${introParticipants[0].name.toUpperCase()}`
  );
  controller.setEnabled(false);
  assert.equal(controller.votedCountryByVoter.size, 0);
  controller.setEnabled(true);
});

test('routes V2 chat messages to the selected game controller once', () => {
  const received = [];
  const diagnostics = {
    messagesDeliveredToController: 0,
    duplicateMessagesRejected: 0,
    votesProcessed: 0,
    voteDeliveryLatencyMs: { samples: 0, total: 0, maximum: 0, latest: 0 }
  };
  const controller = {
    enabled: true,
    incomingMessageHandler: (message) => {
      received.push(message);
      return true;
    },
    seenMessageIds: new Set(),
    messageDeliveryDiagnostics: diagnostics,
    rememberMessage: TournamentController.prototype.rememberMessage,
    recordVoteProcessed: TournamentController.prototype.recordVoteProcessed
  };
  const message = {
    id: 'v2-game3-vote',
    text: 'Morocco',
    username: 'Viewer',
    receivedAt: new Date().toISOString()
  };

  assert.equal(TournamentController.prototype.receiveMessage.call(controller, message), true);
  assert.equal(TournamentController.prototype.receiveMessage.call(controller, message), false);
  assert.deepEqual(received, [message]);
  assert.equal(diagnostics.messagesDeliveredToController, 2);
  assert.equal(diagnostics.duplicateMessagesRejected, 1);
  assert.equal(diagnostics.votesProcessed, 1);
});
