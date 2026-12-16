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

import {
  GlobalExceptionFilter,
  ResponseInterceptor,
  RequestIdMiddleware,
} from '@chat-app/common';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger as PinoLogger } from 'nestjs-pino';

import { AppModule } from './app/app.module';
import { AUTH_COOKIES } from './app/auth/constants/auth.constants';
import { bodyParserErrorHandler } from './app/common/utils/body-parser-error.util';
import { corsOrigin } from './app/common/utils/cors.util';
import { validationExceptionFactory } from './app/common/utils/validation-exception.util';

async function bootstrap(): Promise<void> {
  // Body parsers are registered below, followed by their error handler.
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });

  // Use Pino logger globally
  app.useLogger(app.get(PinoLogger));

  const globalPrefix = 'api';
  app.setGlobalPrefix(globalPrefix);

  // Enable CORS for frontend integrations
  // Auth lives in signed httpOnly cookies, so CORS must name the allowed
  // origins explicitly and allow credentials.
  app.enableCors({ origin: corsOrigin, credentials: true });

  // Request ID injection middleware
  app.use(new RequestIdMiddleware().use);
  // Nest's default parsers, then invalid JSON / oversized bodies ->
  // common.invalid-json / common.payload-too-large
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
  app.use(bodyParserErrorHandler);

  // Global payload validation configurations
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      // common.validation-error with a field-level `errors` list
      exceptionFactory: validationExceptionFactory,
    }),
  );

  // Standard successful responses formatter interceptor
  app.useGlobalInterceptors(new ResponseInterceptor());

  // Centralized exceptions filter
  app.useGlobalFilters(new GlobalExceptionFilter());

  // -------------------------------------------------------------
  // Swagger Documentation Setup (Locked with Basic Auth)
  // -------------------------------------------------------------
  const adminUser =
    process.env.SWAGGER_USERNAME ||
    process.env.ADMIN_USERNAME ||
    process.env.ADMIN_DOCS_USERNAME ||
    'admin';
  const adminPass =
    process.env.SWAGGER_PASSWORD ||
    process.env.ADMIN_PASSWORD ||
    process.env.ADMIN_DOCS_PASSWORD ||
    'admin';

  app.use(
    ['/docs', '/docs/', '/docs-json'],
    (req: any, res: any, next: any) => {
      const authHeader = req.headers['authorization'];
      if (authHeader && authHeader.startsWith('Basic ')) {
        const credentials = Buffer.from(
          authHeader.split(' ')[1],
          'base64',
        ).toString('utf-8');
        const [user, pass] = credentials.split(':');
        if (user === adminUser && pass === adminPass) {
          return next();
        }
      }

      res.setHeader(
        'WWW-Authenticate',
        'Basic realm="RelayFlow Swagger Documentation"',
      );
      return res
        .status(401)
        .send('Authentication required to access API Documentation');
    },
  );

  const config = new DocumentBuilder()
    .setTitle('RelayFlow REST API')
    .setDescription(
      'Stateless HTTP Gateway and REST boundaries for RelayFlow realtime platform',
    )
    .setVersion('1.0')
    .addCookieAuth(AUTH_COOKIES.ACCESS_TOKEN, {
      type: 'apiKey',
      in: 'cookie',
      description:
        'Signed httpOnly session cookie, set by POST /api/auth/login (encrypt the password first with POST /api/crypto/encrypt in non-production)',
    })
    .addTag('System Health', 'API health status endpoints')
    .addTag('Authentication', 'Login, cookie sessions, refresh and logout')
    .addTag('Crypto', 'Public key for password encryption')
    .addTag('Users', 'User profile and friend management')
    .addTag('Groups (Channels & Members)', 'Group and channel operations')
    .addTag(
      'Chat & Conversations',
      'Direct messages and group chat interactions',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('docs', app, document, {
    swaggerOptions: {
      operationsSorter: 'alpha',
    },
  });
  // -------------------------------------------------------------

  const port = process.env.GATEWAY_PORT ?? process.env.PORT ?? 4001;
  await app.listen(port);

  Logger.log(
    `🚀 RelayFlow Gateway is running on: http://localhost:${port}/${globalPrefix}`,
  );
  Logger.log(
    `📖 REST API Documentation is available at: http://localhost:${port}/docs`,
  );
}

bootstrap().catch((err: unknown) => {
  Logger.error('❌ Application bootstrap failed', err);
});
