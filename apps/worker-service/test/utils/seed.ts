import {
  Conversation,
  ConversationMember,
  ConversationType,
  Message,
  User,
} from '@chat-app/database';
import { randomUUID } from 'crypto';
import type { DataSource } from 'typeorm';

export const DAY_MS = 24 * 60 * 60 * 1000;

export type MessageMedia = NonNullable<Message['media']>;

export async function createUser(
  dataSource: DataSource,
  overrides: Partial<User> = {},
): Promise<User> {
  const tag = randomUUID().slice(0, 8);
  return dataSource.getRepository(User).save(
    dataSource.getRepository(User).create({
      email: `worker-${tag}@relayflow.test`,
      username: `worker_${tag}`,
      displayName: `Worker ${tag}`,
      passwordHash: 'not-a-real-hash',
      isVerified: true,
      ...overrides,
    }),
  );
}

/** A conversation of `type` with the given members (none for an orphan). */
export async function createConversation(
  dataSource: DataSource,
  members: User[],
  type: ConversationType = ConversationType.DM,
): Promise<Conversation> {
  const conversation = await dataSource
    .getRepository(Conversation)
    .save(dataSource.getRepository(Conversation).create({ type }));
  for (const member of members) {
    await dataSource.getRepository(ConversationMember).save(
      dataSource.getRepository(ConversationMember).create({
        conversationId: conversation.id,
        userId: member.id,
      }),
    );
  }
  return conversation;
}

/** A message created `ageDays` ago (created_at is backdated in SQL). */
export async function createMessage(
  dataSource: DataSource,
  conversation: Conversation,
  sender: User,
  ageDays: number,
  media: unknown = null,
): Promise<Message> {
  const message = await dataSource.getRepository(Message).save(
    dataSource.getRepository(Message).create({
      conversationId: conversation.id,
      senderId: sender.id,
      content: `message ${ageDays}d old`,
      media: media as MessageMedia,
    }),
  );
  await backdate(dataSource, 'message', message.id, ageDays);
  return message;
}

export async function backdate(
  dataSource: DataSource,
  table: 'message' | 'user',
  id: string,
  ageDays: number,
): Promise<void> {
  await dataSource.query(
    `UPDATE "${table}" SET created_at = $2 WHERE id = $1`,
    [id, new Date(Date.now() - ageDays * DAY_MS)],
  );
}

export async function findMessage(
  dataSource: DataSource,
  id: string,
): Promise<Message | null> {
  return dataSource.getRepository(Message).findOneBy({ id });
}

export async function findUser(
  dataSource: DataSource,
  id: string,
): Promise<User | null> {
  return dataSource.getRepository(User).findOneBy({ id });
}

/** A media item stored in the e2e bucket (BUCKET_URL). */
export function bucketMedia(
  bucket: string,
  name: string,
  withThumbnail = true,
): MessageMedia[number] {
  const base = `${process.env.BUCKET_URL}/storage/${bucket}`;
  return {
    name,
    url: `${base}/${name}`,
    ...(withThumbnail
      ? {
          thumbnailName: `thumb-${name}`,
          thumbnailUrl: `${base}/thumb-${name}`,
        }
      : {}),
    type: 'image/png',
    size: 1024,
  };
}
