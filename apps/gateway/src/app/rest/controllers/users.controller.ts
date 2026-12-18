import { User, UpdateNote } from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import {
  Controller,
  Get,
  Query,
  Param,
  Patch,
  Body,
  UseGuards,
  Post,
  Delete,
  Logger,
  Req,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiResponse,
  ApiQuery,
  ApiParam,
  ApiCookieAuth,
  ApiBody,
} from '@nestjs/swagger';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { QueueNames } from '@chat-app/queues';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, MoreThan, Not } from 'typeorm';

import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard';

import { AuthSessionService } from '../../auth/services/auth-session.service';
import { CryptoService } from '../../crypto/services/crypto.service';
import { UsersService } from '../../users/services/users.service';
import { FriendSearchResponseDto } from '../dtos/response/friend-search-response.dto';
import { RealtimeGateway } from '../../realtime/gateways/realtime.gateway';
import {
  toPublicFriendship,
  toPublicUser,
  toSelfUser,
  type PublicUser,
  type SelfUser,
} from '../../users/utils/user-serializer.util';

@ApiTags('Users')
@Controller('users')
export class UsersController {
  private readonly logger = new Logger(UsersController.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly sessionService: AuthSessionService,
    private readonly cryptoService: CryptoService,
    private readonly realtimeGateway: RealtimeGateway,
    @InjectQueue(QueueNames.NOTIFICATIONS)
    private readonly notificationsQueue: Queue,
    @InjectRepository(UpdateNote)
    private readonly updateNoteRepo: Repository<UpdateNote>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
  ) {}

  @Get('search')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Search for active users by email or Name' })
  @ApiQuery({
    name: 'query',
    required: true,
    description: 'Search query string',
  })
  @ApiResponse({
    status: 200,
    description: 'List of matching users.',
    type: [User],
  })
  async search(@Query('query') query: string): Promise<PublicUser[]> {
    const users = await this.usersService.search(query || '');
    return users.map((user) => toPublicUser(user));
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get current authenticated user profile' })
  @ApiResponse({
    status: 200,
    description: 'Authenticated user profile details.',
    type: User,
  })
  async getMe(
    @CurrentUser() currentUser: { userId: string },
  ): Promise<SelfUser> {
    return toSelfUser(await this.usersService.findById(currentUser.userId));
  }

  @Get('check-username')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Check if a username is available' })
  @ApiQuery({
    name: 'username',
    required: true,
    description: 'Username to check',
  })
  async checkUsername(
    @Query('username') username: string,
    @CurrentUser() currentUser: { userId: string },
  ): Promise<{ available: boolean }> {
    const available = await this.usersService.isUsernameAvailable(
      username,
      currentUser.userId,
    );
    return { available };
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Update user profile settings' })
  @ApiBody({
    schema: {
      type: 'object',
      properties: {
        displayName: { type: 'string', example: 'Umang' },
        username: { type: 'string', example: 'umang' },
        password: {
          type: 'string',
          description:
            'New password as RSA-OAEP (SHA-256) ciphertext, base64 (see GET /api/crypto/public-key)',
        },
        themeMode: { type: 'string', example: 'dark' },
        themeSchema: { type: 'string', example: 'emerald' },
        timeFormat: { type: 'string', example: '12h' },
        status: { type: 'string', example: 'away' },
        visibility: { type: 'string', example: 'everyone' },
        notificationsEnabled: { type: 'boolean', example: true },
        notificationsDmEnabled: { type: 'boolean', example: true },
        notificationsGroupEnabled: { type: 'boolean', example: true },
        notificationsInAppEnabled: { type: 'boolean', example: true },
        notificationsFriendRequestEnabled: { type: 'boolean', example: true },
        isTwoFactorEnabled: { type: 'boolean', example: true },
        twoFactorOnlyNewDevice: { type: 'boolean', example: false },
        avatarUrl: {
          type: 'string',
          example: 'https://bucket.umangsailor.com/storage/profiles/avatar.png',
        },
        avatarThumbnailUrl: {
          type: 'string',
          example:
            'https://bucket.umangsailor.com/storage/profiles/avatar_thumb.png',
        },
        groupOrder: {
          type: 'string',
          example: '["group-id-1", "group-id-2"]',
        },
        customThemes: {
          type: 'string',
          example: '[]',
        },
        hotReactions: {
          type: 'string',
          example: '["👍","❤️","😂","😮","🔥"]',
          description: 'JSON array of up to 5 favorite hot reaction emojis',
        },
        retentionMediaDays: {
          type: 'number',
          example: 30,
          description:
            'Media retention period in days (15, 30, 60, 90; 0 for super admin)',
        },
        retentionMessageDays: {
          type: 'number',
          example: 90,
          description:
            'Message retention period in days (15, 30, 45, 60, 90, 180; 0 for infinity)',
        },
      },
    },
  })
  @ApiResponse({
    status: 200,
    description: 'Updated user profile.',
    type: User,
  })
  async updateProfile(
    @CurrentUser() currentUser: { userId: string },
    @Body()
    body: {
      displayName?: string;
      username?: string;
      password?: string;
      themeMode?: string;
      themeSchema?: string;
      timeFormat?: '12h' | '24h';
      status?: string;
      visibility?: string;
      notificationsEnabled?: boolean;
      notificationsDmEnabled?: boolean;
      notificationsGroupEnabled?: boolean;
      groupNotificationPref?: 'all' | 'mention' | 'none';
      notificationsInAppEnabled?: boolean;
      notificationsFriendRequestEnabled?: boolean;
      isTwoFactorEnabled?: boolean;
      twoFactorOnlyNewDevice?: boolean;
      avatarUrl?: string;
      avatarThumbnailUrl?: string;
      groupOrder?: string;
      customThemes?: string;
      hotReactions?: string;
      retentionMediaDays?: number;
      retentionMessageDays?: number;
    },
  ): Promise<SelfUser> {
    // A new password arrives RSA-encrypted, like on login and sign-up.
    const password = body.password
      ? this.cryptoService.requirePassword(body.password)
      : undefined;
    const updatedUser = await this.usersService.updateProfile(
      currentUser.userId,
      { ...body, password },
    );

    // Broadcast update to all other devices/sessions owned by this user
    this.realtimeGateway.server
      .to(`user:${currentUser.userId}`)
      .emit('user.self.updated', toSelfUser(updatedUser));

    // Broadcast public profile changes to all connected clients so they
    // don't need to reload to see the updated name / avatar.
    const publicFields: Record<string, string | undefined> = {
      userId: currentUser.userId,
    };
    if (body.displayName !== undefined) {
      publicFields.displayName = updatedUser.displayName ?? undefined;
    }
    if (body.username !== undefined) {
      publicFields.username = updatedUser.username ?? undefined;
    }
    if (body.avatarUrl !== undefined) {
      publicFields.avatarUrl = updatedUser.avatarUrl ?? undefined;
    }
    if (body.avatarThumbnailUrl !== undefined) {
      publicFields.avatarThumbnailUrl =
        updatedUser.avatarThumbnailUrl ?? undefined;
    }

    const hasPublicChange =
      body.displayName !== undefined ||
      body.username !== undefined ||
      body.avatarUrl !== undefined ||
      body.avatarThumbnailUrl !== undefined;

    if (hasPublicChange) {
      this.realtimeGateway.server.emit('user.profile.updated', publicFields);
    }

    return toSelfUser(updatedUser);
  }

  @Get('search-friend')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Search for email or username match to add as a friend',
  })
  @ApiQuery({
    name: 'query',
    required: false,
    description: 'Email or username search query',
  })
  @ApiResponse({
    status: 200,
    description: 'Found users profile.',
    type: [FriendSearchResponseDto],
  })
  async searchFriend(
    @Query('query') query: string,
    @CurrentUser() currentUser: { userId: string },
  ): Promise<FriendSearchResponseDto[]> {
    this.logger.debug(`searchFriend: query='${query}' (type: ${typeof query})`);
    const users = await this.usersService.searchFriend(
      query,
      currentUser.userId,
    );
    return users.map((u) => ({
      id: u.id,
      email: u.email,
      username: u.username,
      displayName: u.displayName,
      avatarUrl: u.avatarUrl,
      avatarThumbnailUrl: u.avatarThumbnailUrl,
      status: u.status,
    }));
  }

  @Post('friends/request')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Send a friend request by email or username' })
  @ApiBody({
    schema: {
      type: 'object',
      required: ['emailOrUsername'],
      properties: {
        emailOrUsername: { type: 'string', example: 'friend@example.com' },
      },
    },
  })
  async sendFriendRequest(
    @Body('emailOrUsername') emailOrUsername: string,
    @CurrentUser() currentUser: { userId: string },
  ) {
    const friendship = await this.usersService.sendFriendRequest(
      currentUser.userId,
      emailOrUsername,
    );
    const publicFriendship = toPublicFriendship(friendship);

    if (friendship.status === 'accepted') {
      this.realtimeGateway.server
        .to(`user:${friendship.requesterId}`)
        .emit('friend.request.accepted', publicFriendship);
      this.realtimeGateway.server
        .to(`user:${friendship.addresseeId}`)
        .emit('friend.request.accepted', publicFriendship);
    } else {
      this.realtimeGateway.server
        .to(`user:${friendship.addresseeId}`)
        .emit('friend.request.received', publicFriendship);

      // Queue push notification for received friend request
      try {
        const addressee = friendship.addressee;
        if (
          addressee &&
          addressee.notificationsEnabled !== false &&
          addressee.notificationsFriendRequestEnabled !== false
        ) {
          const requester = friendship.requester;
          const senderName =
            requester?.displayName ||
            requester?.email?.split('@')[0] ||
            'Someone';

          let devices: any[] = [];
          if (addressee.loggedInDevices) {
            try {
              devices = JSON.parse(addressee.loggedInDevices);
            } catch {
              devices = [];
            }
          }

          const recipientsToNotify: string[] = [];
          if (Array.isArray(devices) && devices.length > 0) {
            const activeDevices = devices.filter(
              (d: any) => d.notificationsEnabled !== false,
            );
            for (const d of activeDevices) {
              recipientsToNotify.push(`${addressee.id}:${d.deviceId}`);
            }
          } else {
            recipientsToNotify.push(friendship.addresseeId);
          }

          if (recipientsToNotify.length > 0) {
            await this.notificationsQueue.add('send-push', {
              title: 'New Friend Request',
              body: `${senderName} sent you a friend request!`,
              recipients: recipientsToNotify,
              metadata: {
                type: 'friend_request',
                requestId: friendship.id,
                senderId: friendship.requesterId,
                senderName,
              },
            });
          }
        }
      } catch (err) {
        this.logger.error('Failed to queue friend request notification', err);
      }
    }

    return publicFriendship;
  }

  @Get('friends/requests')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'List all pending friend requests' })
  async getPendingRequests(@CurrentUser() currentUser: { userId: string }) {
    const { incoming, outgoing } = await this.usersService.getPendingRequests(
      currentUser.userId,
    );
    return {
      incoming: incoming.map((f) => toPublicFriendship(f)),
      outgoing: outgoing.map((f) => toPublicFriendship(f)),
    };
  }

  @Post('friends/requests/:id/accept')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Accept a friend request' })
  @ApiParam({ name: 'id', description: 'Friend request ID' })
  async acceptFriendRequest(
    @Param('id') id: string,
    @CurrentUser() currentUser: { userId: string },
  ) {
    const friendship = await this.usersService.acceptFriendRequest(
      currentUser.userId,
      id,
    );
    const publicFriendship = toPublicFriendship(friendship);

    this.realtimeGateway.server
      .to(`user:${friendship.requesterId}`)
      .emit('friend.request.accepted', publicFriendship);
    this.realtimeGateway.server
      .to(`user:${friendship.addresseeId}`)
      .emit('friend.request.accepted', publicFriendship);

    return publicFriendship;
  }

  @Post('friends/requests/:id/decline')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Decline a friend request' })
  @ApiParam({ name: 'id', description: 'Friend request ID' })
  async declineFriendRequest(
    @Param('id') id: string,
    @CurrentUser() currentUser: { userId: string },
  ) {
    const friendship = await this.usersService.declineFriendRequest(
      currentUser.userId,
      id,
    );

    this.realtimeGateway.server
      .to(`user:${friendship.requesterId}`)
      .emit('friend.request.declined', { id });
    this.realtimeGateway.server
      .to(`user:${friendship.addresseeId}`)
      .emit('friend.request.declined', { id });

    return { success: true };
  }

  @Get('friends')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get accepted friends list' })
  async getFriends(@CurrentUser() currentUser: { userId: string }) {
    const friends = await this.usersService.listFriends(currentUser.userId);
    return friends.map((friend) => toPublicUser(friend));
  }

  @Delete('friends/:friendId')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Remove a friend' })
  @ApiParam({ name: 'friendId', description: 'Friend User ID' })
  async removeFriend(
    @Param('friendId') friendId: string,
    @CurrentUser() currentUser: { userId: string },
  ) {
    await this.usersService.removeFriend(currentUser.userId, friendId);

    this.realtimeGateway.server
      .to(`user:${currentUser.userId}`)
      .emit('friend.removed', { friendId });
    this.realtimeGateway.server
      .to(`user:${friendId}`)
      .emit('friend.removed', { friendId: currentUser.userId });

    return { success: true };
  }

  @Get('devices')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get list of logged-in devices' })
  async getDevices(
    @CurrentUser() currentUser: { userId: string },
  ): Promise<any[]> {
    const user = await this.usersService.findById(currentUser.userId);
    if (!user.loggedInDevices) {
      return [];
    }
    try {
      const parsed = JSON.parse(user.loggedInDevices);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  @Post('devices/register')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Register or refresh an active device session' })
  async registerDevice(
    @CurrentUser() currentUser: { userId: string },
    @Body('deviceId') deviceId: string,
    @Req() req: any,
  ): Promise<any> {
    if (!deviceId) {
      throw CustomExceptionFactory.create(
        ErrorCodes.FIELD_REQUIRED,
        'Device ID / Token is required',
      );
    }
    const userAgent = req.headers['user-agent'] || 'Unknown Device';
    const ip =
      req.headers['x-forwarded-for']?.toString().split(',')[0].trim() ||
      req.ip ||
      '127.0.0.1';

    const updatedUser = await this.usersService.registerLoggedInDevice(
      currentUser.userId,
      {
        deviceId,
        userAgent,
        ip,
      },
    );
    return { success: true, user: toSelfUser(updatedUser) };
  }

  @Post('devices/:deviceId/logout')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Log out from a specific device' })
  async logoutDevice(
    @CurrentUser() currentUser: { userId: string },
    @Param('deviceId') deviceId: string,
  ): Promise<any> {
    await this.usersService.logoutDevice(currentUser.userId, deviceId);
    await this.sessionService.revoke(currentUser.userId, deviceId);
    await this.realtimeGateway.disconnectDevice(currentUser.userId, deviceId);
    return { success: true };
  }

  @Patch('devices/:deviceId/notification')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Toggle notification settings for a specific device',
  })
  async toggleDeviceNotification(
    @CurrentUser() currentUser: { userId: string },
    @Param('deviceId') deviceId: string,
    @Body('enabled') enabled: boolean,
  ): Promise<any> {
    await this.usersService.toggleDeviceNotification(
      currentUser.userId,
      deviceId,
      enabled,
    );
    return { success: true };
  }

  @Post('devices/:deviceId/test-notification')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({
    summary: 'Send a test push notification to a specific device',
  })
  async sendTestNotification(
    @CurrentUser() currentUser: { userId: string },
    @Param('deviceId') deviceId: string,
  ): Promise<any> {
    try {
      const user = await this.usersService.findById(currentUser.userId);
      let devices: any[] = [];
      if (user.loggedInDevices) {
        try {
          devices = JSON.parse(user.loggedInDevices);
        } catch {
          devices = [];
        }
      }
      const device = devices.find((d: any) => d.deviceId === deviceId);
      const deviceInfo = device?.deviceInfo || 'This Device';

      await this.notificationsQueue.add('send-push', {
        title: 'Test Notification',
        body: `Hello! This is a test notification for your device: ${deviceInfo}`,
        recipients: [`${currentUser.userId}:${deviceId}`],
        metadata: {
          type: 'test_notification',
          deviceId,
        },
      });
      return { success: true };
    } catch (error: any) {
      this.logger.error(
        `Failed to queue test notification for user ${currentUser.userId} device ${deviceId}: ${error?.message || error}`,
        error?.stack || error,
      );
      throw CustomExceptionFactory.create(ErrorCodes.NOTIFICATION_QUEUE_FAILED);
    }
  }

  // ── Update Notes (user-facing) ──────────────────────────────────────────────

  /**
   * Returns the most recent unseen update note for the current user.
   * Used to display the one-time modal on login.
   */
  @UseGuards(JwtAuthGuard)
  @Get('update-notes/unseen')
  @ApiOperation({ summary: 'Get unseen update notes for current user' })
  async getUnseenUpdateNotes(@CurrentUser() currentUser: { userId: string }) {
    const user = await this.userRepo.findOne({
      where: { id: currentUser.userId },
      select: ['id', 'lastSeenUpdateNoteId'],
    });
    console.log(
      'UNSEEN CHECK: user id =',
      currentUser.userId,
      'lastSeenUpdateNoteId =',
      user?.lastSeenUpdateNoteId,
    );
    if (!user) {
      return [];
    }

    let notes: UpdateNote[];
    if (user.lastSeenUpdateNoteId) {
      // Find the last-seen note to get its timestamp
      const lastSeen = await this.updateNoteRepo.findOne({
        where: { id: user.lastSeenUpdateNoteId },
        select: ['id', 'createdAt'],
      });
      if (lastSeen) {
        notes = await this.updateNoteRepo.find({
          where: {
            id: Not(user.lastSeenUpdateNoteId),
            createdAt: MoreThan(lastSeen.createdAt),
          },
          order: { createdAt: 'DESC' },
        });
      } else {
        // Last-seen note was deleted — show latest only
        notes = await this.updateNoteRepo.find({
          order: { createdAt: 'DESC' },
          take: 1,
        });
      }
    } else {
      // User has never seen any note — show the latest one
      notes = await this.updateNoteRepo.find({
        order: { createdAt: 'DESC' },
        take: 1,
      });
    }

    return notes.map((n) => ({
      id: n.id,
      title: n.title,
      content: n.content,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    }));
  }

  /**
   * Mark a note as seen by updating the user's lastSeenUpdateNoteId.
   */
  @UseGuards(JwtAuthGuard)
  @Post('update-notes/:noteId/mark-seen')
  @ApiOperation({ summary: 'Mark an update note as seen' })
  async markUpdateNoteSeen(
    @CurrentUser() currentUser: { userId: string },
    @Param('noteId') noteId: string,
  ) {
    const note = await this.updateNoteRepo.findOne({ where: { id: noteId } });
    if (!note) {
      throw CustomExceptionFactory.create(ErrorCodes.UPDATE_NOTE_NOT_FOUND);
    }

    console.log('MARKING SEEN: user =', currentUser.userId, 'note =', noteId);
    const updated = await this.usersService.updateProfile(currentUser.userId, {
      lastSeenUpdateNoteId: noteId,
    });
    console.log(
      'MARKING SEEN RESULT: updated lastSeenUpdateNoteId =',
      updated.lastSeenUpdateNoteId,
    );

    return { success: true };
  }

  /**
   * Returns all update notes (for the settings history view).
   */
  @UseGuards(JwtAuthGuard)
  @Get('update-notes/all')
  @ApiOperation({ summary: 'Get all update notes for settings history' })
  async getAllUpdateNotes() {
    const notes = await this.updateNoteRepo.find({
      order: { createdAt: 'DESC' },
    });

    return notes.map((n) => ({
      id: n.id,
      title: n.title,
      content: n.content,
      createdAt: n.createdAt,
      updatedAt: n.updatedAt,
    }));
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  @ApiOperation({ summary: 'Get user profile by UUID' })
  @ApiParam({ name: 'id', description: 'User unique UUID' })
  @ApiResponse({
    status: 200,
    description: 'User profile details.',
    type: User,
  })
  async findById(@Param('id') id: string): Promise<PublicUser> {
    return toPublicUser(await this.usersService.findById(id));
  }
}
