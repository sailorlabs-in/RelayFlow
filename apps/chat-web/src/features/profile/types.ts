export type ProfileTabType =
  | 'account'
  | 'theme'
  | 'status'
  | 'notifications'
  | 'retention'
  | 'update-notes';

export interface DeviceSession {
  deviceId: string;
  userAgent: string;
  deviceInfo: string;
  ip: string;
  lastActive: string;
  notificationsEnabled: boolean;
}

export type { SchemaOption } from '@/constants/themeSchemas';
