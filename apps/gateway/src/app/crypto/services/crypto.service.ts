import { cryptoConfig } from '@chat-app/config';
import { ErrorCodes } from '@chat-app/shared-constants';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import {
  constants,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
} from 'crypto';

import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import {
  DEV_RSA_MODULUS_BITS,
  MAX_ENCRYPTED_PASSWORD_LENGTH,
  MIN_RSA_MODULUS_BITS,
} from '../constants/crypto.constants';

const OAEP = {
  padding: constants.RSA_PKCS1_OAEP_PADDING,
  oaepHash: 'sha256',
} as const;

/**
 * Holds the RSA key pair used to protect passwords in transit. Clients fetch
 * the public key, encrypt with RSA-OAEP (SHA-256) and send base64 ciphertext;
 * only this service can read it.
 */
@Injectable()
export class CryptoService {
  private readonly logger = new Logger(CryptoService.name);
  private readonly privateKey: string;
  readonly publicKey: string;

  constructor(
    @Inject(cryptoConfig.KEY)
    config: ConfigType<typeof cryptoConfig>,
  ) {
    const keys = this.resolveKeyPair(config.privateKey, config.publicKey);
    this.privateKey = keys.privateKey;
    this.publicKey = keys.publicKey;
  }

  /**
   * Decrypts a client-encrypted password. Returns null for anything that is
   * not valid ciphertext for this key, so callers can treat it like a wrong
   * password without revealing why it failed.
   */
  decryptPassword(encrypted: unknown): string | null {
    if (
      typeof encrypted !== 'string' ||
      !encrypted ||
      encrypted.length > MAX_ENCRYPTED_PASSWORD_LENGTH
    ) {
      return null;
    }
    try {
      const plain = privateDecrypt(
        { key: this.privateKey, ...OAEP },
        Buffer.from(this.normalizeBase64(encrypted), 'base64'),
      ).toString('utf8');
      return plain || null;
    } catch {
      return null;
    }
  }

  /**
   * Decrypts a password that is about to be stored (register, reset, change).
   * Unlike login there is nothing to hide, so unreadable input is a 400.
   */
  requirePassword(encrypted: unknown): string {
    const plain = this.decryptPassword(encrypted);
    if (!plain) {
      throw CustomExceptionFactory.create(ErrorCodes.UNREADABLE_PASSWORD);
    }
    return plain;
  }

  /** Encrypts with the public key; used by the dev-only Swagger helper. */
  encryptPassword(plain: string): string {
    return publicEncrypt(
      { key: this.publicKey, ...OAEP },
      Buffer.from(plain, 'utf8'),
    ).toString('base64');
  }

  private normalizeBase64(value: string): string {
    const normalized = value
      .trim()
      .replace(/\s/g, '')
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    return normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  }

  private resolveKeyPair(
    privateKey?: string,
    publicKey?: string,
  ): { privateKey: string; publicKey: string } {
    if (privateKey) {
      return this.validateKeyPair(privateKey, publicKey);
    }

    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'RSA_PRIVATE_KEY (or RSA_PRIVATE_KEY_PATH) must be set in production for password encryption.',
      );
    }

    this.logger.warn(
      'RSA_PRIVATE_KEY is not set: generated a temporary key pair for this process. ' +
        'Logins still work, but set RSA_PRIVATE_KEY/RSA_PUBLIC_KEY to keep keys stable across restarts and instances.',
    );
    const generated = generateKeyPairSync('rsa', {
      modulusLength: DEV_RSA_MODULUS_BITS,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    return generated;
  }

  private validateKeyPair(
    privateKeyPem: string,
    publicKeyPem?: string,
  ): { privateKey: string; publicKey: string } {
    const keyObject = createPrivateKey({ key: privateKeyPem, format: 'pem' });
    const bits = keyObject.asymmetricKeyDetails?.modulusLength ?? 0;
    if (keyObject.asymmetricKeyType !== 'rsa' || bits < MIN_RSA_MODULUS_BITS) {
      throw new Error(
        `RSA_PRIVATE_KEY must be an RSA key of at least ${MIN_RSA_MODULUS_BITS} bits.`,
      );
    }

    const derivedPublic = createPublicKey(keyObject)
      .export({ type: 'spki', format: 'pem' })
      .toString();
    if (publicKeyPem) {
      const configuredPublic = createPublicKey({
        key: publicKeyPem,
        format: 'pem',
      })
        .export({ type: 'spki', format: 'pem' })
        .toString();
      if (configuredPublic !== derivedPublic) {
        throw new Error(
          'RSA_PRIVATE_KEY and RSA_PUBLIC_KEY do not form a matching key pair.',
        );
      }
    }
    return { privateKey: privateKeyPem, publicKey: derivedPublic };
  }
}
