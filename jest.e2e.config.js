/**
 * End-to-end suites for the gateway and the worker service.
 *
 *   npm run test:e2e               every suite, with coverage and thresholds
 *   npm run test:e2e -- <pattern>  only matching spec files
 *
 * Each suite boots the real Nest application against a throwaway Postgres
 * database and a dedicated Redis DB (see .env.test.example). External services
 * (SMTP, vibe-message push, the storage bucket) are stubbed.
 */

const swcConfig = {
  swcrc: false,
  sourceMaps: 'inline',
  module: { type: 'commonjs' },
  jsc: {
    target: 'es2021',
    keepClassNames: true,
    parser: { syntax: 'typescript', decorators: true },
    transform: {
      legacyDecorator: true,
      decoratorMetadata: true,
      useDefineForClassFields: false,
    },
  },
};

const lib = (path) => `<rootDir>/libs/${path}/src/index.ts`;

module.exports = {
  displayName: 'e2e',
  rootDir: '.',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/apps/*/test/**/*.e2e-spec.ts'],
  transform: { '^.+\\.ts$': ['@swc/jest', swcConfig] },
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    // Libraries resolve to source so coverage and stack traces point at it.
    '^@chat-app/common$': lib('common'),
    '^@chat-app/config$': lib('config'),
    '^@chat-app/logger$': lib('logger'),
    '^@chat-app/shared-constants$': lib('shared-constants'),
    '^@chat-app/queues$': lib('modules/queues'),
    '^@chat-app/redis$': lib('modules/redis'),
    '^@chat-app/database$': lib('persistence/database'),
    // Push notifications never leave the machine.
    '^vibe-message$': '<rootDir>/tools/e2e/mocks/vibe-message.ts',
  },
  setupFiles: ['<rootDir>/tools/e2e/load-env.ts'],
  globalSetup: '<rootDir>/tools/e2e/global-setup.ts',
  globalTeardown: '<rootDir>/tools/e2e/global-teardown.ts',
  // Suites share one database and Redis DB: run them one at a time.
  maxWorkers: 1,
  testTimeout: 30000,
  forceExit: true,

  coverageProvider: 'v8',
  coverageDirectory: '<rootDir>/coverage/e2e',
  coverageReporters: ['text', 'text-summary', 'lcov', 'json-summary'],
  collectCoverageFrom: [
    'apps/gateway/src/**/*.ts',
    'apps/worker-service/src/**/*.ts',
    'libs/common/src/**/*.ts',
    'libs/modules/redis/src/**/*.ts',
    'libs/persistence/database/src/lib/database.service.ts',
  ],
  // Same exclusions as the reference suite: wiring, declarations and data
  // shapes carry no behaviour worth measuring.
  coveragePathIgnorePatterns: [
    '/node_modules/',
    '/main\\.ts$',
    '\\.module\\.ts$',
    '\\.entity\\.ts$',
    '/index\\.ts$',
    '/dtos/',
    '/types/',
    '/constants/',
    '\\.d\\.ts$',
  ],
  coverageThreshold: {
    global: {
      statements: 85,
      branches: 85,
      functions: 85,
      lines: 85,
    },
  },
};
