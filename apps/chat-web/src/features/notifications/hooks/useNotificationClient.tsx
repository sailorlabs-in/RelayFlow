'use client';
import { useEffect, useRef, useState } from 'react';
import type { NotificationClient, NotificationPayload } from 'vibe-message';
import { PrintLog } from '@/utils/logger';
import { useAppDispatch, useAppSelector } from '@/store';
import { registerDeviceSession, type User } from '@/store/slices/authSlice';
import { getOrCreateDeviceToken } from '@/utils/deviceToken';
import {
  loadMutedConversations,
  setActiveConversation,
} from '@/store/slices/chatSlice';
import { setActiveGroup, setActiveChannel } from '@/store/slices/groupsSlice';
import { showNotificationToast } from '@/features/notifications/components/NotificationToast';
import {
  getNotificationClient,
  registerPushDevice,
} from '@/features/notifications/utils/pushClient';
import { requestComposerFocus } from '@/utils/composerFocus';

/** True while the soft-ask prompt is on screen, so remounts never stack a second one. */
let softAskOpen = false;

/** The custom data of a push, which can arrive as an object or as JSON text. */
function readPushData(payload?: NotificationPayload): Record<string, any> {
  const data = payload?.data;
  if (typeof data !== 'string') {
    return data ?? {};
  }
  try {
    return JSON.parse(data) ?? {};
  } catch {
    return {};
  }
}

export function useNotificationClient(
  user: User | null,
  setIsDMMode?: (val: boolean) => void,
) {
  const [client, setClient] = useState<NotificationClient | null>(null);
  const registeredUserIdRef = useRef<string | null>(null);
  const dispatch = useAppDispatch();

  const activeConversationId = useAppSelector(
    (s) => s.chat.activeConversationId,
  );
  const activeChannelId = useAppSelector((s) => s.groups.activeChannelId);
  const activeGroupId = useAppSelector((s) => s.groups.activeGroupId);
  const mutedConversationIds = useAppSelector(
    (s) => s.chat.mutedConversationIds,
  );

  const activeConversationIdRef = useRef(activeConversationId);
  const activeChannelIdRef = useRef(activeChannelId);
  const activeGroupIdRef = useRef(activeGroupId);
  const mutedConversationIdsRef = useRef(mutedConversationIds);
  const userRef = useRef(user);
  // Stable ref so navigation callbacks inside the onMessage closure always
  // use the latest dispatch without needing it in the effect dependency array.
  const dispatchRef = useRef(dispatch);
  useEffect(() => {
    dispatchRef.current = dispatch;
  }, [dispatch]);

  const setIsDMModeRef = useRef(setIsDMMode);
  useEffect(() => {
    setIsDMModeRef.current = setIsDMMode;
  }, [setIsDMMode]);

  useEffect(() => {
    activeConversationIdRef.current = activeConversationId;
  }, [activeConversationId]);

  useEffect(() => {
    activeChannelIdRef.current = activeChannelId;
  }, [activeChannelId]);

  useEffect(() => {
    activeGroupIdRef.current = activeGroupId;
  }, [activeGroupId]);

  useEffect(() => {
    mutedConversationIdsRef.current = mutedConversationIds;
  }, [mutedConversationIds]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  // Load persisted muted conversation IDs from localStorage when user is known
  useEffect(() => {
    if (user?.id) {
      dispatch(loadMutedConversations(user.id));
    }
  }, [user?.id, dispatch]);

  // Initialize client on mount
  useEffect(() => {
    /** Opens the DM or group channel a push belongs to. */
    const openThread = (meta: Record<string, any>) => {
      // Call pushes carry no isDm flag, but only group pushes name a group
      const isDm = !meta.groupId;
      setIsDMModeRef.current?.(isDm);
      if (isDm) {
        dispatchRef.current(setActiveGroup(null));
        dispatchRef.current(setActiveConversation(meta.conversationId));
      } else {
        dispatchRef.current(setActiveGroup(meta.groupId));
        dispatchRef.current(setActiveChannel(meta.conversationId));
      }
    };

    const c = getNotificationClient();
    if (c) {
      setClient(c);

      c.onMessage((payload) => {
        PrintLog('Vibe Message Foreground payload:', payload);

        // Suppress if user turned off in-app notifications in settings
        if (userRef.current?.notificationsInAppEnabled === false) {
          PrintLog(
            'Ignored foreground notification: In-app notifications are disabled',
          );
          return;
        }

        // Extract metadata and message content
        let meta = readPushData(payload);
        let messageText = payload.body || '';

        if (Object.keys(meta).length === 0) {
          // Fallback for compatibility: metadata stringified in the body
          try {
            meta = JSON.parse(payload.body || '{}');
            messageText = meta.message || messageText;
          } catch {
            meta = {};
          }
        }

        // ── Skip admin identity updates in the foreground to prevent double notifications ──
        if (meta.type === 'admin_identity_update') {
          PrintLog(
            'Suppressed duplicate foreground notification for admin identity update',
          );
          return;
        }

        // ── Friend Request Notifications ───────────────────────────────────
        if (meta.type === 'friend_request') {
          if (userRef.current?.notificationsFriendRequestEnabled === false) {
            PrintLog('Suppressed: friend request notifications are disabled');
            return;
          }
          showNotificationToast({
            kind: 'friend',
            senderName: meta.senderName || 'Someone',
            context: 'Friend request',
            message: 'Wants to be your friend.',
          });
          return;
        }

        const msgConvoId = meta.conversationId;
        const msgGroupId = meta.groupId || '';
        // isMention: backend sets this true when the push is for a direct @mention.
        // We never suppress @mention pushes even if the channel is active — the user
        // should always be alerted when someone pings them.
        const isMention = meta.isMention === true || meta.isMention === 'true';

        // ── Mute Check — suppress if this thread is muted by the local user ──
        if (
          msgConvoId &&
          mutedConversationIdsRef.current.includes(msgConvoId)
        ) {
          PrintLog('Suppressed: conversation is muted by user', msgConvoId);
          return;
        }

        // Suppress if user is currently viewing this DM conversation
        // (never suppress @mention pings)
        if (
          !isMention &&
          msgConvoId &&
          msgConvoId === activeConversationIdRef.current
        ) {
          PrintLog('Suppressed: user is viewing DM conversation', msgConvoId);
          return;
        }

        // Suppress if user is currently viewing this group channel
        // (never suppress @mention pings — user should always see when mentioned)
        if (
          !isMention &&
          msgConvoId &&
          msgConvoId === activeChannelIdRef.current
        ) {
          PrintLog('Suppressed: user is viewing group channel', msgConvoId);
          return;
        }

        // Suppress if user is in the same group and channel matches
        if (
          !isMention &&
          msgGroupId &&
          msgGroupId === activeGroupIdRef.current &&
          msgConvoId === activeChannelIdRef.current
        ) {
          PrintLog(
            'Suppressed: user is viewing this group channel',
            msgGroupId,
            msgConvoId,
          );
          return;
        }

        const isDm = meta.isDm === 'true' || meta.isDm === true;
        const channelLabel = `#${meta.channelName || 'general'} · ${meta.groupName || 'Group'}`;

        showNotificationToast({
          kind: isDm ? 'dm' : isMention ? 'mention' : 'group',
          senderName: meta.senderName || 'Someone',
          context: isDm
            ? 'Direct message'
            : isMention
              ? `Mentioned you in ${channelLabel}`
              : channelLabel,
          message: messageText,
          onNavigate: msgConvoId ? () => openThread(meta) : undefined,
        });
      });

      const offClick = c.onNotificationClick(({ action, payload }) => {
        PrintLog('Vibe Message notification click:', action, payload);
        const meta = readPushData(payload);
        if (meta.conversationId) {
          openThread(meta);
          if (action === 'reply') {
            requestComposerFocus();
          }
        }
      });

      c.onSilentMessage((data) => {
        PrintLog('Vibe Message Silent payload:', data);
        if (data && data.action === 'clear-cache-reload') {
          PrintLog(
            'Received clear-cache-reload silent message in foreground. Executing...',
          );
          if ('caches' in window) {
            caches.keys().then((keys) => {
              Promise.all(keys.map((key) => caches.delete(key))).catch(
                console.error,
              );
            });
          }
          navigator.serviceWorker
            ?.getRegistrations()
            .then((registrations) => {
              Promise.all(
                registrations.map((registration) => registration.unregister()),
              ).then(() => {
                window.location.reload();
              });
            })
            .catch(() => {
              window.location.reload();
            });
        }
      });

      return offClick;
    }
    return undefined;
  }, []);

  // Reactively register or unregister based on user or client changes
  useEffect(() => {
    if (!client) {
      return;
    }

    const register = async () => {
      if (typeof window === 'undefined') {
        return;
      }

      const deviceId = getOrCreateDeviceToken();

      // Ensure active device is registered on the backend so it shows up in logged-in devices
      if (user && user.id && deviceId) {
        dispatch(registerDeviceSession(deviceId));
      }

      // Determine if platform notifications are enabled for this user + device
      let platformNotificationsEnabled = true;
      if (user) {
        if (user.notificationsEnabled === false) {
          platformNotificationsEnabled = false;
        } else if (user.loggedInDevices && deviceId) {
          try {
            const devices = JSON.parse(user.loggedInDevices);
            if (Array.isArray(devices)) {
              const currentDevice = devices.find(
                (d: any) => d.deviceId === deviceId,
              );
              if (
                currentDevice &&
                currentDevice.notificationsEnabled === false
              ) {
                platformNotificationsEnabled = false;
              }
            }
          } catch {
            // ignore
          }
        }
      }

      // Check browser permission status
      const permission =
        'Notification' in window ? Notification.permission : 'default';
      const compositeId =
        user && deviceId ? `${user.id}:${deviceId}` : user?.id;

      // Handle logout / unregistration of previous session
      if (!user || !user.id || !compositeId) {
        const oldCompositeId = registeredUserIdRef.current;
        if (oldCompositeId && permission === 'granted') {
          try {
            PrintLog(
              `User logged out. Unregistering device: ${oldCompositeId}`,
            );
            await client.unregisterDevice(oldCompositeId);
            registeredUserIdRef.current = null;
          } catch (error) {
            console.error('Failed to unregister device on logout:', error);
          }
        }
        return;
      }

      // Case 3: Notification permission is denied
      if (permission === 'denied') {
        PrintLog(
          'Push notifications browser permission is denied. Skipping Vibe Message API calls.',
        );
        registeredUserIdRef.current = null;
        return;
      }

      // Case 1: Notifications enabled (both globally/device on platform AND browser permission granted)
      if (platformNotificationsEnabled && permission === 'granted') {
        if (registeredUserIdRef.current === compositeId) {
          return; // Already registered
        }
        try {
          PrintLog(`Registering device for user composite ID: ${compositeId}`);
          await registerPushDevice(client, compositeId);
          registeredUserIdRef.current = compositeId;
          PrintLog('Device registered successfully for notifications.');
        } catch (error) {
          console.error(
            'Failed to register device for push notifications:',
            error,
          );
        }
      }
      // Case 2: Notification permission is granted, but user manually turned off notifications on the platform
      else if (!platformNotificationsEnabled && permission === 'granted') {
        // If we were previously registered (or we want to make sure it's clean), unregister
        try {
          PrintLog(
            `Platform notifications are disabled but permission is granted. Unregistering device: ${compositeId}`,
          );
          await client.unregisterDevice(compositeId);
          registeredUserIdRef.current = null;
          PrintLog('Device unregistered successfully.');
        } catch (error) {
          console.error(
            'Failed to unregister device for push notifications:',
            error,
          );
        }
      }
      // Case 4: Permission is 'default'. Explain the prompt before the browser asks,
      // because a blocked browser prompt cannot be shown again.
      else {
        registeredUserIdRef.current = null;
        if (!platformNotificationsEnabled || softAskOpen) {
          return;
        }
        softAskOpen = true;
        try {
          const answer = await client.showSoftAsk({
            title: 'Get notified about new messages?',
            message:
              'Hear about messages, mentions and calls when RelayFlow is in the background.',
            allowText: 'Turn on',
            icon: '/icon-192.png',
          });
          // Skip when the user signed out or switched while the prompt was open
          if (answer === 'granted' && userRef.current?.id === user.id) {
            await registerPushDevice(client, compositeId);
            registeredUserIdRef.current = compositeId;
          }
        } catch (error) {
          console.error('Failed to turn on push notifications:', error);
        } finally {
          softAskOpen = false;
        }
      }
    };

    register();
  }, [client, user]);

  // Handle URL redirection query params from push notifications on mount/hydration
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const searchParams = new URLSearchParams(window.location.search);
    const convoId = searchParams.get('notificationConvoId');
    const groupId = searchParams.get('notificationGroupId');
    const isDm = searchParams.get('isDm') === 'true';
    const action = searchParams.get('notificationAction');

    if (convoId) {
      PrintLog('Redirecting via query params:', { convoId, groupId, isDm });

      if (isDm) {
        if (setIsDMMode) {
          setIsDMMode(true);
        }
        dispatch(setActiveGroup(null));
        dispatch(setActiveConversation(convoId));
      } else if (groupId) {
        if (setIsDMMode) {
          setIsDMMode(false);
        }
        dispatch(setActiveGroup(groupId));
        dispatch(setActiveChannel(convoId));
      }

      if (action === 'reply') {
        requestComposerFocus();
      }

      // Clean up search parameters from URL so they don't trigger again on refresh
      const url = new URL(window.location.href);
      url.searchParams.delete('notificationConvoId');
      url.searchParams.delete('notificationGroupId');
      url.searchParams.delete('isDm');
      url.searchParams.delete('notificationAction');
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  }, [dispatch, setIsDMMode]);
}
