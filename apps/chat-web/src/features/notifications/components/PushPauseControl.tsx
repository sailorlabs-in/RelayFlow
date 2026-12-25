'use client';
import { useEffect, useState } from 'react';
import { getNotificationClient } from '@/features/notifications/utils/pushClient';
import { getOrCreateDeviceToken } from '@/utils/deviceToken';

const PAUSE_HOURS = [1, 8, 24];

interface PushPauseControlProps {
  userId: string;
  timeFormat: '12h' | '24h';
  onError: (text: string) => void;
}

/** The end of the running pause, or null. vibe-message has no call to read it. */
function readPausedUntil(storageKey: string): string | null {
  try {
    const value = localStorage.getItem(storageKey);
    return value && new Date(value).getTime() > Date.now() ? value : null;
  } catch {
    return null;
  }
}

/** Pauses pushes to this device for a few hours (vibe-message mute). */
export function PushPauseControl({
  userId,
  timeFormat,
  onError,
}: PushPauseControlProps) {
  const externalUserId = `${userId}:${getOrCreateDeviceToken()}`;
  const storageKey = `rf_push_paused_until:${externalUserId}`;
  const [pausedUntil, setPausedUntil] = useState(() =>
    readPausedUntil(storageKey),
  );
  const [saving, setSaving] = useState(false);

  // Show the pause buttons again once the pause has run out
  useEffect(() => {
    if (!pausedUntil) {
      return;
    }
    const timer = setTimeout(
      () => setPausedUntil(null),
      Math.max(0, new Date(pausedUntil).getTime() - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [pausedUntil]);

  /** Pauses for `hours`, or resumes when it is null. */
  const updatePause = async (hours: number | null) => {
    const client = getNotificationClient();
    if (client?.getPermissionState() !== 'granted') {
      onError('❌ Turn on push notifications in this browser first.');
      return;
    }
    setSaving(true);
    try {
      const until =
        hours === null
          ? await client.unmute({ externalUserId })
          : await client.mute(hours, { externalUserId });
      setPausedUntil(until);
      if (until) {
        localStorage.setItem(storageKey, until);
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch (error) {
      console.error('Failed to update the notification pause:', error);
      onError('❌ Could not update the pause. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const buttonClass =
    'min-h-11 md:min-h-9 px-3.5 rounded-lg border border-[var(--glass-border)] bg-[var(--bg-input)] text-[12.5px] font-semibold text-[var(--text-primary)] cursor-pointer transition-transform active:scale-[0.96] disabled:opacity-50 disabled:cursor-default';

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl border border-[var(--glass-border)] bg-[var(--theme-btn)]">
      <div className="flex flex-col gap-0.5">
        <span className="font-bold text-[13.5px] text-[var(--text-primary)]">
          Pause on This Device
        </span>
        <span role="status" className="text-[11.5px] text-[var(--text-muted)]">
          {pausedUntil
            ? `Paused until ${new Date(pausedUntil).toLocaleString([], {
                weekday: 'short',
                hour: 'numeric',
                minute: '2-digit',
                hour12: timeFormat !== '24h',
              })}`
            : 'Stop push notifications here for a while'}
        </span>
      </div>
      <div className="flex gap-2">
        {pausedUntil ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => updatePause(null)}
            className={buttonClass}
          >
            Resume
          </button>
        ) : (
          PAUSE_HOURS.map((hours) => (
            <button
              key={hours}
              type="button"
              disabled={saving}
              onClick={() => updatePause(hours)}
              aria-label={`Pause for ${hours} ${hours === 1 ? 'hour' : 'hours'}`}
              className={buttonClass}
            >
              {hours}h
            </button>
          ))
        )}
      </div>
    </div>
  );
}
