const ISO3_CODES = Object.freeze({
  MA: 'MAR', DZ: 'DZA', TN: 'TUN', EG: 'EGY', NG: 'NGA', ZA: 'ZAF', GH: 'GHA', KE: 'KEN',
  ET: 'ETH', SN: 'SEN', US: 'USA', CA: 'CAN', MX: 'MEX', BR: 'BRA', AR: 'ARG', GB: 'GBR',
  FR: 'FRA', DE: 'DEU', ES: 'ESP', PT: 'PRT', IT: 'ITA', NL: 'NLD', SE: 'SWE', NO: 'NOR',
  CH: 'CHE', UA: 'UKR', GR: 'GRC', PL: 'POL', TR: 'TUR', RU: 'RUS', JP: 'JPN', CN: 'CHN',
  IN: 'IND', KR: 'KOR', ID: 'IDN', TH: 'THA', VN: 'VNM', PK: 'PAK', SA: 'SAU', AE: 'ARE',
  IL: 'ISR', AU: 'AUS', NZ: 'NZL', CO: 'COL', CL: 'CHL', PE: 'PER', UY: 'URY', JM: 'JAM',
  CM: 'CMR', CI: 'CIV', TZ: 'TZA', IE: 'IRL', DK: 'DNK', BE: 'BEL', AT: 'AUT', HR: 'HRV',
  RS: 'SRB', CR: 'CRI', CU: 'CUB', IS: 'ISL', QA: 'QAT', PH: 'PHL', MY: 'MYS', AF: 'AFG',
  AM: 'ARM', AZ: 'AZE', BD: 'BGD', BT: 'BTN', BN: 'BRN', KH: 'KHM', IQ: 'IRQ', IR: 'IRN',
  JO: 'JOR', KZ: 'KAZ', LB: 'LBN', MN: 'MNG', MM: 'MMR', OM: 'OMN', LK: 'LKA', SY: 'SYR',
  TW: 'TWN', UZ: 'UZB', YE: 'YEM', BW: 'BWA', BF: 'BFA', CD: 'COD', ML: 'MLI', NA: 'NAM',
  ZM: 'ZMB', ZW: 'ZWE', UG: 'UGA', RW: 'RWA', MZ: 'MOZ', AO: 'AGO', LY: 'LBY', MG: 'MDG',
  HT: 'HTI', PA: 'PAN', EC: 'ECU', GT: 'GTM', HN: 'HND', SV: 'SLV', PY: 'PRY', BO: 'BOL',
  DO: 'DOM', TT: 'TTO', CY: 'CYP', CZ: 'CZE', FI: 'FIN', SK: 'SVK', SI: 'SVN', LU: 'LUX'
});

const COUNTRY_ALIASES = Object.freeze({
  MA: ['Maroc'],
  US: ['America', 'United States of America'],
  GB: ['UK', 'Britain', 'Great Britain', 'England', 'Scotland', 'Wales'],
  CI: ['Ivory Coast', "Cote d'Ivoire", 'Cote d Ivoire'],
  CD: ['DR Congo', 'DRC', 'Democratic Republic of the Congo', 'Congo Kinshasa'],
  KR: ['South Korea', 'Republic of Korea'],
  AE: ['UAE'],
  CZ: ['Czech Republic'],
  NL: ['Holland'],
  TR: ['Turkiye', 'Türkiye'],
  RU: ['Russian Federation'],
  VN: ['Viet Nam']
});

export function countryFlagEmoji(code) {
  const normalizedCode = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(normalizedCode)) return '';
  return [...normalizedCode]
    .map((letter) => String.fromCodePoint(0x1f1e6 + letter.charCodeAt(0) - 65))
    .join('');
}

function normalizeText(text) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

function hasCountryAlias(message, alias) {
  const normalizedAlias = normalizeText(alias);
  if (!normalizedAlias) return false;
  if (normalizedAlias.length <= 2) return message.trim() === normalizedAlias;
  return ` ${message} `.includes(` ${normalizedAlias} `);
}

export function matchCountryVote(text, countries) {
  const rawText = String(text || '');
  const normalizedMessage = normalizeText(rawText);
  if (!normalizedMessage && !rawText) return null;

  const matchedCodes = new Set();
  for (const country of countries) {
    const code = String(country.code).toUpperCase();
    const aliases = [
      country.name,
      code,
      ISO3_CODES[code],
      ...(COUNTRY_ALIASES[code] || [])
    ].filter(Boolean);

    if (countryFlagEmoji(code) && rawText.includes(countryFlagEmoji(code))) {
      matchedCodes.add(code);
    }
    if (aliases.some((alias) => hasCountryAlias(normalizedMessage, alias))) {
      matchedCodes.add(code);
    }
  }

  if (matchedCodes.size !== 1) return null;
  const [matchedCode] = matchedCodes;
  return countries.find((country) => String(country.code).toUpperCase() === matchedCode) || null;
}

function readCount(counts, code) {
  const value = counts instanceof Map ? counts.get(code) : counts?.[code];
  return Number.isFinite(Number(value)) ? Number(value) : 0;
}

function shuffle(items, random) {
  const result = items.slice();
  for (let index = result.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [result[index], result[swapIndex]] = [result[swapIndex], result[index]];
  }
  return result;
}

function uniqueCountries(countries) {
  return [...new Map(countries.map((country) => [String(country.code).toUpperCase(), country])).values()];
}

export function chooseRegularCountries(countries, voteCounts, count = 5, random = Math.random) {
  const roster = uniqueCountries(countries);
  const targetCount = Math.max(0, Math.min(Math.floor(count), roster.length));
  const voted = roster
    .filter((country) => readCount(voteCounts, country.code) > 0)
    .sort((first, second) =>
      readCount(voteCounts, second.code) - readCount(voteCounts, first.code)
      || first.name.localeCompare(second.name)
    )
    .slice(0, targetCount);
  const selectedCodes = new Set(voted.map((country) => String(country.code).toUpperCase()));
  const remaining = shuffle(
    roster.filter((country) => !selectedCodes.has(String(country.code).toUpperCase())),
    random
  );
  return [...voted, ...remaining.slice(0, targetCount - voted.length)];
}

export function chooseGrandFinalCountries(countries, winCounts, maxCount = 6) {
  const roster = uniqueCountries(countries);
  const targetCount = Math.max(0, Math.min(Math.floor(maxCount), roster.length));
  return roster
    .filter((country) => readCount(winCounts, country.code) > 0)
    .sort((first, second) =>
      readCount(winCounts, second.code) - readCount(winCounts, first.code)
      || first.name.localeCompare(second.name)
    )
    .slice(0, targetCount);
}
