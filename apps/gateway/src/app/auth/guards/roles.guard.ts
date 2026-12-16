import { ErrorCodes } from '@chat-app/shared-constants';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { GroupsService } from '../../groups/services/groups.service';
import { ChatService } from '../../chat/services/chat.service';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { GroupPermission } from '@chat-app/database';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private reflector: Reflector,
    private readonly groupsService: GroupsService,
    private readonly chatService: ChatService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredPermissions = this.reflector.getAllAndOverride<
      GroupPermission[]
    >(PERMISSIONS_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredPermissions || requiredPermissions.length === 0) {
      return true;
    }

    let userId: string | undefined;
    let groupId: string | undefined;
    let channelId: string | undefined;

    if (context.getType() === 'http') {
      const request = context.switchToHttp().getRequest();
      userId = request.user?.userId;
      groupId =
        request.params?.id ||
        request.params?.groupId ||
        request.body?.groupId ||
        request.query?.groupId;
      channelId = request.params?.channelId || request.body?.channelId;
    } else if (context.getType() === 'ws') {
      const client = context.switchToWs().getClient();
      const data = context.switchToWs().getData();
      userId = client.data?.userId;
      groupId = data?.groupId;
      channelId = data?.conversationId || data?.channelId;
    }

    if (!userId) {
      throw CustomExceptionFactory.create(ErrorCodes.NOT_AUTHENTICATED);
    }

    if (!groupId && channelId) {
      const convo = await this.chatService.getConversation(channelId);
      if (convo) {
        groupId = convo.groupId;
      }
    }

    if (!groupId) {
      throw CustomExceptionFactory.create(ErrorCodes.GROUP_CONTEXT_MISSING);
    }

    for (const permission of requiredPermissions) {
      const hasPerm = await this.groupsService.hasPermission(
        groupId,
        userId,
        permission,
      );
      if (!hasPerm) {
        throw CustomExceptionFactory.create(
          ErrorCodes.GROUP_PERMISSION_DENIED,
          `You lack the required permission: ${permission}`,
        );
      }
    }

    return true;
  }
}
