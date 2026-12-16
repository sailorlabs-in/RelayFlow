import ApiRequest from './ApiRequest';

/**
 * Encrypts a password for the auth endpoints. The gateway publishes an RSA
 * public key; the password is encrypted with RSA-OAEP (SHA-256) and sent as
 * base64, so it never travels in plain text. The key is fetched on every call
 * so a rotated server key is picked up immediately.
 */
export async function encryptPassword(password: string): Promise<string> {
  const response = await ApiRequest('/crypto/public-key', 'get', {}, false);
  const publicKeyPem: string | undefined = response?.data?.publicKey;
  if (!publicKeyPem) {
    throw new Error('Could not load the encryption key. Please try again.');
  }

  // WebCrypto exists only in secure contexts (https or localhost); plain-http
  // LAN addresses fall back to node-forge, loaded on demand.
  if (globalThis.crypto?.subtle) {
    return encryptWithWebCrypto(publicKeyPem, password);
  }
  return encryptWithForge(publicKeyPem, password);
}

async function encryptWithWebCrypto(
  publicKeyPem: string,
  password: string,
): Promise<string> {
  const der = pemToArrayBuffer(publicKeyPem);
  const key = await globalThis.crypto.subtle.importKey(
    'spki',
    der,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    false,
    ['encrypt'],
  );
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: 'RSA-OAEP' },
    key,
    new TextEncoder().encode(password),
  );
  return arrayBufferToBase64(ciphertext);
}

async function encryptWithForge(
  publicKeyPem: string,
  password: string,
): Promise<string> {
  const forge = (await import('node-forge')).default;
  const publicKey = forge.pki.publicKeyFromPem(publicKeyPem);
  const encrypted = publicKey.encrypt(
    forge.util.encodeUtf8(password),
    'RSA-OAEP',
    {
      md: forge.md.sha256.create(),
      mgf1: { md: forge.md.sha256.create() },
    },
  );
  return forge.util.encode64(encrypted);
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const base64 = pem
    .replace(/-----(BEGIN|END) PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}
