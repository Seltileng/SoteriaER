import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

/** Load a 32-byte key from a 64-char hex or base64 env value. */
export function loadEncryptionKey(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  let key;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    key = Buffer.from(raw, 'hex');
  } else {
    key = Buffer.from(raw, 'base64');
  }
  return key.length === 32 ? key : null;
}

export function createCipher(key) {
  if (!Buffer.isBuffer(key) || key.length !== 32) {
    throw Object.assign(
      new Error(
        'Data encryption is not configured. Set SOTERIA_ENCRYPTION_KEY to a 32-byte key.',
      ),
      { status: 503 },
    );
  }

  function encryptBuffer(buffer) {
    const iv = randomBytes(12);
    const cipher = createCipheriv(ALGORITHM, key, iv);
    const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
    const tag = cipher.getAuthTag();
    return Buffer.concat([Buffer.from(`${VERSION}:`), iv, tag, encrypted]);
  }

  function decryptBuffer(payload) {
    const raw = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
    if (!raw.subarray(0, VERSION.length + 1).equals(Buffer.from(`${VERSION}:`))) {
      throw new Error('Encrypted payload has an unknown format.');
    }
    const iv = raw.subarray(VERSION.length + 1, VERSION.length + 13);
    const tag = raw.subarray(VERSION.length + 13, VERSION.length + 29);
    const ciphertext = raw.subarray(VERSION.length + 29);
    const decipher = createDecipheriv(ALGORITHM, key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  return {
    encryptBuffer,
    decryptBuffer,
    encryptText(text) {
      return encryptBuffer(Buffer.from(String(text), 'utf8')).toString('base64');
    },
    decryptText(encoded) {
      return decryptBuffer(Buffer.from(String(encoded || ''), 'base64')).toString('utf8');
    },
  };
}

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}
