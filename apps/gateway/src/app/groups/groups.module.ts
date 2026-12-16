import {
  Conversation,
  ConversationMember,
  Group,
  GroupInvite,
  GroupMember,
  GroupOwnershipTransfer,
  GroupRole,
  GroupSection,
} from '@chat-app/database';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { EmailModule } from '../email/email.module';

import { GroupsService } from './services/groups.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Group,
      GroupMember,
      Conversation,
      ConversationMember,
      GroupInvite,
      GroupRole,
      GroupSection,
      GroupOwnershipTransfer,
    ]),
    EmailModule,
  ],
  providers: [GroupsService],
  exports: [GroupsService],
})
export class GroupsModule {}
