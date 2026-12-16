import { DEFAULT_QUEUE_JOB_OPTIONS, QueueNames } from '@chat-app/queues';
import { BullModule } from '@nestjs/bullmq';
import { Module } from '@nestjs/common';

import { EmailService } from './services/email.service';

@Module({
  imports: [
    BullModule.registerQueue({
      name: QueueNames.EMAILS,
      defaultJobOptions: DEFAULT_QUEUE_JOB_OPTIONS,
    }),
  ],
  providers: [EmailService],
  exports: [EmailService],
})
export class EmailModule {}
