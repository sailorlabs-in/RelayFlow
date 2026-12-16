import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { BullBoardModule } from '@bull-board/nestjs';
import { ExpressAdapter } from '@bull-board/express';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { QueueNames, DEFAULT_QUEUE_JOB_OPTIONS } from '@chat-app/queues';
import type { NextFunction, Request, Response } from 'express';

import { ConfigService } from '@nestjs/config';

import { AuthModule } from '../auth/auth.module';
import { AuthCookieService } from '../auth/services/auth-cookie.service';
import { AuthService } from '../auth/services/auth.service';
import { UsersService } from '../users/services/users.service';
import { UsersModule } from '../users/users.module';

/**
 * Registers the BullMQ queues and mounts the Bull Board dashboard at
 * /admin/queues (basic auth, or a signed-in platform admin's session cookie).
 */
@Module({
  imports: [
    BullModule.registerQueue(
      {
        name: QueueNames.EMAILS,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
      {
        name: QueueNames.NOTIFICATIONS,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
      {
        name: QueueNames.SYSTEM_CLEANUP,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
    ),
    BullBoardModule.forRootAsync({
      imports: [AuthModule, UsersModule],
      inject: [ConfigService, AuthService, AuthCookieService, UsersService],
      useFactory: (
        configService: ConfigService,
        authService: AuthService,
        cookieService: AuthCookieService,
        usersService: UsersService,
      ) => {
        const expectedUser =
          configService.get<string>('BULL_BOARD_USERNAME') ||
          configService.get<string>('ADMIN_USERNAME') ||
          'admin';
        const expectedPass =
          configService.get<string>('BULL_BOARD_PASSWORD') ||
          configService.get<string>('ADMIN_PASSWORD') ||
          'admin';

        const isPlatformAdminSession = async (
          req: Request,
        ): Promise<boolean> => {
          const token = cookieService.getAccessToken(req);
          if (!token) {
            return false;
          }
          try {
            const session = await authService.validateTokenAndSession(token);
            const user = await usersService.findById(session.userId);
            return user?.role === 'admin';
          } catch {
            return false;
          }
        };

        return {
          route: '/admin/queues',
          adapter: ExpressAdapter,
          middleware: async (
            req: Request,
            res: Response,
            next: NextFunction,
          ) => {
            const authHeader = req.headers['authorization'];
            if (authHeader && authHeader.startsWith('Basic ')) {
              const credentials = Buffer.from(
                authHeader.split(' ')[1],
                'base64',
              ).toString('utf-8');
              const [username, password] = credentials.split(':');
              if (username === expectedUser && password === expectedPass) {
                return next();
              }
            }

            // A signed-in platform admin can open the dashboard directly.
            if (await isPlatformAdminSession(req)) {
              return next();
            }

            res.setHeader(
              'WWW-Authenticate',
              'Basic realm="RelayFlow BullMQ Dashboard"',
            );
            return res.status(401).send('Authentication required');
          },
        };
      },
    }),
    BullBoardModule.forFeature(
      {
        name: QueueNames.EMAILS,
        adapter: BullMQAdapter,
      },
      {
        name: QueueNames.NOTIFICATIONS,
        adapter: BullMQAdapter,
      },
      {
        name: QueueNames.SYSTEM_CLEANUP,
        adapter: BullMQAdapter,
      },
    ),
  ],
})
export class QueueDashboardModule {}
