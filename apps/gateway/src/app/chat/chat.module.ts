import {
  Conversation,
  ConversationMember,
  Message,
  ReadReceipt,
} from '@chat-app/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { UsersModule } from '../users/users.module';

import { ChatService } from './services/chat.service';
import { NotificationService } from './services/notification.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Conversation,
      ConversationMember,
      Message,
      ReadReceipt,
    ]),
    UsersModule,
  ],
  providers: [ChatService, NotificationService],
  exports: [ChatService, NotificationService],
})
export class ChatModule {}
