import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import type { Config } from '../config.js';

// What is encrypted, and what it is only good for. A mail password opens for
// the server and user it was entered for: whoever can only write to the
// database can't have it sent to a server of their own. The port isn't part
// of it: it leads to the same server, and tests point it at a fake one. An
// account's secret opens for that account only. Without an account: the
// settings of the whole installation.
export type Secret =
  | { name: 'mail-password'; account: string; host: string; user: string }
  | { name: 'expo-token'; account: string }
  | { name: 'mail-password'; account?: undefined; host: string; user: string }
  | { name: 'expo-token'; account?: undefined };

const ALGORITHM = 'aes-256-gcm';
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

interface Key {
  mark: string;
  bytes: Buffer;
}

// Encrypts the secrets saved on the admin page, so that a copy of the
// database alone doesn't give them away (ADR 0005). Stored as
// base64url(nonce + tag + text), beside a mark that says which key it was.
export class SecretBox {
  private readonly current: Key | null;
  private readonly keys: readonly Key[];

  constructor(keys: Config['settingsKeys']) {
    this.current = keys && toKey(keys.current);
    this.keys = [this.current, keys?.previous ? toKey(keys.previous) : null].filter((key) => key !== null);
  }

  seal(secret: Secret, plain: string): { sealed: string; keyMark: string } {
    if (!this.current) throw new Error('Nothing can be encrypted without NOTIFY_SETTINGS_KEY');
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.current.bytes, nonce, { authTagLength: TAG_BYTES });
    cipher.setAAD(boundTo(secret));
    const text = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return {
      sealed: Buffer.concat([nonce, cipher.getAuthTag(), text]).toString('base64url'),
      keyMark: this.current.mark,
    };
  }

  // Null when no key fits, or when it isn't what was sealed.
  open(secret: Secret, sealed: string, keyMark: string): string | null {
    const key = this.keys.find(({ mark }) => mark === keyMark);
    const bytes = Buffer.from(sealed, 'base64url');
    if (!key || bytes.length < NONCE_BYTES + TAG_BYTES) return null;
    const decipher = createDecipheriv(ALGORITHM, key.bytes, bytes.subarray(0, NONCE_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(boundTo(secret));
    decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
    const text = decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES));
    try {
      return Buffer.concat([text, decipher.final()]).toString('utf8');
    } catch {
      // The tag doesn't fit: another key, another secret, server or
      // user, or changed bytes.
      return null;
    }
  }

  isCurrent(keyMark: string): boolean {
    return this.current?.mark === keyMark;
  }
}

// Checked when opening. As a JSON list, so that no two accounts look alike.
function boundTo(secret: Secret): Buffer {
  const { name, account } = secret;
  if (account === undefined) {
    return Buffer.from(name === 'mail-password' ? JSON.stringify([name, secret.host, secret.user]) : name);
  }
  return Buffer.from(
    JSON.stringify(name === 'mail-password' ? [name, account, secret.host, secret.user] : [name, account]),
  );
}

function toKey(variable: string): Key {
  return {
    mark: createHash('sha256').update(variable).digest('hex').slice(0, 8),
    bytes: Buffer.from(hkdfSync('sha256', variable, '', 'notify settings', 32)),
  };
}
