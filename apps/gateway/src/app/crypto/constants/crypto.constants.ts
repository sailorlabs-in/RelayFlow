/** RSA modulus size for keys generated or accepted by the gateway. */
export const MIN_RSA_MODULUS_BITS = 2048;

/** Bits used for the throwaway key pair generated in development. */
export const DEV_RSA_MODULUS_BITS = 4096;

/** Upper bound on base64 ciphertext accepted from clients (4096-bit key = 684 chars). */
export const MAX_ENCRYPTED_PASSWORD_LENGTH = 2048;

export const UNREADABLE_PASSWORD_MESSAGE =
  '❌ Password could not be read. Please try again.';

export const ENCRYPTED_PASSWORD_STEPS =
  'The password is never sent in plain text. Fetch the PEM public key from GET /api/crypto/public-key, encrypt the UTF-8 password with RSA-OAEP using SHA-256, and send the ciphertext base64-encoded in `password`. Encrypt again on every submit.';
