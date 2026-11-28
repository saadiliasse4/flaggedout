import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountries } from '../src/flags.js';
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
    this.classList = {
      add: (name) => this.classNames.add(name),
      remove: (name) => this.classNames.delete(name)
    };
  }

  addEventListener() {}
  append(...children) { this.children.push(...children); }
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

test('votes carry into the next round, winners qualify, and a champion starts a fresh tournament', (t) => {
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
  const controller = new TournamentController({
    countries: getCountries(),
    startBattle: (participants) => battles.push(participants)
  });
  controller.start();

  assert.equal(battles[0].length, 5);
  controller.setEnabled(false);
  assert.equal(controller.receiveMessage({ id: 'inactive-vote', text: 'Morocco', username: 'Inactive' }), false);
  assert.equal(controller.voteTotal, 0);
  controller.tick(performance.now() + 60_000);
  assert.equal(controller.phase, 'regular');
  controller.setEnabled(true);
  assert.equal(controller.receiveMessage({ id: 'vote-1', text: 'Morocco', username: 'First' }), true);
  assert.equal(controller.receiveMessage({ id: 'vote-1', text: 'Morocco', username: 'First' }), false);
  assert.equal(controller.receiveMessage({ id: 'vote-2', text: 'MA', username: 'Second' }), true);

  const firstWinner = controller.activeParticipants.find((country) => country.code !== 'MA');
  assert.ok(firstWinner);
  assert.equal(controller.handleWinner(firstWinner), true);
  controller.tick(controller.nextActionAt + 1);
  assert.equal(controller.activeParticipants[0].code, 'MA');
  assert.equal(controller.voteTotal, 0);

  controller.tournamentEndsAt = performance.now() - 1;
  controller.tick();
  assert.equal(controller.phase, 'waiting-final');
  assert.equal(controller.handleWinner(controller.activeParticipants[0]), true);
  assert.equal(controller.phase, 'final-intermission');
  assert.ok(controller.finalists.some((country) => country.code === 'MA'));
  assert.ok(controller.finalists.some((country) => country.code === firstWinner.code));

  controller.tick(controller.nextActionAt + 1);
  const champion = controller.activeParticipants[0];
  assert.equal(controller.handleWinner(champion), true);
  assert.equal(controller.phase, 'champion');
  assert.equal(controller.handleWinner(champion), false);

  controller.tick(controller.nextActionAt + 1);
  assert.equal(controller.phase, 'regular');
  assert.equal(controller.roundWins.get('MA'), 0);
  assert.equal(controller.champion.code, champion.code);
  assert.equal(battles.at(-1).length, 5);
});
