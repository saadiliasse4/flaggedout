import { getFlagUrl } from './flags.js';
import {
  chooseGrandFinalCountries,
  chooseRegularCountries,
  matchCountryVote
} from './voting.js';
import { preloadYouTubeIdentityServices, YouTubeLiveChat } from './youtubeLiveChat.js';

const SETTINGS_KEY = 'flaggedout.tournament.settings.v1';
const TOURNAMENT_NUMBER_KEY = 'flaggedout.tournament.number.v1';
const CHAMPION_KEY = 'flaggedout.tournament.champion.v1';
const REGULAR_COUNTRY_COUNT = 5;
const MAX_RECENT_VOTES = 3;
const MAX_SEEN_MESSAGE_IDS = 20000;

function clampInteger(value, minimum, maximum, fallback) {
  const parsed = Number.parseInt(value, 10);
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
  constructor({ countries, startBattle }) {
    this.countries = [...new Map(countries.map((country) => [country.code, country])).values()];
    if (this.countries.length < REGULAR_COUNTRY_COUNT) {
      throw new Error(`The tournament requires at least ${REGULAR_COUNTRY_COUNT} available countries.`);
    }
    this.startArenaBattle = startBattle;
    this.elements = this.getElements();
    const storedSettings = loadJson(SETTINGS_KEY, {});
    this.settings = storedSettings && typeof storedSettings === 'object' && !Array.isArray(storedSettings)
      ? storedSettings
      : {};
    this.durationMinutes = clampInteger(this.settings.durationMinutes, 1, 180, 10);
    this.grandFinalCount = clampInteger(this.settings.grandFinalCount, 1, 6, 6);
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
    this.roundNumber = 0;
    this.activeBattleId = 0;
    this.resolvedBattleId = -1;
    this.tournamentStartedAt = 0;
    this.tournamentEndsAt = 0;
    this.nextActionAt = 0;
    this.activeParticipants = [];
    this.finalists = [];
    this.votes = new Map();
    this.roundWins = new Map(this.countries.map((country) => [country.code, 0]));
    this.recentVotes = [];
    this.voteTotal = 0;
    this.seenMessageIds = new Set();
    this.simulatedMessageCounter = 0;
    this.chatState = 'disconnected';
    this.chatMessage = 'YouTube Live chat disconnected.';
    this.lastRenderedSecond = null;

    this.loadSettingsIntoForm();
    this.createCountrySelectOptions();
    this.bindSettings();
    this.youtubeChat = new YouTubeLiveChat({
      onMessage: (message) => this.receiveMessage(message),
      onStatus: (state, message) => this.setChatStatus(state, message)
    });
    if (this.elements.youtubeClientIdInput.value.trim()) {
      this.preloadOAuth();
    }
    this.renderAll();
  }

  getElements() {
    const ids = [
      'tournament-number', 'tournament-chat-mode', 'round-number', 'round-state',
      'next-round-state', 'vote-total', 'recent-voters', 'vote-leaders',
      'tournament-countdown-label', 'tournament-countdown', 'tournament-progress',
      'last-round-winner-flag', 'last-round-winner-name', 'round-leaderboard',
      'previous-champion-flag', 'previous-champion-name', 'champion-announcement',
      'champion-announcement-flag', 'champion-announcement-name',
      'tournament-duration-input', 'grand-final-count-input',
      'youtube-client-id-input', 'youtube-video-id-input', 'youtube-connect-button',
      'youtube-disconnect-button', 'youtube-connection-status',
      'simulated-voting-input', 'simulated-country-input', 'simulated-username-input',
      'simulated-vote-button'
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
    this.elements.youtubeClientIdInput.value = typeof this.settings.clientId === 'string'
      ? this.settings.clientId
      : '';
    this.elements.youtubeVideoIdInput.value = typeof this.settings.videoId === 'string'
      ? this.settings.videoId
      : '';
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
      this.durationMinutes = clampInteger(this.elements.tournamentDurationInput.value, 1, 180, 10);
      this.elements.tournamentDurationInput.value = String(this.durationMinutes);
      this.saveSettings();
      if (this.started && this.phase !== 'champion') {
        this.tournamentEndsAt = this.tournamentStartedAt + this.durationMinutes * 60_000;
        this.lastRenderedSecond = null;
      }
    });
    this.elements.grandFinalCountInput.addEventListener('change', () => {
      this.grandFinalCount = clampInteger(this.elements.grandFinalCountInput.value, 1, 6, 6);
      this.elements.grandFinalCountInput.value = String(this.grandFinalCount);
      this.saveSettings();
    });
    this.elements.youtubeClientIdInput.addEventListener('focus', () => this.preloadOAuth());
    this.elements.youtubeClientIdInput.addEventListener('change', () => this.saveSettings());
    this.elements.youtubeVideoIdInput.addEventListener('change', () => this.saveSettings());
    this.elements.youtubeConnectButton.addEventListener('click', () => {
      this.saveSettings();
      this.connectYouTube();
    });
    this.elements.youtubeDisconnectButton.addEventListener('click', () => this.youtubeChat.disconnect());
    this.elements.simulatedVotingInput.addEventListener('change', () => this.renderChatMode());
    this.elements.simulatedVoteButton.addEventListener('click', () => this.castSimulatedVote());
  }

  saveSettings() {
    const settings = {
      durationMinutes: this.durationMinutes,
      grandFinalCount: this.grandFinalCount,
      clientId: this.elements.youtubeClientIdInput.value.trim(),
      videoId: this.elements.youtubeVideoIdInput.value.trim()
    };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (error) {
      console.error('Could not save tournament settings to this browser.', error);
      this.setChatStatus('error', 'Tournament settings could not be saved in this browser.');
    }
  }

  preloadOAuth() {
    preloadYouTubeIdentityServices().catch((error) => {
      this.setChatStatus('error', error.message);
    });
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

  setChatStatus(state, message) {
    this.chatState = state;
    this.chatMessage = message;
    this.elements.youtubeConnectionStatus.textContent = message;
    this.elements.youtubeConnectionStatus.dataset.state = state;
    this.renderChatMode();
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
  }

  rememberMessage(id) {
    if (!id || this.seenMessageIds.has(id)) return false;
    this.seenMessageIds.add(id);
    if (this.seenMessageIds.size > MAX_SEEN_MESSAGE_IDS) {
      this.seenMessageIds.delete(this.seenMessageIds.values().next().value);
    }
    return true;
  }

  setEnabled(enabled) {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    if (enabled) this.youtubeChat.resume();
    else this.youtubeChat.pause();
  }

  receiveMessage(message) {
    if (!this.enabled) return false;
    const id = String(message?.id || '');
    if (!this.rememberMessage(id)) return false;
    if (!['regular', 'intermission'].includes(this.phase)) return false;

    const country = matchCountryVote(message.text, this.countries);
    if (!country) return false;

    this.votes.set(country.code, (this.votes.get(country.code) || 0) + 1);
    this.voteTotal += 1;
    this.recentVotes.unshift({
      username: String(message.username || 'YouTube viewer'),
      country,
      at: Date.now()
    });
    this.recentVotes.length = Math.min(this.recentVotes.length, MAX_RECENT_VOTES);
    this.renderVotePanel();
    return true;
  }

  castSimulatedVote() {
    if (!this.elements.simulatedVotingInput.checked) {
      this.setChatStatus(this.chatState, 'Enable simulated voting mode before adding test votes.');
      return false;
    }
    const country = this.countries.find((candidate) =>
      candidate.code === this.elements.simulatedCountryInput.value
    );
    if (!country) {
      this.setChatStatus('error', 'Choose a valid country for the simulated vote.');
      return false;
    }
    this.simulatedMessageCounter += 1;
    return this.receiveMessage({
      id: `simulated-${Date.now()}-${this.simulatedMessageCounter}`,
      text: country.name,
      username: this.elements.simulatedUsernameInput.value.trim() || 'TestViewer'
    });
  }

  clearVotes() {
    this.votes.clear();
    this.voteTotal = 0;
    this.renderVotePanel();
  }

  start() {
    if (this.started || !this.enabled) return;
    this.started = true;
    this.startTournament(performance.now());
  }

  startTournament(now) {
    this.tournamentNumber += 1;
    this.tournamentFinished = false;
    this.roundNumber = 1;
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
    this.clearVotes();
    this.activeParticipants = participants;
    this.battleType = type;
    this.phase = type === 'grand-final' ? 'grand-final' : 'regular';
    this.activeBattleId += 1;
    this.resolvedBattleId = -1;
    this.nextActionAt = 0;
    this.renderAll();
    this.startArenaBattle(participants);
  }

  handleWinner(ball) {
    if (!this.battleType || this.resolvedBattleId === this.activeBattleId) return false;
    const now = performance.now();
    if (!ball) {
      this.resolvedBattleId = this.activeBattleId;
      if (this.battleType === 'grand-final') {
        this.phase = 'final-intermission';
        this.nextActionAt = now + 1800;
        this.renderRoundState(now);
      } else if (this.phase === 'waiting-final' || now >= this.tournamentEndsAt) {
        this.beginGrandFinal(now);
      } else {
        this.phase = 'intermission';
        this.nextActionAt = now + 1800;
        this.renderRoundState(now);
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
      this.beginGrandFinal(now);
    } else {
      this.phase = 'intermission';
      this.nextActionAt = now + 1800;
      this.renderRoundState();
    }
    return true;
  }

  beginGrandFinal(now) {
    if (['final-intermission', 'grand-final', 'champion'].includes(this.phase)) return;
    this.clearVotes();
    this.finalists = chooseGrandFinalCountries(
      this.countries,
      this.roundWins,
      this.grandFinalCount
    );
    if (!this.finalists.length) {
      this.phase = 'champion';
      this.nextActionAt = now + 5000;
      this.renderRoundState();
      return;
    }
    this.phase = 'final-intermission';
    this.nextActionAt = now + 1800;
    this.renderRoundState();
    this.renderCountdown(now);
  }

  finishTournament(winner, now) {
    this.champion = winner;
    this.tournamentFinished = true;
    try {
      localStorage.setItem(CHAMPION_KEY, JSON.stringify({
        code: winner.code,
        name: winner.name
      }));
    } catch (error) {
      console.error('Could not save the tournament champion.', error);
    }
    this.phase = 'champion';
    this.nextActionAt = now + 5000;
    this.elements.championAnnouncementFlag.src = getFlagUrl(winner.code);
    this.elements.championAnnouncementFlag.alt = `${winner.name} flag`;
    this.elements.championAnnouncementName.textContent = winner.name;
    this.elements.championAnnouncement.classList.remove('hidden');
    this.renderChampion();
    this.renderRoundState();
    this.renderCountdown(now);
  }

  tick(now = performance.now()) {
    if (!this.started || !this.enabled) return;
    if (this.phase === 'regular' && now >= this.tournamentEndsAt) {
      this.phase = 'waiting-final';
      this.renderRoundState();
    }
    if (this.phase === 'intermission') {
      if (now >= this.tournamentEndsAt) {
        this.beginGrandFinal(now);
      } else if (now >= this.nextActionAt) {
        this.roundNumber += 1;
        this.startBattle(
          chooseRegularCountries(this.countries, this.votes, REGULAR_COUNTRY_COUNT),
          'regular'
        );
      }
    } else if (this.phase === 'final-intermission' && now >= this.nextActionAt) {
      this.startBattle(this.finalists, 'grand-final');
    } else if (this.phase === 'champion' && now >= this.nextActionAt) {
      this.startTournament(now);
    }
    this.renderCountdown(now);
  }

  restartCurrentBattle() {
    if (!this.activeParticipants.length || !this.battleType
      || ['intermission', 'final-intermission', 'champion'].includes(this.phase)) return;
    if (this.battleType === 'regular' && performance.now() >= this.tournamentEndsAt) {
      this.phase = 'waiting-final';
    }
    this.activeBattleId += 1;
    this.resolvedBattleId = -1;
    this.startArenaBattle(this.activeParticipants);
    this.renderAll();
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
    this.renderRoundState();
    this.renderWinner(this.lastWinner || null);
    this.renderLeaderboard();
    this.renderChampion();
    this.renderCountdown(performance.now());
  }

  renderVotePanel() {
    this.elements.voteTotal.textContent = `${this.voteTotal} VOTES`;
    const recent = document.createDocumentFragment();
    for (const vote of this.recentVotes) {
      const row = makeElement('li', 'recent-vote-row');
      const avatar = makeElement('span', 'voter-avatar', (vote.username[0] || '•').toUpperCase());
      avatar.setAttribute('aria-hidden', 'true');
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
    const leaders = document.createDocumentFragment();
    for (const [index, country] of rankings.entries()) {
      const card = makeElement('li', 'vote-leader-card');
      card.setAttribute('aria-label', `${country.name}: ${this.votes.get(country.code) || 0} votes`);
      card.append(
        makeFlagImage(country, 'tournament-flag vote-leader-flag'),
        makeElement('strong', 'vote-leader-count', String(this.votes.get(country.code) || 0)),
        makeElement('span', 'vote-leader-label', index === 0 && this.voteTotal > 0 ? 'LEADING' : 'VOTES')
      );
      leaders.append(card);
    }
    this.elements.voteLeaders.replaceChildren(leaders);
  }

  renderRoundState(now = performance.now()) {
    const labels = {
      regular: ['BATTLE IN PROGRESS', 'NEXT ROUND AFTER THIS BATTLE'],
      intermission: ['ROUND COMPLETE', `NEXT ROUND IN ${Math.max(1, Math.ceil((this.nextActionAt - now) / 1000))}s`],
      'waiting-final': ['BATTLE IN PROGRESS', 'GRAND FINAL AFTER THIS BATTLE'],
      'final-intermission': ['GRAND FINAL READY', `FINAL STARTS IN ${Math.max(1, Math.ceil((this.nextActionAt - now) / 1000))}s`],
      'grand-final': ['GRAND FINAL IN PROGRESS', 'TOURNAMENT DECIDER'],
      champion: [this.tournamentFinished ? 'TOURNAMENT COMPLETE' : 'NO QUALIFIED WINNERS', 'NEW TOURNAMENT IN 5s'],
      idle: ['PREPARING TOURNAMENT', 'REGULAR BATTLES USE 5 COUNTRIES']
    };
    const [state, next] = labels[this.phase] || labels.idle;
    this.elements.roundNumber.textContent = this.phase === 'grand-final' || this.phase === 'final-intermission'
      ? 'GRAND FINAL'
      : `ROUND ${String(this.roundNumber).padStart(2, '0')}`;
    this.elements.roundState.textContent = state;
    this.elements.nextRoundState.textContent = next;
    this.elements.roundState.dataset.phase = this.phase;
  }

  renderWinner(winner) {
    if (!winner) {
      this.elements.lastRoundWinnerFlag.removeAttribute('src');
      this.elements.lastRoundWinnerFlag.alt = '';
      this.elements.lastRoundWinnerName.textContent = 'WAITING FOR WINNER';
      return;
    }
    this.elements.lastRoundWinnerFlag.src = getFlagUrl(winner.code);
    this.elements.lastRoundWinnerFlag.alt = `${winner.name} flag`;
    this.elements.lastRoundWinnerName.textContent = winner.name;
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

  renderChampion() {
    if (!this.champion) {
      this.elements.previousChampionFlag.removeAttribute('src');
      this.elements.previousChampionFlag.alt = '';
      this.elements.previousChampionName.textContent = 'NO CHAMPION YET';
      return;
    }
    this.elements.previousChampionFlag.src = getFlagUrl(this.champion.code);
    this.elements.previousChampionFlag.alt = `${this.champion.name} flag`;
    this.elements.previousChampionName.textContent = this.champion.name;
  }

  renderCountdown(now) {
    const isChampionDelay = this.phase === 'champion';
    const remaining = isChampionDelay
      ? Math.max(0, this.nextActionAt - now)
      : Math.max(0, this.tournamentEndsAt - now);
    const total = isChampionDelay ? 5000 : this.durationMinutes * 60_000;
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
      this.renderRoundState(now);
    }
  }
}

export function createTournamentController(options) {
  return new TournamentController(options);
}
