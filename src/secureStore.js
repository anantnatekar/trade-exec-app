'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_FILE = path.join(__dirname, '..', 'data', 'robinhood-auth.enc.json');
const ALGO = 'aes-256-gcm';

function getKey(env = process.env) {
  const raw = env.TOKEN_ENCRYPTION_KEY;
  if (!raw) {
    throw new Error(
      'TOKEN_ENCRYPTION_KEY is not set. Generate one with: ' +
      `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))" ` +
      'and add it to .env before connecting a brokerage.'
    );
  }
  const key = Buffer.from(raw, 'hex');
  if (key.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be a 64-character hex string (32 bytes).');
  }
  return key;
}

class SecureStore {
  constructor(env = process.env) {
    this._key = getKey(env);
    this._data = this._load();
  }

  _load() {
    try {
      const raw = fs.readFileSync(DATA_FILE, 'utf8');
      const { iv, authTag, ciphertext } = JSON.parse(raw);
      const decipher = crypto.createDecipheriv(ALGO, this._key, Buffer.from(iv, 'hex'));
      decipher.setAuthTag(Buffer.from(authTag, 'hex'));
      const decrypted = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'hex')), decipher.final()]);
      return JSON.parse(decrypted.toString('utf8'));
    } catch {
      return {};
    }
  }

  _persist() {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGO, this._key, iv);
    const plaintext = Buffer.from(JSON.stringify(this._data), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const authTag = cipher.getAuthTag();
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify({ iv: iv.toString('hex'), authTag: authTag.toString('hex'), ciphertext: ciphertext.toString('hex') })
    );
  }

  get(key) { return this._data[key]; }
  set(key, value) { this._data[key] = value; this._persist(); }
  delete(key) { delete this._data[key]; this._persist(); }
  clear() { this._data = {}; this._persist(); }
}

module.exports = { SecureStore };
