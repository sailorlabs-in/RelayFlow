import { ErrorCodes } from '@chat-app/shared-constants';
import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { UsersService } from '../../users/services/users.service';

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(private readonly usersService: UsersService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const userId = request.user?.userId;
    if (!userId) {
      throw CustomExceptionFactory.create(ErrorCodes.NOT_AUTHENTICATED);
    }

    const user = await this.usersService.findById(userId);
    if (!user || user.role !== 'admin') {
      throw CustomExceptionFactory.create(ErrorCodes.PLATFORM_ADMIN_REQUIRED);
    }

    return true;
  }
}
