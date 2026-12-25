import { QueueNames } from '@chat-app/queues';
import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import {
  initServerClient,
  type NotificationServerClient,
  type VibeServerError,
} from 'vibe-message';

import {
  buildPushOptions,
  type PushMetadata,
} from '../utils/push-options.util';

interface PushJobData {
  title: string;
  body: string;
  recipients: string[];
  metadata: PushMetadata | null;
  silent?: boolean;
}

@Processor(QueueNames.NOTIFICATIONS)
export class NotificationProcessor extends WorkerHost implements OnModuleInit {
  private readonly logger = new Logger(NotificationProcessor.name);
  private serverClient?: NotificationServerClient;

  constructor(private readonly configService: ConfigService) {
    super();
  }

  onModuleInit() {
    this.getServerClient();
  }

  private getServerClient(): NotificationServerClient | undefined {
    if (!this.serverClient) {
      const appId =
        this.configService.get<string>('VIBE_APP_ID') ||
        process.env.VIBE_APP_ID;
      const secretKey =
        this.configService.get<string>('VIBE_SECRET_KEY') ||
        process.env.VIBE_SECRET_KEY;

      if (appId && secretKey) {
        this.logger.log(
          'Initializing vibe-message Server Client inside Worker...',
        );
        try {
          this.serverClient = initServerClient({
            appId,
            secretKey,
          });
          this.logger.log(
            'vibe-message Server Client inside Worker initialized successfully.',
          );
        } catch (error) {
          this.logger.error(
            'Failed to initialize vibe-message client inside Worker',
            error,
          );
        }
      } else {
        this.logger.warn(
          'vibe-message App ID or Secret Key missing in environment inside Worker. Notifications will be disabled.',
        );
      }
    }
    return this.serverClient;
  }

  async process(job: Job<PushJobData, any, string>): Promise<any> {
    this.logger.log(`⚙ Processing job ${job.id} of type "${job.name}"...`);
    const { title, body, recipients, metadata, silent } = job.data;

    this.logger.log(`📱 [PUSH NOTIFICATION SENDING VIA VIBE]
    To: ${recipients.join(', ')}
    Silent: ${!!silent}
    Title: "${title}"
    Body: "${body}"
    Metadata: ${JSON.stringify(metadata)}`);

    // vibe-message treats a push without targets as a broadcast to every device
    if (recipients.length === 0) {
      this.logger.warn(`Push job ${job.id} has no recipients. Skipping.`);
      return { success: false, reason: 'no recipients' };
    }

    const client = this.getServerClient();
    if (!client) {
      this.logger.warn(
        'vibe-message is not initialized. Skipping notification.',
      );
      return { success: false, reason: 'vibe-message not initialized' };
    }

    // Retried jobs reuse the key, so a push that did go out is never sent twice.
    // The timestamp keeps keys unique when Redis is flushed and job ids restart.
    const idempotencyKey = `${job.name}-${job.id}-${job.timestamp}`;

    try {
      let response;
      if (silent) {
        response = await client.silentNotification({
          data: metadata ?? {},
          externalUsers: recipients,
          idempotencyKey,
        });
      } else {
        const { content, delivery } = buildPushOptions(metadata);
        response = await client.notification({
          notificationData: {
            title,
            body,
            icon: '/logo.png',
            click_action: '/',
            data: metadata ?? {},
            timestamp: job.timestamp,
            ...content,
          },
          externalUsers: recipients,
          idempotencyKey,
          ...delivery,
        });
      }
      this.logger.log('vibe-message Notification sent successfully.');
      return { success: true, processedAt: new Date().toISOString(), response };
    } catch (err) {
      const error = err as VibeServerError;
      const details = [error?.code, error?.status].filter(Boolean).join(' ');
      this.logger.error(
        `Failed to send notification via vibe-message SDK${details ? ` (${details})` : ''}: ${error?.message || error}`,
        error?.stack || error,
      );
      throw err;
    }
  }
}
