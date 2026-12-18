import {
  GlobalExceptionFilter,
  ResponseInterceptor,
  RequestIdMiddleware,
} from '@chat-app/common';
import { ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import type { NextFunction, Request, Response } from 'express';

import { AUTH_COOKIES } from './app/auth/constants/auth.constants';
import { bodyParserErrorHandler } from './app/common/utils/body-parser-error.util';
import { corsOrigin } from './app/common/utils/cors.util';
import { validationExceptionFactory } from './app/common/utils/validation-exception.util';
import { SECRET_USER_FIELDS } from './app/users/utils/user-serializer.util';

export const GLOBAL_PREFIX = 'api';

/**
 * Applies the HTTP pipeline shared by the server and the e2e tests: global
 * prefix, CORS, request ids, body parsers, validation, the response envelope,
 * the exception filter and the basic-auth protected Swagger UI. The app must be
 * created with `bodyParser: false`.
 */
export function configureApp(app: NestExpressApplication): void {
  app.setGlobalPrefix(GLOBAL_PREFIX);

  // Auth lives in signed httpOnly cookies, so CORS must name the allowed
  // origins explicitly and allow credentials.
  app.enableCors({ origin: corsOrigin, credentials: true });

  app.use(new RequestIdMiddleware().use);
  // Nest's default parsers, then invalid JSON / oversized bodies ->
  // common.invalid-json / common.payload-too-large
  app.useBodyParser('json');
  app.useBodyParser('urlencoded', { extended: true });
  app.use(bodyParserErrorHandler);

  app.useGlobalPipes(
    new ValidationPipe({
      transform: true,
      whitelist: true,
      forbidNonWhitelisted: true,
      // common.validation-error with a field-level `errors` list
      exceptionFactory: validationExceptionFactory,
    }),
  );
  // Strip secret user columns from every response, whatever a handler returns.
  app.useGlobalInterceptors(new ResponseInterceptor(SECRET_USER_FIELDS));
  app.useGlobalFilters(new GlobalExceptionFilter());

  setupSwagger(app);
}

function setupSwagger(app: NestExpressApplication): void {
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
    (req: Request, res: Response, next: NextFunction) => {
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
}
