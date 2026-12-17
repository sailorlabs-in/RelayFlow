import { basename, join } from 'path';

/**
 * State for the stand-ins of the worker's outside world. worker-app.ts wires
 * them in with jest.mock before AppModule is loaded, so the processors pick
 * them up when they `import * as nodemailer` / `import * as ejs`.
 */

export interface SentMail {
  from: string;
  to: string;
  subject: string;
  html: string;
}

/** Nodemailer stand-in: records every message instead of talking SMTP. */
export const mailMock = {
  /** Options passed to nodemailer.createTransport. */
  transports: [] as Array<Record<string, unknown>>,
  sent: [] as SentMail[],
  /** Makes the next sendMail call reject. */
  failNext: false,
  reset(): void {
    this.sent.length = 0;
    this.failNext = false;
  },
};

export function createTransportStub(options: Record<string, unknown>) {
  mailMock.transports.push(options);
  return {
    async sendMail(mail: SentMail) {
      if (mailMock.failNext) {
        mailMock.failNext = false;
        throw new Error('SMTP unavailable (e2e stub)');
      }
      mailMock.sent.push(mail);
      return { messageId: `<e2e-${mailMock.sent.length}@relayflow.test>` };
    },
    async verify() {
      return true;
    },
    close(): void {
      /* nothing to release */
    },
  };
}

/** Where the EJS templates live in the source tree. */
export const TEMPLATES_DIR = join(__dirname, '../../src/assets/templates');

/**
 * The email processor resolves templates next to the bundled main.js
 * (dist/assets/templates, copied there by the webpack build). From source,
 * that path does not exist, so renders are redirected to src/assets/templates
 * while the requested path is recorded for assertions.
 */
export const templateMock = {
  requested: [] as string[],
  /** Makes the next render reject. */
  failNext: false,
  reset(): void {
    this.requested.length = 0;
    this.failNext = false;
  },
};

export function renderFileStub(
  actualRenderFile: (path: string, data: object) => Promise<string>,
) {
  return (path: string, data: object): Promise<string> => {
    templateMock.requested.push(path);
    if (templateMock.failNext) {
      templateMock.failNext = false;
      return Promise.reject(new Error('template render failed (e2e stub)'));
    }
    return actualRenderFile(join(TEMPLATES_DIR, basename(path)), data);
  };
}
