import { DEFAULT_QUEUE_JOB_OPTIONS, QueueNames } from '@chat-app/queues';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { EmailProcessor } from './processors/email.processor';

@Module({
  imports: [
    BullModule.registerQueue({
      name: QueueNames.EMAILS,
      defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
    }),
  ],
  providers: [EmailProcessor],
})
export class EmailModule {}
