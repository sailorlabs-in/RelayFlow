import {
  Conversation,
  ConversationMember,
  Message,
  User,
} from '@chat-app/database';
import { DEFAULT_QUEUE_JOB_OPTIONS, QueueNames } from '@chat-app/queues';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { SystemCleanupProcessor } from './processors/system-cleanup.processor';
import { SystemCleanupService } from './services/system-cleanup.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([User, Conversation, ConversationMember, Message]),
    BullModule.registerQueue(
      {
        name: QueueNames.NOTIFICATIONS,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
      {
        name: QueueNames.EMAILS,
        defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
      },
      { name: QueueNames.SYSTEM_CLEANUP },
    ),
  ],
  providers: [SystemCleanupProcessor, SystemCleanupService],
})
export class SystemCleanupModule {}
