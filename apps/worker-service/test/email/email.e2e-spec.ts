import {
  createWorkerApp,
  mailMock,
  QueueNames,
  templateMock,
  type WorkerApp,
} from '../utils/worker-app';

const FROM_ADDRESS = process.env.SMTP_USER as string;
const FRONTEND_URL = process.env.FRONTEND_URL as string;

describe('Email processor (e2e)', () => {
  let w: WorkerApp;

  beforeAll(async () => {
    w = await createWorkerApp();
  });

  afterAll(async () => {
    await w.close();
  });

  beforeEach(() => {
    mailMock.reset();
    templateMock.reset();
  });

  afterEach(() => jest.restoreAllMocks());

  const lastMail = () => mailMock.sent[mailMock.sent.length - 1];

  it('creates one SMTP transport from the SMTP_* settings at startup', () => {
    expect(mailMock.transports).toContainEqual({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT),
      secure: true,
      auth: { user: FROM_ADDRESS, pass: process.env.SMTP_PASS },
    });
  });

  describe('send-verification-email', () => {
    it('renders the verification template with the OTP and the expiry in IST', async () => {
      const expiresAt = '2026-12-17T10:00:00.000Z';

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-verification-email',
        {
          email: 'verify@relayflow.test',
          displayName: 'Vera Fy',
          otp: '482913',
          expiresAt,
        },
      );

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { success: true },
      });
      expect(templateMock.requested).toEqual([
        expect.stringMatching(/assets[\\/]templates[\\/]verification\.ejs$/),
      ]);
      const mail = lastMail();
      expect(mail).toMatchObject({
        from: `"RelayFlow" <${FROM_ADDRESS}>`,
        to: 'verify@relayflow.test',
        subject: '🔑 Verify Your RelayFlow Account',
      });
      expect(mail.html).toContain('<strong>Vera Fy</strong>');
      expect(mail.html).toContain('482913');
      // 10:00 UTC is 3:30 PM in Asia/Kolkata.
      expect(mail.html).toMatch(/Dec 17, 2026,\s3:30\sPM/);
    });

    it('fails the job when SMTP rejects the message', async () => {
      mailMock.failNext = true;

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-verification-email',
        {
          email: 'smtp-down@relayflow.test',
          displayName: 'Down',
          otp: '000000',
          expiresAt: new Date().toISOString(),
        },
        { attempts: 1 },
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'SMTP unavailable (e2e stub)',
      });
      expect(mailMock.sent).toHaveLength(0);
    });

    it('fails the job without sending when the template cannot be rendered', async () => {
      templateMock.failNext = true;

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-verification-email',
        {
          email: 'no-template@relayflow.test',
          displayName: 'Nope',
          otp: '111111',
          expiresAt: new Date().toISOString(),
        },
        { attempts: 1 },
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'template render failed (e2e stub)',
      });
      expect(mailMock.sent).toHaveLength(0);
    });

    it('retries a failed send with the queue backoff and succeeds on the next attempt', async () => {
      mailMock.failNext = true;

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-verification-email',
        {
          email: 'retry@relayflow.test',
          displayName: 'Retry',
          otp: '222222',
          expiresAt: new Date().toISOString(),
        },
        { attempts: 2, backoff: { type: 'fixed', delay: 50 } },
      );

      expect(outcome.state).toBe('completed');
      expect(outcome.job.id).toBeDefined();
      const job = await w
        .queue(QueueNames.EMAILS)
        .getJob(outcome.job.id as string);
      expect(job?.attemptsMade).toBe(2);
      expect(mailMock.sent.map((mail) => mail.to)).toEqual([
        'retry@relayflow.test',
      ]);
    });
  });

  describe('send-2fa-email', () => {
    it('renders the two-factor template with the code', async () => {
      const outcome = await w.run(QueueNames.EMAILS, 'send-2fa-email', {
        email: 'twofa@relayflow.test',
        displayName: 'Two Factor',
        otp: '735102',
      });

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { success: true },
      });
      expect(templateMock.requested[0]).toMatch(/two-factor\.ejs$/);
      const mail = lastMail();
      expect(mail).toMatchObject({
        from: `"RelayFlow Security" <${FROM_ADDRESS}>`,
        to: 'twofa@relayflow.test',
        subject: '🔒 Your RelayFlow 2FA Security Code',
      });
      expect(mail.html).toContain('<strong>Two Factor</strong>');
      expect(mail.html).toContain('735102');
    });

    it('fails the job when SMTP rejects the message', async () => {
      mailMock.failNext = true;

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-2fa-email',
        { email: 'twofa-down@relayflow.test', displayName: 'X', otp: '1' },
        { attempts: 1 },
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'SMTP unavailable (e2e stub)',
      });
    });
  });

  describe('send-reset-password-email', () => {
    it('renders the forgot-password template with a link to the frontend', async () => {
      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-reset-password-email',
        {
          email: 'reset@relayflow.test',
          displayName: 'Reset Me',
          token: 'reset-token-123',
        },
      );

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { success: true },
      });
      expect(templateMock.requested[0]).toMatch(/forgot-password\.ejs$/);
      const mail = lastMail();
      expect(mail).toMatchObject({
        from: `"RelayFlow Help" <${FROM_ADDRESS}>`,
        to: 'reset@relayflow.test',
        subject: '🔄 Reset Your RelayFlow Password',
      });
      const link = `${FRONTEND_URL}?token=reset-token-123`;
      expect(mail.html).toContain(`href="${link}"`);
      expect(mail.html).toContain(`>${link}</a>`);
      expect(mail.html).toContain('<strong>Reset Me</strong>');
    });

    it('fails the job when SMTP rejects the message', async () => {
      mailMock.failNext = true;

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-reset-password-email',
        { email: 'reset-down@relayflow.test', displayName: 'X', token: 't' },
        { attempts: 1 },
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'SMTP unavailable (e2e stub)',
      });
    });
  });

  describe('send-ownership-transfer-email', () => {
    it('renders the ownership-transfer template with the group and accept link', async () => {
      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-ownership-transfer-email',
        {
          email: 'owner@relayflow.test',
          displayName: 'New Owner',
          groupName: 'Rocket Club',
          token: 'transfer-token-9',
        },
      );

      expect(outcome).toMatchObject({
        state: 'completed',
        result: { success: true },
      });
      expect(templateMock.requested[0]).toMatch(/ownership-transfer\.ejs$/);
      const mail = lastMail();
      expect(mail).toMatchObject({
        from: `"RelayFlow" <${FROM_ADDRESS}>`,
        to: 'owner@relayflow.test',
        subject: '👑 Transfer of Ownership for "Rocket Club"',
      });
      expect(mail.html).toContain('<strong>Rocket Club</strong>');
      expect(mail.html).toContain(
        `href="${FRONTEND_URL}/accept-transfer?token=transfer-token-9"`,
      );
      expect(mail.html).toContain('<strong>New Owner</strong>');
    });

    it('escapes HTML in user-provided values', async () => {
      await w.run(QueueNames.EMAILS, 'send-ownership-transfer-email', {
        email: 'owner2@relayflow.test',
        displayName: '<img src=x onerror=alert(1)>',
        groupName: '<b>Group</b>',
        token: 'abc',
      });

      const mail = lastMail();
      expect(mail.html).not.toContain('<img src=x');
      expect(mail.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
      expect(mail.html).toContain('&lt;b&gt;Group&lt;/b&gt;');
    });

    it('fails the job when SMTP rejects the message', async () => {
      mailMock.failNext = true;

      const outcome = await w.run(
        QueueNames.EMAILS,
        'send-ownership-transfer-email',
        {
          email: 'owner-down@relayflow.test',
          displayName: 'X',
          groupName: 'G',
          token: 't',
        },
        { attempts: 1 },
      );

      expect(outcome).toMatchObject({
        state: 'failed',
        failedReason: 'SMTP unavailable (e2e stub)',
      });
    });
  });

  it('completes unknown job names without sending anything', async () => {
    const outcome = await w.run(QueueNames.EMAILS, 'send-carrier-pigeon', {
      email: 'nobody@relayflow.test',
    });

    expect(outcome).toMatchObject({
      state: 'completed',
      result: { success: false, reason: 'unknown job name' },
    });
    expect(mailMock.sent).toHaveLength(0);
    expect(templateMock.requested).toHaveLength(0);
  });
});
