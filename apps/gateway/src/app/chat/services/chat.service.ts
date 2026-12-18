import {
  Conversation,
  ConversationMember,
  Message,
  ConversationType,
  ReadReceipt,
  GroupMember,
  User,
} from '@chat-app/database';
import { ErrorCodes } from '@chat-app/shared-constants';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, Not, IsNull } from 'typeorm';

import { CustomExceptionFactory } from '../../common/exceptions/custom-exception.factory';
import { UsersService } from '../../users/services/users.service';

@Injectable()
export class ChatService {
  constructor(
    @InjectRepository(Conversation)
    private readonly conversationRepository: Repository<Conversation>,
    @InjectRepository(ConversationMember)
    private readonly memberRepository: Repository<ConversationMember>,
    @InjectRepository(Message)
    private readonly messageRepository: Repository<Message>,
    @InjectRepository(ReadReceipt)
    private readonly readReceiptRepository: Repository<ReadReceipt>,
    private readonly usersService: UsersService,
  ) {}

  async createConversation(userIds: string[]): Promise<Conversation> {
    // If it is a Direct Message (2 members), verify if a DM already exists between them
    if (userIds.length === 2) {
      const [userA, userB] = userIds;

      const isFriend = await this.usersService.isFriend(userA, userB);
      if (!isFriend) {
        throw CustomExceptionFactory.create(
          ErrorCodes.DM_FRIENDS_ONLY,
          'You can only start DM conversations with accepted friends.',
        );
      }

      const membershipsA = await this.memberRepository.find({
        where: { userId: userA },
      });
      const convoIdsA = membershipsA.map((m) => m.conversationId);

      if (convoIdsA.length > 0) {
        const commonMemberships = await this.memberRepository.find({
          where: {
            conversationId: In(convoIdsA),
            userId: userB,
          },
        });

        for (const membership of commonMemberships) {
          const convo = await this.conversationRepository.findOne({
            where: { id: membership.conversationId, type: ConversationType.DM },
          });

          if (convo) {
            const allMembers = await this.memberRepository.find({
              where: { conversationId: membership.conversationId },
            });

            if (allMembers.length === 2) {
              // Existing DM thread discovered; return it directly instead of duplicating
              return convo;
            }
          }
        }
      }
    }

    const conversation = this.conversationRepository.create();
    const saved = await this.conversationRepository.save(conversation);

    const members = userIds.map((userId) =>
      this.memberRepository.create({
        conversationId: saved.id,
        userId,
      }),
    );
    await this.memberRepository.save(members);

    return saved;
  }

  async getConversationsForUser(userId: string): Promise<any[]> {
    const memberships = await this.memberRepository.find({ where: { userId } });
    const conversationIds = memberships.map((m) => m.conversationId);

    if (conversationIds.length === 0) {
      return [];
    }

    const conversations = await this.conversationRepository.find({
      where: {
        id: In(conversationIds),
        type: ConversationType.DM,
      },
    });

    // Fetch all memberships for these conversation IDs to resolve participant details instantly
    const allMemberships = await this.memberRepository.find({
      where: { conversationId: In(conversationIds) },
    });

    // Resolve all participant profiles in bulk to avoid roundtrips
    const memberUserIds = Array.from(
      new Set(allMemberships.map((m) => m.userId)),
    );
    const users = await this.usersService.findByIds(memberUserIds);
    const userMap = new Map<string, User>();
    users.forEach((u) => userMap.set(u.id, u));

    const conversationsWithDetails = await Promise.all(
      conversations.map(async (convo) => {
        const members = allMemberships.filter(
          (m) => m.conversationId === convo.id,
        );
        const lastMessage = await this.messageRepository.findOne({
          where: { conversationId: convo.id },
          order: { createdAt: 'DESC' },
        });

        let retentionPolicy = null;
        if (convo.type === ConversationType.DM) {
          const myProfile = userMap.get(userId);
          const peerMember = members.find((m) => m.userId !== userId);
          const peerProfile = peerMember
            ? userMap.get(peerMember.userId)
            : myProfile;

          const myMedia = myProfile?.retentionMediaDays ?? 30;
          const peerMedia = peerProfile?.retentionMediaDays ?? 30;
          const effectiveMedia =
            myMedia === 0 || peerMedia === 0
              ? null
              : Math.max(myMedia, peerMedia);

          const myMsg = myProfile?.retentionMessageDays ?? 90;
          const peerMsg = peerProfile?.retentionMessageDays ?? 90;
          const effectiveMsg =
            myMsg === 0 || peerMsg === 0 ? null : Math.max(myMsg, peerMsg);

          retentionPolicy = {
            mediaDays: effectiveMedia,
            messageDays: effectiveMsg,
            myMediaDays: myMedia,
            peerMediaDays: peerMedia,
            myMessageDays: myMsg,
            peerMessageDays: peerMsg,
          };
        }

        return {
          ...convo,
          retentionPolicy,
          members: members.map((m) => {
            const userProfile = userMap.get(m.userId);
            return {
              userId: m.userId,
              role: m.role,
              user: userProfile
                ? {
                    id: userProfile.id,
                    email: userProfile.email,
                    username: userProfile.username,
                    displayName: userProfile.displayName,
                    avatarUrl: userProfile.avatarUrl,
                    avatarThumbnailUrl: userProfile.avatarThumbnailUrl,
                    status: userProfile.status,
                  }
                : null,
            };
          }),
          lastMessage: lastMessage
            ? {
                id: lastMessage.id,
                conversationId: lastMessage.conversationId,
                senderId: lastMessage.senderId,
                content: lastMessage.content,
                isRead: lastMessage.isRead,
                createdAt: lastMessage.createdAt.toISOString(),
                updatedAt: lastMessage.updatedAt.toISOString(),
                media: lastMessage.media,
              }
            : null,
        };
      }),
    );

    return conversationsWithDetails;
  }

  async getConversationMembers(
    conversationId: string,
  ): Promise<ConversationMember[]> {
    return this.memberRepository.find({ where: { conversationId } });
  }

  async isConversationMember(
    conversationId: string,
    userId: string,
  ): Promise<boolean> {
    return this.memberRepository.exists({ where: { conversationId, userId } });
  }

  async deleteConversation(conversationId: string): Promise<void> {
    // 1. Fetch messages with media first
    try {
      const messagesWithMedia = await this.messageRepository.find({
        where: [{ conversationId, media: Not(IsNull()) }],
        select: ['media'],
      });

      const bucketUrl = (
        process.env.BUCKET_URL || 'https://bucket.umangsailor.com'
      ).replace(/\/+$/, '');
      const prefix = `${bucketUrl}/storage/`;

      const mediaToClean: { bucket: string; name: string }[] = [];
      const addUrlToClean = (url: string) => {
        if (url && url.startsWith(prefix)) {
          const path = url.slice(prefix.length);
          const parts = path.split('/');
          if (parts.length >= 2) {
            const bucket = parts[0];
            const name = parts.slice(1).join('/');
            mediaToClean.push({ bucket, name });
          }
        }
      };

      for (const msg of messagesWithMedia) {
        if (msg.media && Array.isArray(msg.media)) {
          for (const item of msg.media) {
            if (item.url) {
              addUrlToClean(item.url);
            }
            if (item.thumbnailUrl) {
              addUrlToClean(item.thumbnailUrl);
            }
          }
        }
      }

      // Group by bucket
      const bucketGroups: { [bucket: string]: string[] } = {};
      for (const item of mediaToClean) {
        if (!bucketGroups[item.bucket]) {
          bucketGroups[item.bucket] = [];
        }
        bucketGroups[item.bucket].push(item.name);
      }

      // Call delete in batches of 20
      for (const [bucket, names] of Object.entries(bucketGroups)) {
        for (let i = 0; i < names.length; i += 20) {
          const batch = names.slice(i, i + 20);
          await fetch(`${bucketUrl}/files`, {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              bucket,
              names: batch,
            }),
          });
        }
      }
    } catch (err) {
      console.error('Failed to batch clean conversation media:', err);
    }

    // 2. Wipe message archives
    await this.messageRepository.delete({ conversationId });

    // 3. Wipe memberships
    await this.memberRepository.delete({ conversationId });

    // 4. Wipe conversation record
    await this.conversationRepository.delete({ id: conversationId });
  }

  async createMessage(
    conversationId: string,
    senderId: string,
    content: string,
    isRead = false,
    media?: any[],
    readReceiptUserIds: string[] = [],
    parentId?: string,
    isMarkdown = false,
  ): Promise<Message> {
    const isMember = await this.memberRepository.findOne({
      where: { conversationId, userId: senderId },
    });
    if (!isMember) {
      throw CustomExceptionFactory.create(ErrorCodes.CONVERSATION_NOT_FOUND);
    }

    const message = this.messageRepository.create({
      conversationId,
      senderId,
      content,
      isRead,
      media,
      parentId: parentId || undefined,
      isMarkdown,
    });

    const savedMessage = await this.messageRepository.save(message);

    if (parentId) {
      const reloaded = await this.messageRepository.findOne({
        where: { id: savedMessage.id },
        relations: ['parentMessage'],
      });
      if (reloaded) {
        savedMessage.parentMessage = reloaded.parentMessage;
      }
    }

    // Save initial read receipts if any
    const readBy: { userId: string; name: string; readAt?: Date }[] = [];
    if (readReceiptUserIds && readReceiptUserIds.length > 0) {
      const receipts = await Promise.all(
        readReceiptUserIds.map(async (uid) => {
          const receipt = this.readReceiptRepository.create({
            messageId: savedMessage.id,
            userId: uid,
          });
          await this.readReceiptRepository.save(receipt);

          const u = await this.usersService.findById(uid, true);
          const readerName = u.username
            ? `@${u.username}`
            : `@${u.email.split('@')[0]}`;

          return { userId: uid, name: readerName, readAt: receipt.readAt };
        }),
      );
      readBy.push(...receipts);
    }

    const ghostAdmins = await this.getGhostAdminUserIds(conversationId);
    savedMessage.readBy = readBy.filter((r) => !ghostAdmins.has(r.userId));
    return savedMessage;
  }

  async markMessagesAsRead(
    conversationId: string,
    userId: string,
  ): Promise<void> {
    // Find all messages in the conversation that are NOT sent by the user
    const messages = await this.messageRepository.find({
      where: { conversationId, senderId: Not(userId) },
      select: ['id'],
    });

    if (messages.length > 0) {
      const messageIds = messages.map((m) => m.id);

      // Find existing receipts for this user for these messages
      const existingReceipts = await this.readReceiptRepository.find({
        where: {
          userId,
          messageId: In(messageIds),
        },
        select: ['messageId'],
      });

      const existingMessageIds = new Set(
        existingReceipts.map((r) => r.messageId),
      );
      const missingMessageIds = messageIds.filter(
        (id) => !existingMessageIds.has(id),
      );

      if (missingMessageIds.length > 0) {
        const newReceipts = missingMessageIds.map((msgId) => {
          return this.readReceiptRepository.create({
            messageId: msgId,
            userId,
          });
        });
        await this.readReceiptRepository.save(newReceipts);
      }
    }

    await this.messageRepository.update(
      { conversationId, senderId: Not(userId), isRead: false },
      { isRead: true },
    );
  }

  async getMessages(
    conversationId: string,
    limit = 50,
    offset = 0,
  ): Promise<Message[]> {
    const messages = await this.messageRepository.find({
      where: { conversationId },
      order: { createdAt: 'DESC' },
      relations: ['parentMessage'],
      take: limit,
      skip: offset,
    });

    if (messages.length === 0) {
      return [];
    }

    // Fetch read receipts for these messages
    const messageIds = messages.map((m) => m.id);
    const receipts = await this.readReceiptRepository.find({
      where: { messageId: In(messageIds) },
      relations: ['user'],
    });

    // Group receipts by message ID
    const receiptsByMessageId: Record<
      string,
      { userId: string; name: string; readAt?: Date }[]
    > = {};
    for (const r of receipts) {
      if (!receiptsByMessageId[r.messageId]) {
        receiptsByMessageId[r.messageId] = [];
      }
      if (r.user) {
        const name = r.user.username
          ? `@${r.user.username}`
          : `@${r.user.email.split('@')[0]}`;
        receiptsByMessageId[r.messageId].push({
          userId: r.userId,
          name,
          readAt: r.readAt,
        });
      }
    }

    const ghostAdmins = await this.getGhostAdminUserIds(conversationId);
    for (const m of messages) {
      const allReceipts = receiptsByMessageId[m.id] || [];
      m.readBy = allReceipts.filter((r) => !ghostAdmins.has(r.userId));
    }

    return messages;
  }

  async getMessage(messageId: string): Promise<Message | null> {
    const message = await this.messageRepository.findOne({
      where: { id: messageId },
      relations: ['parentMessage'],
    });
    if (!message) {
      return null;
    }

    const receipts = await this.readReceiptRepository.find({
      where: { messageId },
      relations: ['user'],
    });

    const ghostAdmins = await this.getGhostAdminUserIds(message.conversationId);
    message.readBy = receipts.flatMap((r) => {
      if (!r.user || ghostAdmins.has(r.userId)) {
        return [];
      }
      const name = r.user.username
        ? `@${r.user.username}`
        : `@${r.user.email.split('@')[0]}`;
      return [{ userId: r.userId, name, readAt: r.readAt }];
    });

    return message;
  }

  async updateMessage(
    messageId: string,
    senderId: string,
    content: string,
  ): Promise<Message> {
    const message = await this.messageRepository.findOne({
      where: { id: messageId },
    });
    if (!message) {
      throw CustomExceptionFactory.create(ErrorCodes.MESSAGE_NOT_FOUND);
    }
    if (message.senderId !== senderId) {
      throw CustomExceptionFactory.create(ErrorCodes.MESSAGE_EDIT_FORBIDDEN);
    }

    message.content = content;
    message.isEdited = true;
    message.editedAt = new Date();

    return this.messageRepository.save(message);
  }

  async toggleMessageReaction(
    messageId: string,
    userId: string,
    emoji: string,
  ): Promise<Message> {
    const message = await this.getMessage(messageId);
    if (!message) {
      throw CustomExceptionFactory.create(ErrorCodes.MESSAGE_NOT_FOUND);
    }

    let reactions = message.reactions || [];
    if (!Array.isArray(reactions)) {
      reactions = [];
    }

    const idx = reactions.findIndex((r) => r.emoji === emoji);
    if (idx > -1) {
      const r = reactions[idx];
      const uIdx = r.userIds.indexOf(userId);
      if (uIdx > -1) {
        r.userIds.splice(uIdx, 1);
      } else {
        r.userIds.push(userId);
      }
      if (r.userIds.length === 0) {
        reactions.splice(idx, 1);
      }
    } else {
      reactions.push({ emoji, userIds: [userId] });
    }

    message.reactions = reactions;
    return this.messageRepository.save(message);
  }

  async deleteMessage(messageId: string): Promise<void> {
    try {
      const message = await this.messageRepository.findOne({
        where: { id: messageId },
      });
      if (message) {
        if (message.media && Array.isArray(message.media)) {
          for (const item of message.media) {
            if (item.url) {
              await this.deleteMediaFile(item.url);
            }
            if (item.thumbnailUrl) {
              await this.deleteMediaFile(item.thumbnailUrl);
            }
          }
        }
      }
    } catch (err) {
      console.error('Failed to clean single message media:', err);
    }
    await this.messageRepository.delete({ id: messageId });
  }

  private async deleteMediaFile(url: string): Promise<void> {
    if (!url) {
      return;
    }
    try {
      const bucketUrl = (
        process.env.BUCKET_URL || 'https://bucket.umangsailor.com'
      ).replace(/\/+$/, '');
      const prefix = `${bucketUrl}/storage/`;
      if (url.startsWith(prefix)) {
        const path = url.slice(prefix.length);
        const parts = path.split('/');
        if (parts.length >= 2) {
          const bucket = parts[0];
          const name = parts.slice(1).join('/');

          await fetch(`${bucketUrl}/files`, {
            method: 'DELETE',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              bucket,
              names: [name],
            }),
          });
        }
      }
    } catch (error) {
      console.error('Failed to delete media from external storage:', error);
    }
  }

  async getConversation(id: string): Promise<Conversation | null> {
    return this.conversationRepository.findOne({ where: { id } });
  }

  async getGhostAdminUserIds(conversationId: string): Promise<Set<string>> {
    const conversation = await this.conversationRepository.findOne({
      where: { id: conversationId },
      select: ['groupId'],
    });
    if (!conversation || !conversation.groupId) {
      return new Set();
    }

    const ghostMembers = await this.conversationRepository.manager
      .createQueryBuilder(GroupMember, 'gm')
      .innerJoin(User, 'u', 'u.id = gm.userId')
      .where('gm.groupId = :groupId', { groupId: conversation.groupId })
      .andWhere('gm.isGhost = true')
      .andWhere('u.role = :role', { role: 'admin' })
      .select('gm.userId', 'userId')
      .getRawMany();

    return new Set(ghostMembers.map((gm) => gm.userId));
  }
}
