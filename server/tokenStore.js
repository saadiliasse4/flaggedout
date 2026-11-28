import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

function readEncryptionKey(value) {
  const key = Buffer.from(String(value || ''), 'base64');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be a base64-encoded 32-byte key.');
  }
  return key;
}

export function encryptTokenData(data, keyValue) {
  if (typeof data?.refreshToken !== 'string' || !data.refreshToken) {
    throw new Error('YouTube authorization data must contain a refresh token.');
  }
  const savedData = { refreshToken: data.refreshToken };
  if (data.videoId !== undefined) {
    if (typeof data.videoId !== 'string' || !data.videoId) {
      throw new Error('The saved YouTube video ID must be a non-empty string.');
    }
    savedData.videoId = data.videoId;
  }
  if (data.streamingEnabled !== undefined) {
    if (typeof data.streamingEnabled !== 'boolean') {
      throw new Error('The saved YouTube streaming state must be a boolean.');
    }
    savedData.streamingEnabled = data.streamingEnabled;
  }
  if (data.manualRestartRequired !== undefined) {
    if (typeof data.manualRestartRequired !== 'boolean') {
      throw new Error('The saved YouTube restart state must be a boolean.');
    }
    savedData.manualRestartRequired = data.manualRestartRequired;
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', readEncryptionKey(keyValue), iv);
  const encrypted = Buffer.concat([
    cipher.update(JSON.stringify(savedData), 'utf8'),
    cipher.final()
  ]);
  return [
    'v1',
    iv.toString('base64'),
    cipher.getAuthTag().toString('base64'),
    encrypted.toString('base64')
  ].join('.');
}

export function decryptTokenData(value, keyValue) {
  const [version, ivValue, tagValue, encryptedValue] = String(value).split('.');
  if (version !== 'v1' || !ivValue || !tagValue || !encryptedValue) {
    throw new Error('The saved YouTube authorization data is invalid.');
  }
  const decipher = createDecipheriv(
    'aes-256-gcm',
    readEncryptionKey(keyValue),
    Buffer.from(ivValue, 'base64')
  );
  decipher.setAuthTag(Buffer.from(tagValue, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, 'base64')),
    decipher.final()
  ]).toString('utf8');
  const data = JSON.parse(decrypted);
  if (typeof data.refreshToken !== 'string' || !data.refreshToken) {
    throw new Error('The saved YouTube authorization data is incomplete.');
  }
  if (data.videoId !== undefined && (typeof data.videoId !== 'string' || !data.videoId)) {
    throw new Error('The saved YouTube video ID is invalid.');
  }
  if (data.streamingEnabled !== undefined && typeof data.streamingEnabled !== 'boolean') {
    throw new Error('The saved YouTube streaming state is invalid.');
  }
  if (data.manualRestartRequired !== undefined && typeof data.manualRestartRequired !== 'boolean') {
    throw new Error('The saved YouTube restart state is invalid.');
  }
  return {
    refreshToken: data.refreshToken,
    ...(data.videoId ? { videoId: data.videoId } : {}),
    ...(data.streamingEnabled !== undefined ? { streamingEnabled: data.streamingEnabled } : {}),
    ...(data.manualRestartRequired !== undefined ? { manualRestartRequired: data.manualRestartRequired } : {})
  };
}

export async function loadTokenData(path, key) {
  try {
    const encrypted = await readFile(path, 'utf8');
    return decryptTokenData(encrypted, key);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export async function saveTokenData(path, key, data) {
  const directory = dirname(path);
  await mkdir(directory, { recursive: true });
  const temporaryPath = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    await writeFile(temporaryPath, encryptTokenData(data, key), { mode: 0o600 });
    await rename(temporaryPath, path);
  } finally {
    await rm(temporaryPath, { force: true });
  }
}

export async function deleteTokenData(path) {
  await rm(path, { force: true });
}
