import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import type { Config } from '../config.js';

export type SecretName = 'mail-password' | 'expo-token';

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

  seal(name: SecretName, plain: string): { sealed: string; keyMark: string } {
    if (!this.current) throw new Error('Nothing can be encrypted without NOTIFY_SETTINGS_KEY');
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv(ALGORITHM, this.current.bytes, nonce, { authTagLength: TAG_BYTES });
    // The name is checked when opening: one secret can't be put in the
    // other's place.
    cipher.setAAD(Buffer.from(name));
    const text = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return {
      sealed: Buffer.concat([nonce, cipher.getAuthTag(), text]).toString('base64url'),
      keyMark: this.current.mark,
    };
  }

  // Null when no key fits, or when it isn't what was sealed.
  open(name: SecretName, sealed: string, keyMark: string): string | null {
    const key = this.keys.find(({ mark }) => mark === keyMark);
    const bytes = Buffer.from(sealed, 'base64url');
    if (!key || bytes.length < NONCE_BYTES + TAG_BYTES) return null;
    const decipher = createDecipheriv(ALGORITHM, key.bytes, bytes.subarray(0, NONCE_BYTES), {
      authTagLength: TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(name));
    decipher.setAuthTag(bytes.subarray(NONCE_BYTES, NONCE_BYTES + TAG_BYTES));
    const text = decipher.update(bytes.subarray(NONCE_BYTES + TAG_BYTES));
    try {
      return Buffer.concat([text, decipher.final()]).toString('utf8');
    } catch {
      // The tag doesn't fit: another key, another name or changed bytes.
      return null;
    }
  }

  isCurrent(keyMark: string): boolean {
    return this.current?.mark === keyMark;
  }
}

function toKey(variable: string): Key {
  return {
    mark: createHash('sha256').update(variable).digest('hex').slice(0, 8),
    bytes: Buffer.from(hkdfSync('sha256', variable, '', 'notify settings', 32)),
  };
}
