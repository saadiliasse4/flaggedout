import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountries } from '../src/flags.js';
import {
  chooseGrandFinalCountries,
  chooseRegularCountries,
  matchCountryVote
} from '../src/voting.js';

const countries = getCountries();

test('matches country names, aliases, ISO codes, and flag emoji', () => {
  assert.equal(matchCountryVote('Vote Morocco 🇲🇦', countries)?.code, 'MA');
  assert.equal(matchCountryVote('Great Britain', countries)?.code, 'GB');
  assert.equal(matchCountryVote('IND', countries)?.code, 'IN');
});

test('rejects comments that match multiple countries', () => {
  assert.equal(matchCountryVote('Morocco or Brazil 🇧🇷', countries), null);
});

test('regular battles choose five unique countries, prioritizing vote leaders', () => {
  const votes = new Map([
    ['MA', 10],
    ['BR', 7],
    ['JP', 3]
  ]);
  const selection = chooseRegularCountries(countries, votes, 5, () => 0.5);

  assert.equal(selection.length, 5);
  assert.equal(new Set(selection.map((country) => country.code)).size, 5);
  assert.deepEqual(selection.slice(0, 3).map((country) => country.code), ['MA', 'BR', 'JP']);
});

test('Grand Final includes only countries with wins and respects its participant cap', () => {
  const wins = new Map([
    ['MA', 4],
    ['BR', 2],
    ['JP', 1],
    ['FR', 0]
  ]);
  const selection = chooseGrandFinalCountries(countries, wins, 2);

  assert.deepEqual(selection.map((country) => country.code), ['MA', 'BR']);
});
