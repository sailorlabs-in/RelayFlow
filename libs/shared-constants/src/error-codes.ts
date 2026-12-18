/**
 * Stable error codes returned as `errorCode` in every API error response.
 * Clients branch on the code, never on the message text. Format:
 * `<domain>.<kebab-case-reason>`. Codes are a public contract: add new ones,
 * do not rename or reuse existing ones.
 */
export const ErrorCodes = {
  // common
  BAD_REQUEST: 'common.bad-request',
  VALIDATION_ERROR: 'common.validation-error',
  FIELD_REQUIRED: 'common.field-required',
  INVALID_JSON: 'common.invalid-json',
  FORBIDDEN: 'common.forbidden',
  NOT_FOUND: 'common.not-found',
  CONFLICT: 'common.conflict',
  PAYLOAD_TOO_LARGE: 'common.payload-too-large',
  TOO_MANY_REQUESTS: 'common.too-many-requests',
  INTERNAL_SERVER_ERROR: 'common.internal-server-error',
  SERVICE_UNAVAILABLE: 'common.service-unavailable',

  // auth
  UNAUTHORIZED: 'auth.unauthorized',
  NOT_AUTHENTICATED: 'auth.not-authenticated',
  INVALID_CREDENTIALS: 'auth.invalid-credentials',
  INVALID_ACCESS_TOKEN: 'auth.invalid-access-token',
  SESSION_EXPIRED: 'auth.session-expired',
  SESSION_REVOKED: 'auth.session-revoked',
  UNREADABLE_PASSWORD: 'auth.unreadable-password',
  VERIFICATION_EXPIRED: 'auth.verification-expired',
  INVALID_VERIFICATION_CODE: 'auth.invalid-verification-code',
  EMAIL_ALREADY_VERIFIED: 'auth.email-already-verified',
  TWO_FACTOR_CODE_EXPIRED: 'auth.2fa-code-expired',
  INVALID_TWO_FACTOR_CODE: 'auth.invalid-2fa-code',
  INVALID_RESET_LINK: 'auth.invalid-reset-link',
  RESET_LINK_EXPIRED: 'auth.reset-link-expired',
  PLATFORM_ADMIN_REQUIRED: 'auth.platform-admin-required',

  // admin
  BOOTSTRAP_DISABLED: 'admin.bootstrap-disabled',
  INVALID_PLATFORM_ROLE: 'admin.invalid-role',
  UPDATE_NOTE_NOT_FOUND: 'admin.update-note-not-found',

  // users
  USER_NOT_FOUND: 'user.not-found',
  EMAIL_EXISTS: 'user.email-exists',
  USERNAME_TAKEN: 'user.username-taken',
  INVALID_RETENTION_OPTION: 'user.invalid-retention-option',
  RETENTION_INFINITY_NOT_ALLOWED: 'user.retention-infinity-not-allowed',
  NOTIFICATION_QUEUE_FAILED: 'user.notification-queue-failed',

  // friends
  FRIEND_REQUEST_TO_SELF: 'friend.request-to-self',
  ALREADY_FRIENDS: 'friend.already-friends',
  FRIEND_REQUEST_ALREADY_SENT: 'friend.request-already-sent',
  FRIEND_REQUEST_NOT_FOUND: 'friend.request-not-found',
  FRIEND_REQUEST_NOT_RECIPIENT: 'friend.request-not-recipient',
  FRIEND_REQUEST_FORBIDDEN: 'friend.request-forbidden',
  FRIENDSHIP_NOT_FOUND: 'friend.not-found',

  // chat
  DM_FRIENDS_ONLY: 'chat.dm-friends-only',
  CONVERSATION_NOT_FOUND: 'chat.conversation-not-found',
  CONVERSATION_ACCESS_DENIED: 'chat.conversation-access-denied',
  MESSAGE_NOT_FOUND: 'chat.message-not-found',
  MESSAGE_NOT_IN_CONVERSATION: 'chat.message-not-in-conversation',
  MESSAGE_EDIT_FORBIDDEN: 'chat.message-edit-forbidden',
  MESSAGE_DELETE_FORBIDDEN: 'chat.message-delete-forbidden',
  MESSAGE_EMPTY: 'chat.message-empty',
  EMOJI_REQUIRED: 'chat.emoji-required',

  // groups
  GROUP_NOT_FOUND: 'group.not-found',
  GROUP_CONTEXT_MISSING: 'group.context-missing',
  NOT_GROUP_MEMBER: 'group.not-a-member',
  GROUP_MEMBER_NOT_FOUND: 'group.member-not-found',
  ALREADY_GROUP_MEMBER: 'group.already-member',
  GROUP_PERMISSION_DENIED: 'group.permission-denied',
  GROUP_OWNER_ONLY: 'group.owner-only',
  CANNOT_REMOVE_GROUP_OWNER: 'group.cannot-remove-owner',
  CANNOT_REMOVE_PLATFORM_ADMIN: 'group.cannot-remove-platform-admin',
  GHOST_MODE_ADMIN_ONLY: 'group.ghost-mode-admin-only',
  SEND_MESSAGES_FORBIDDEN: 'group.send-messages-forbidden',
  ATTACH_FILES_FORBIDDEN: 'group.attach-files-forbidden',

  // roles
  ROLE_NOT_FOUND: 'role.not-found',
  INVALID_ROLE_IDS: 'role.invalid-ids',
  ROLE_HIERARCHY_VIOLATION: 'role.hierarchy-violation',
  OWN_ROLE_LOCKED: 'role.own-role-locked',
  PERMISSION_NOT_HELD: 'role.permission-not-held',

  // channels
  CHANNEL_NOT_FOUND: 'channel.not-found',
  CHANNEL_ALREADY_EXISTS: 'channel.already-exists',
  CHANNEL_ACCESS_DENIED: 'channel.access-denied',
  CATEGORY_NOT_FOUND: 'channel.category-not-found',

  // invites and ownership transfer
  INVITE_NOT_FOUND: 'invite.not-found',
  INVITE_INVALID: 'invite.invalid',
  TRANSFER_INVALID: 'transfer.invalid',
  TRANSFER_EXPIRED: 'transfer.expired',
  TRANSFER_NOT_RECIPIENT: 'transfer.not-recipient',
  ALREADY_GROUP_OWNER: 'transfer.already-owner',

  // voice
  CANNOT_DISCONNECT_SELF: 'voice.cannot-disconnect-self',
} as const;

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];

export interface ErrorDefinition {
  statusCode: number;
  message: string;
}

/** HTTP status and default message for each code. */
export const ERROR_DEFINITIONS: Record<ErrorCode, ErrorDefinition> = {
  [ErrorCodes.BAD_REQUEST]: { statusCode: 400, message: 'Bad request' },
  [ErrorCodes.VALIDATION_ERROR]: {
    statusCode: 400,
    message: 'Validation failed',
  },
  [ErrorCodes.FIELD_REQUIRED]: {
    statusCode: 400,
    message: 'A required field is missing',
  },
  [ErrorCodes.INVALID_JSON]: {
    statusCode: 400,
    message: 'Request body is not valid JSON',
  },
  [ErrorCodes.FORBIDDEN]: { statusCode: 403, message: 'Forbidden' },
  [ErrorCodes.NOT_FOUND]: { statusCode: 404, message: 'Resource not found' },
  [ErrorCodes.CONFLICT]: { statusCode: 409, message: 'Conflict' },
  [ErrorCodes.PAYLOAD_TOO_LARGE]: {
    statusCode: 413,
    message: 'Request body is too large',
  },
  [ErrorCodes.TOO_MANY_REQUESTS]: {
    statusCode: 429,
    message: 'Too many requests. Please slow down.',
  },
  [ErrorCodes.INTERNAL_SERVER_ERROR]: {
    statusCode: 500,
    message: 'An internal server error occurred.',
  },
  [ErrorCodes.SERVICE_UNAVAILABLE]: {
    statusCode: 503,
    message: 'Service temporarily unavailable. Please retry shortly.',
  },

  [ErrorCodes.UNAUTHORIZED]: { statusCode: 401, message: 'Unauthorized' },
  [ErrorCodes.NOT_AUTHENTICATED]: {
    statusCode: 401,
    message: 'Not authenticated',
  },
  [ErrorCodes.INVALID_CREDENTIALS]: {
    statusCode: 401,
    message: 'Invalid email/username or password',
  },
  [ErrorCodes.INVALID_ACCESS_TOKEN]: {
    statusCode: 401,
    message: 'Invalid or expired token',
  },
  [ErrorCodes.SESSION_EXPIRED]: {
    statusCode: 401,
    message: 'Session expired. Please log in again.',
  },
  [ErrorCodes.SESSION_REVOKED]: {
    statusCode: 401,
    message: 'This session has been logged out. Please log in again.',
  },
  [ErrorCodes.UNREADABLE_PASSWORD]: {
    statusCode: 400,
    message: 'Password could not be read. Please try again.',
  },
  [ErrorCodes.VERIFICATION_EXPIRED]: {
    statusCode: 400,
    message:
      'Verification code expired. Account has been deleted. Please register again.',
  },
  [ErrorCodes.INVALID_VERIFICATION_CODE]: {
    statusCode: 400,
    message: 'Invalid verification code',
  },
  [ErrorCodes.EMAIL_ALREADY_VERIFIED]: {
    statusCode: 400,
    message: 'Email is already verified',
  },
  [ErrorCodes.TWO_FACTOR_CODE_EXPIRED]: {
    statusCode: 400,
    message: '2FA code expired. Please log in again.',
  },
  [ErrorCodes.INVALID_TWO_FACTOR_CODE]: {
    statusCode: 400,
    message: 'Invalid 2FA code',
  },
  [ErrorCodes.INVALID_RESET_LINK]: {
    statusCode: 400,
    message: 'Invalid or expired reset link',
  },
  [ErrorCodes.RESET_LINK_EXPIRED]: {
    statusCode: 400,
    message: 'Reset link has expired. Please request a new one.',
  },
  [ErrorCodes.PLATFORM_ADMIN_REQUIRED]: {
    statusCode: 403,
    message: 'Platform admin privileges required',
  },

  [ErrorCodes.BOOTSTRAP_DISABLED]: {
    statusCode: 403,
    message:
      'Bootstrap is disabled: a platform admin already exists. Use the admin panel to manage roles.',
  },
  [ErrorCodes.INVALID_PLATFORM_ROLE]: {
    statusCode: 400,
    message: 'Invalid role specified',
  },
  [ErrorCodes.UPDATE_NOTE_NOT_FOUND]: {
    statusCode: 404,
    message: 'Update note not found',
  },

  [ErrorCodes.USER_NOT_FOUND]: { statusCode: 404, message: 'User not found' },
  [ErrorCodes.EMAIL_EXISTS]: {
    statusCode: 409,
    message: 'Email is already registered',
  },
  [ErrorCodes.USERNAME_TAKEN]: {
    statusCode: 409,
    message: 'Username is already registered',
  },
  [ErrorCodes.INVALID_RETENTION_OPTION]: {
    statusCode: 400,
    message: 'Invalid retention option',
  },
  [ErrorCodes.RETENTION_INFINITY_NOT_ALLOWED]: {
    statusCode: 403,
    message: 'Only platform super admins can set media retention to infinity.',
  },
  [ErrorCodes.NOTIFICATION_QUEUE_FAILED]: {
    statusCode: 500,
    message: 'Failed to queue test notification.',
  },

  [ErrorCodes.FRIEND_REQUEST_TO_SELF]: {
    statusCode: 400,
    message: 'You cannot send a friend request to yourself',
  },
  [ErrorCodes.ALREADY_FRIENDS]: {
    statusCode: 409,
    message: 'You are already friends',
  },
  [ErrorCodes.FRIEND_REQUEST_ALREADY_SENT]: {
    statusCode: 409,
    message: 'Friend request already sent',
  },
  [ErrorCodes.FRIEND_REQUEST_NOT_FOUND]: {
    statusCode: 404,
    message: 'Friend request not found',
  },
  [ErrorCodes.FRIEND_REQUEST_NOT_RECIPIENT]: {
    statusCode: 403,
    message: 'You can only accept friend requests sent to you',
  },
  [ErrorCodes.FRIEND_REQUEST_FORBIDDEN]: {
    statusCode: 403,
    message: 'You do not have permission for this request',
  },
  [ErrorCodes.FRIENDSHIP_NOT_FOUND]: {
    statusCode: 404,
    message: 'Friendship not found',
  },

  [ErrorCodes.DM_FRIENDS_ONLY]: {
    statusCode: 403,
    message: 'You can only message accepted friends.',
  },
  [ErrorCodes.CONVERSATION_NOT_FOUND]: {
    statusCode: 404,
    message: 'Conversation not found',
  },
  [ErrorCodes.CONVERSATION_ACCESS_DENIED]: {
    statusCode: 403,
    message: 'You are not part of this conversation',
  },
  [ErrorCodes.MESSAGE_NOT_FOUND]: {
    statusCode: 404,
    message: 'Message not found',
  },
  [ErrorCodes.MESSAGE_NOT_IN_CONVERSATION]: {
    statusCode: 400,
    message: 'Message does not belong to this conversation',
  },
  [ErrorCodes.MESSAGE_EDIT_FORBIDDEN]: {
    statusCode: 403,
    message: "You cannot edit someone else's message",
  },
  [ErrorCodes.MESSAGE_DELETE_FORBIDDEN]: {
    statusCode: 403,
    message: "You cannot delete someone else's message",
  },
  [ErrorCodes.MESSAGE_EMPTY]: {
    statusCode: 400,
    message: 'Message content cannot be empty',
  },
  [ErrorCodes.EMOJI_REQUIRED]: {
    statusCode: 400,
    message: 'Emoji cannot be empty',
  },

  [ErrorCodes.GROUP_NOT_FOUND]: { statusCode: 404, message: 'Group not found' },
  [ErrorCodes.GROUP_CONTEXT_MISSING]: {
    statusCode: 400,
    message: 'Group context not specified',
  },
  [ErrorCodes.NOT_GROUP_MEMBER]: {
    statusCode: 403,
    message: 'You are not a member of this group',
  },
  [ErrorCodes.GROUP_MEMBER_NOT_FOUND]: {
    statusCode: 404,
    message: 'Member not found in this group',
  },
  [ErrorCodes.ALREADY_GROUP_MEMBER]: {
    statusCode: 409,
    message: 'User is already a member of this group',
  },
  [ErrorCodes.GROUP_PERMISSION_DENIED]: {
    statusCode: 403,
    message: 'You do not have permission to do this in this group',
  },
  [ErrorCodes.GROUP_OWNER_ONLY]: {
    statusCode: 403,
    message: 'Only the group owner can do this',
  },
  [ErrorCodes.CANNOT_REMOVE_GROUP_OWNER]: {
    statusCode: 403,
    message: 'Cannot remove the group owner',
  },
  [ErrorCodes.CANNOT_REMOVE_PLATFORM_ADMIN]: {
    statusCode: 403,
    message: 'Cannot remove a platform-wide admin',
  },
  [ErrorCodes.GHOST_MODE_ADMIN_ONLY]: {
    statusCode: 403,
    message: 'Only platform admins can set ghost mode',
  },
  [ErrorCodes.SEND_MESSAGES_FORBIDDEN]: {
    statusCode: 403,
    message: 'You do not have permission to send messages here.',
  },
  [ErrorCodes.ATTACH_FILES_FORBIDDEN]: {
    statusCode: 403,
    message: 'You do not have permission to attach files in this group.',
  },

  [ErrorCodes.ROLE_NOT_FOUND]: { statusCode: 404, message: 'Role not found' },
  [ErrorCodes.INVALID_ROLE_IDS]: {
    statusCode: 400,
    message: 'Invalid role IDs provided',
  },
  [ErrorCodes.ROLE_HIERARCHY_VIOLATION]: {
    statusCode: 403,
    message:
      'You cannot manage a role with equal or higher authority than your own highest role',
  },
  [ErrorCodes.OWN_ROLE_LOCKED]: {
    statusCode: 403,
    message: 'You cannot change your own assigned roles',
  },
  [ErrorCodes.PERMISSION_NOT_HELD]: {
    statusCode: 403,
    message: 'You cannot grant a permission you do not have',
  },

  [ErrorCodes.CHANNEL_NOT_FOUND]: {
    statusCode: 404,
    message: 'Channel not found in this group',
  },
  [ErrorCodes.CHANNEL_ALREADY_EXISTS]: {
    statusCode: 409,
    message: 'A channel with this name already exists in this group',
  },
  [ErrorCodes.CHANNEL_ACCESS_DENIED]: {
    statusCode: 403,
    message: 'You do not have permission to access this channel.',
  },
  [ErrorCodes.CATEGORY_NOT_FOUND]: {
    statusCode: 404,
    message: 'Category not found',
  },

  [ErrorCodes.INVITE_NOT_FOUND]: {
    statusCode: 404,
    message: 'Invite link not found',
  },
  [ErrorCodes.INVITE_INVALID]: {
    statusCode: 400,
    message: 'This invite link is invalid or has expired',
  },
  [ErrorCodes.TRANSFER_INVALID]: {
    statusCode: 400,
    message: 'Invalid or expired transfer request',
  },
  [ErrorCodes.TRANSFER_EXPIRED]: {
    statusCode: 400,
    message: 'This transfer request has expired',
  },
  [ErrorCodes.TRANSFER_NOT_RECIPIENT]: {
    statusCode: 403,
    message: 'You are not authorized to accept this transfer',
  },
  [ErrorCodes.ALREADY_GROUP_OWNER]: {
    statusCode: 400,
    message: 'You are already the owner of this group',
  },

  [ErrorCodes.CANNOT_DISCONNECT_SELF]: {
    statusCode: 400,
    message: 'You cannot force disconnect yourself.',
  },
};

/** Field-level detail attached to `common.validation-error` responses. */
export interface FieldError {
  field: string;
  message: string;
}

/** Body of every non-2xx API response. */
export interface ApiErrorResponse {
  success: false;
  statusCode: number;
  errorCode: ErrorCode | string;
  message: string;
  errors?: FieldError[];
  path: string;
  timestamp: string;
  correlationId: string;
}
