export type MobileTab = 'chats' | 'groups' | 'friends' | 'profile';

export const MOBILE_TABS: MobileTab[] = [
  'chats',
  'groups',
  'friends',
  'profile',
];

export type ProfileSubPage =
  | 'root'
  | 'account'
  | 'theme'
  | 'status'
  | 'notifications'
  | 'retention'
  | 'update-notes';

export const MOBILE_TAB_TITLES: Record<MobileTab, string> = {
  chats: 'Chats',
  groups: 'Groups',
  friends: 'Friends',
  profile: 'Settings',
};

export const PROFILE_SUBPAGE_TITLES: Record<
  Exclude<ProfileSubPage, 'root'>,
  string
> = {
  account: 'Account',
  theme: 'Appearance',
  status: 'Status',
  notifications: 'Notifications',
  retention: 'Data & Retention',
  'update-notes': 'Update Notes',
};
