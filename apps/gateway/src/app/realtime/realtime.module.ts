import { DEFAULT_QUEUE_JOB_OPTIONS, QueueNames } from '@chat-app/queues';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { ChatModule } from '../chat/chat.module';
import { GroupsModule } from '../groups/groups.module';
import { UsersModule } from '../users/users.module';

import { RealtimeGateway } from './gateways/realtime.gateway';
import { PresenceCleanupProcessor } from './processors/presence-cleanup.processor';
import { ConversationAccessService } from './services/conversation-access.service';

@Module({
  imports: [
    AuthModule,
    ChatModule,
    UsersModule,
    GroupsModule,
    BullModule.registerQueue(
      {
        name: QueueNames.NOTIFICATIONS,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
      {
        name: QueueNames.REALTIME_TASKS,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
    ),
  ],
  providers: [
    RealtimeGateway,
    PresenceCleanupProcessor,
    ConversationAccessService,
  ],
  exports: [RealtimeGateway, ConversationAccessService],
})
export class RealtimeModule {}
