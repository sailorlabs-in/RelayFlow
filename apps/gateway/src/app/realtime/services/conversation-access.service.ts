import type { Conversation } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { Injectable } from '@nestjs/common';

import { ChatService } from '../../chat/services/chat.service';
import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { GroupsService } from '../../groups/services/groups.service';

/**
 * Decides who may read or act on a conversation: a group channel is open to
 * the group members its channel permissions allow, a DM only to its members.
 */
@Injectable()
export class ConversationAccessService {
  constructor(
    private readonly chatService: ChatService,
    private readonly groupsService: GroupsService,
  ) {}

  /** Returns the conversation, or throws if it is missing or off limits. */
  async assertCanAccess(
    conversationId: string,
    userId: string,
  ): Promise<Conversation> {
    const conversation = await this.chatService.getConversation(conversationId);
    if (!conversation) {
      throw CustomExceptionFactory.create(ErrorCodes.CONVERSATION_NOT_FOUND);
    }

    if (conversation.groupId) {
      const hasAccess = await this.groupsService.canUserAccessChannel(
        conversation.groupId,
        conversationId,
        userId,
      );
      if (!hasAccess) {
        throw CustomExceptionFactory.create(ErrorCodes.CHANNEL_ACCESS_DENIED);
      }
      return conversation;
    }

    const isMember = await this.chatService.isConversationMember(
      conversationId,
      userId,
    );
    if (!isMember) {
      throw CustomExceptionFactory.create(
        ErrorCodes.CONVERSATION_ACCESS_DENIED,
      );
    }
    return conversation;
  }

  /**
   * Like assertCanAccess, and for a group channel the caller must also be
   * allowed to manage channels: wiping a channel is not a member's call.
   */
  async assertCanDelete(
    conversationId: string,
    userId: string,
  ): Promise<Conversation> {
    const conversation = await this.assertCanAccess(conversationId, userId);
    if (conversation.groupId) {
      const canManage = await this.groupsService.hasPermission(
        conversation.groupId,
        userId,
        'manage_channels',
      );
      if (!canManage) {
        throw CustomExceptionFactory.create(ErrorCodes.FORBIDDEN);
      }
    }
    return conversation;
  }
}
