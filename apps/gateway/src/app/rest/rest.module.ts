import { Group, GroupMember, UpdateNote, User } from '@chat-app/database';
import { DEFAULT_QUEUE_JOB_OPTIONS, QueueNames } from '@chat-app/queues';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { ChatModule } from '../chat/chat.module';
import { GroupsModule } from '../groups/groups.module';
import { RealtimeModule } from '../realtime/realtime.module';
import { UsersModule } from '../users/users.module';

import {
  AdminController,
  AuthController,
  ChatController,
  CryptoController,
  GroupsController,
  UsersController,
} from './controllers';

/**
 * Hosts every HTTP controller of the gateway. Domain modules only expose
 * services, so their dependency graph stays acyclic.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([User, Group, GroupMember, UpdateNote]),
    BullModule.registerQueue({
      name: QueueNames.NOTIFICATIONS,
      defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
    }),
    AuthModule,
    UsersModule,
    ChatModule,
    GroupsModule,
    RealtimeModule,
  ],
  controllers: [
    AuthController,
    UsersController,
    ChatController,
    GroupsController,
    AdminController,
    CryptoController,
  ],
})
export class RestModule {}
