import * as argon2 from 'argon2';
import { createHash, timingSafeEqual } from 'crypto';

/**
 * Argon2id (OWASP's first choice for password storage). The library defaults
 * are used: 64 MiB memory, 3 iterations, parallelism 4.
 */
const ARGON2_OPTIONS = { type: argon2.argon2id } as const;

/** Hashes written before Argon2: "<hex salt>:<hex sha256(salt + password)>". */
const LEGACY_SHA256_HASH = /^[0-9a-f]{32}:[0-9a-f]{64}$/i;

export interface PasswordCheck {
  valid: boolean;
  /** True when the stored hash is legacy or weaker than the current options. */
  needsRehash: boolean;
}

export class PasswordHash {
  private static dummyHash?: Promise<string>;

  static hash(password: string): Promise<string> {
    return argon2.hash(password, ARGON2_OPTIONS);
  }

  /**
   * Spends about as long as a real check. Used when the account does not
   * exist, so response time does not reveal which emails are registered.
   */
  static async verifyDummy(password: string): Promise<void> {
    PasswordHash.dummyHash ??= PasswordHash.hash('relayflow-timing-dummy');
    await argon2
      .verify(await PasswordHash.dummyHash, password)
      .catch(() => false);
  }

  /**
   * Checks a password against a stored Argon2 or legacy SHA-256 hash. A valid
   * password whose hash needs upgrading should be re-hashed by the caller.
   */
  static async verify(
    password: string,
    storedHash: string | null | undefined,
  ): Promise<PasswordCheck> {
    if (!storedHash) {
      return { valid: false, needsRehash: false };
    }
    if (LEGACY_SHA256_HASH.test(storedHash)) {
      return {
        valid: PasswordHash.verifyLegacy(password, storedHash),
        needsRehash: true,
      };
    }
    try {
      const valid = await argon2.verify(storedHash, password);
      return {
        valid,
        // Compares version, memory, iterations and parallelism with the defaults.
        needsRehash: valid && argon2.needsRehash(storedHash),
      };
    } catch {
      // Unrecognised hash format.
      return { valid: false, needsRehash: false };
    }
  }

  private static verifyLegacy(password: string, storedHash: string): boolean {
    const [salt, expected] = storedHash.split(':');
    const actual = createHash('sha256')
      .update(salt + password)
      .digest();
    const expectedBytes = Buffer.from(expected, 'hex');
    return (
      actual.length === expectedBytes.length &&
      timingSafeEqual(actual, expectedBytes)
    );
  }
}
