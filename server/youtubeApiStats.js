import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export const DAILY_QUOTA_LIMIT = 10_000;

function getPacificDateKey(timestamp) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(timestamp);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function initialState(dateKey) {
  return {
    dateKey,
    totalRequests: 0,
    dailyRequests: 0,
    dailyQuotaUnits: 0,
    requestsByMethod: {},
    reconnections: 0,
    messagesReceived: 0,
    quotaBlockedDate: null
  };
}

export class YouTubeApiStats {
  constructor({ filePath, now = Date.now }) {
    this.filePath = filePath;
    this.now = now;
    this.state = initialState(getPacificDateKey(now()));
    this.writeQueue = Promise.resolve();
    this.pendingWrite = null;
  }

  async load() {
    let saved;
    try {
      saved = JSON.parse(await readFile(this.filePath, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return;
      throw new Error(`Could not load YouTube API statistics: ${error.message}`);
    }

    if (
      !saved
      || typeof saved.dateKey !== 'string'
      || !Number.isSafeInteger(saved.totalRequests)
      || !Number.isSafeInteger(saved.dailyRequests)
      || !Number.isSafeInteger(saved.dailyQuotaUnits)
      || !Number.isSafeInteger(saved.reconnections)
      || !Number.isSafeInteger(saved.messagesReceived)
      || !saved.requestsByMethod
      || typeof saved.requestsByMethod !== 'object'
    ) {
      throw new Error('Saved YouTube API statistics have an invalid format.');
    }
    this.state = { ...initialState(saved.dateKey), ...saved };
    this.rollDay();
  }

  rollDay() {
    const dateKey = getPacificDateKey(this.now());
    if (this.state.dateKey === dateKey) return false;
    this.state = {
      ...initialState(dateKey),
      totalRequests: this.state.totalRequests,
      reconnections: this.state.reconnections,
      messagesReceived: this.state.messagesReceived
    };
    this.scheduleWrite();
    return true;
  }

  canRequest(units) {
    this.rollDay();
    return this.state.quotaBlockedDate !== this.state.dateKey
      && this.state.dailyQuotaUnits + units <= DAILY_QUOTA_LIMIT;
  }

  recordRequest(method, units) {
    this.rollDay();
    this.state.totalRequests += 1;
    this.state.dailyRequests += 1;
    this.state.dailyQuotaUnits += units;
    this.state.requestsByMethod[method] = (this.state.requestsByMethod[method] || 0) + 1;
    this.scheduleWrite();
  }

  recordReconnection() {
    this.rollDay();
    this.state.reconnections += 1;
    this.scheduleWrite();
  }

  recordMessages(count) {
    if (count <= 0) return;
    this.rollDay();
    this.state.messagesReceived += count;
    this.scheduleWrite();
  }

  markQuotaExceeded() {
    this.rollDay();
    this.state.quotaBlockedDate = this.state.dateKey;
    this.scheduleWrite();
  }

  isQuotaBlocked() {
    this.rollDay();
    return this.state.quotaBlockedDate === this.state.dateKey
      || this.state.dailyQuotaUnits >= DAILY_QUOTA_LIMIT;
  }

  snapshot(connectionUptimeSeconds = 0) {
    this.rollDay();
    return {
      connectionMethod: 'gRPC Streaming',
      totalRequests: this.state.totalRequests,
      dailyRequests: this.state.dailyRequests,
      estimatedDailyQuotaUsage: this.state.dailyQuotaUnits,
      dailyQuotaLimit: DAILY_QUOTA_LIMIT,
      remainingEstimatedQuota: Math.max(0, DAILY_QUOTA_LIMIT - this.state.dailyQuotaUnits),
      requestsByMethod: { ...this.state.requestsByMethod },
      reconnections: this.state.reconnections,
      messagesReceived: this.state.messagesReceived,
      connectionUptimeSeconds,
      quotaBlocked: this.isQuotaBlocked()
    };
  }

  scheduleWrite() {
    if (this.pendingWrite) return;
    this.pendingWrite = setTimeout(() => {
      this.pendingWrite = null;
      const contents = JSON.stringify(this.state);
      this.writeQueue = this.writeQueue.then(async () => {
        await mkdir(dirname(this.filePath), { recursive: true });
        const temporaryPath = `${this.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
        try {
          await writeFile(temporaryPath, contents, { mode: 0o600 });
          await rename(temporaryPath, this.filePath);
        } finally {
          await rm(temporaryPath, { force: true });
        }
      }).catch((error) => {
        console.error('Could not persist YouTube API statistics.', error);
      });
    }, 250);
    this.pendingWrite.unref?.();
  }

  async flush() {
    if (this.pendingWrite) {
      clearTimeout(this.pendingWrite);
      this.pendingWrite = null;
      const contents = JSON.stringify(this.state);
      this.writeQueue = this.writeQueue.then(async () => {
        await mkdir(dirname(this.filePath), { recursive: true });
        const temporaryPath = `${this.filePath}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
        try {
          await writeFile(temporaryPath, contents, { mode: 0o600 });
          await rename(temporaryPath, this.filePath);
        } finally {
          await rm(temporaryPath, { force: true });
        }
      });
    }
    await this.writeQueue;
  }
}
