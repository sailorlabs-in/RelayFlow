import React from 'react';
import { useAppDispatch, useAppSelector } from '@/store';
import {
  setActiveChannel,
  localSetSelfVoiceChannel,
} from '@/store/slices/groupsSlice';
import { setActiveConversation } from '@/store/slices/chatSlice';
import { socketManager } from '@/store/socketManager';

export const MobileVoiceOverlay = (): React.JSX.Element | null => {
  const dispatch = useAppDispatch();
  const { user } = useAppSelector((s) => s.auth);
  const {
    groups: rawGroups,
    activeChannelId,
    activeVoiceChannelId,
    voiceStates,
  } = useAppSelector((s) => s.groups);
  const groups = Array.isArray(rawGroups) ? rawGroups : [];

  if (!user || !activeVoiceChannelId) {
    return null;
  }

  let voiceGroup = null;
  let voiceChannel = null;

  for (const g of groups) {
    const ch = g.channels?.find((c) => c.id === activeVoiceChannelId);
    if (ch) {
      voiceGroup = g;
      voiceChannel = ch;
      break;
    }
  }

  if (!voiceGroup || !voiceChannel) {
    return null;
  }

  const isSelfMuted = voiceStates[user.id]?.isMuted || false;

  return (
    <div className="mx-3 mb-2 pl-3.5 pr-1.5 py-1.5 rounded-2xl flex items-center justify-between gap-3 shrink-0 z-50 bg-(--dropdown-bg)/90 backdrop-blur-xl border border-glass shadow-[0_8px_24px_rgba(0,0,0,0.25)] animate-slide-up">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className="relative flex w-2.5 h-2.5 shrink-0">
          <span className="absolute inset-0 rounded-full bg-emerald-500 animate-ping opacity-60" />
          <span className="relative w-2.5 h-2.5 rounded-full bg-emerald-500" />
        </span>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold leading-tight truncate text-theme-primary">
            #{voiceChannel.name}
          </p>
          <p className="text-[12px] text-emerald-500 leading-tight truncate">
            Voice connected · {voiceGroup.name}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={() => {
            socketManager.updateVoiceState(
              !isSelfMuted,
              voiceStates[user.id]?.isDeafened || false,
            );
          }}
          aria-label={isSelfMuted ? 'Unmute' : 'Mute'}
          aria-pressed={isSelfMuted}
          className={`w-11 h-11 flex items-center justify-center rounded-full border-0 active:scale-90 transition-transform duration-100 ${
            isSelfMuted
              ? 'bg-(--danger-bg) text-(--danger)'
              : 'bg-(--theme-btn-hover) text-theme-primary'
          }`}
        >
          {isSelfMuted ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              className="w-5 h-5"
            >
              <line x1="1" y1="1" x2="23" y2="23" />
              <path d="M9 9v3a3 3 0 0 0 5.12 2.12M15 9.34V4a3 3 0 0 0-5.94-.6" />
              <path d="M17 16.95A7 7 0 0 1 5 12v-2m14 0v2a7 7 0 0 1-.11 1.23" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              className="w-5 h-5"
            >
              <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="23" />
              <line x1="8" y1="23" x2="16" y2="23" />
            </svg>
          )}
        </button>
        <button
          onClick={() => {
            if (activeVoiceChannelId === activeChannelId) {
              dispatch(setActiveChannel(null));
              dispatch(setActiveConversation(null));
            }
            dispatch(localSetSelfVoiceChannel(null));
            socketManager.leaveVoice();
          }}
          aria-label="Disconnect"
          className="w-11 h-11 flex items-center justify-center rounded-full border-0 bg-red-500 text-white active:scale-90 transition-transform duration-100"
        >
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            className="w-5 h-5"
          >
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </div>
  );
};
