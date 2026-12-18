// Load workspace .env before all other imports so process.env is populated
const dotenv = require('dotenv');
const path = require('path');
const fs = require('fs');

const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '../../../.env'),
];

for (const envPath of envCandidates) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    break;
  }
}

import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger as PinoLogger } from 'nestjs-pino';

import { AppModule } from './app/app.module';
import { configureApp, GLOBAL_PREFIX } from './setup-app';

async function bootstrap(): Promise<void> {
  // Body parsers are registered by configureApp, followed by their error handler.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });

  // Use Pino logger globally
  app.useLogger(app.get(PinoLogger));

  configureApp(app);

  const port = process.env.GATEWAY_PORT ?? process.env.PORT ?? 4001;
  await app.listen(port);

  Logger.log(
    `🚀 RelayFlow Gateway is running on: http://localhost:${port}/${GLOBAL_PREFIX}`,
  );
  Logger.log(
    `📖 REST API Documentation is available at: http://localhost:${port}/docs`,
  );
}

bootstrap().catch((err: unknown) => {
  Logger.error('❌ Application bootstrap failed', err);
});
