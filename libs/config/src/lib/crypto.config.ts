import * as fs from 'fs';

import { registerAs } from '@nestjs/config';

/** Accepts PEM with real newlines, escaped "\n" sequences or CRLF. */
export const normalizePem = (value: string): string =>
  value.replace(/\\n/g, '\n').replace(/\r\n?/g, '\n').trim();

const readPem = (inline?: string, filePath?: string): string | undefined => {
  if (inline) {
    return normalizePem(inline);
  }
  if (filePath) {
    return normalizePem(fs.readFileSync(filePath, 'utf8'));
  }
  return undefined;
};

export default registerAs('crypto', () => ({
  privateKey: readPem(
    process.env.RSA_PRIVATE_KEY,
    process.env.RSA_PRIVATE_KEY_PATH,
  ),
  publicKey: readPem(
    process.env.RSA_PUBLIC_KEY,
    process.env.RSA_PUBLIC_KEY_PATH,
  ),
}));
