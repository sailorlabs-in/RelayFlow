'use client';

import React, { useState, useEffect, useRef } from 'react';

import { useAppDispatch, useAppSelector } from '@/store';
import {
  clearAuthError,
  cancelVerification,
  setThemeMode,
} from '@/store/slices/authSlice';

import { ForgotPasswordForm } from './ForgotPasswordForm';
import { LoginForm } from './LoginForm';
import { ResetPasswordForm } from './ResetPasswordForm';
import { SignUpForm } from './SignUpForm';
import { TwoFactorForm } from './TwoFactorForm';
import { VerifyEmailForm } from './VerifyEmailForm';
import { IconCamera, IconChat, IconPeople } from '@/components/Icons';
import { useAuthGateMotion } from '@/features/auth/hooks/useAuthGateMotion';
import type { Theme } from '@/components/ThemeSwitcher';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';
import { getOrCreateDeviceToken } from '@/utils/deviceToken';

export type AuthMode = 'login' | 'signup';

export function AuthGate({
  initialMode = 'login',
}: {
  /** The form shown first. */
  initialMode?: AuthMode;
}): React.JSX.Element {
  const dispatch = useAppDispatch();

  const {
    themeMode: theme,
    requiresVerification,
    requires2FA,
    verificationEmail,
    temp2FAUserId,
    isAuthenticated,
    user,
  } = useAppSelector((s) => s.auth);

  // If user is already logged in, redirect directly to dashboard
  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    if (isAuthenticated) {
      window.location.replace('/');
    }
  }, [isAuthenticated, user]);

  // When login/authentication succeeds, replace the current history entry so login is removed
  useEffect(() => {
    if (isAuthenticated && typeof window !== 'undefined') {
      window.history.replaceState(
        { rfMobile: true, depth: 0, isBase: true },
        '',
        window.location.pathname,
      );
    }
  }, [isAuthenticated]);

  const [isLoginMode, setIsLoginMode] = useState(initialMode === 'login');
  const [isForgotPasswordMode, setIsForgotPasswordMode] = useState(false);
  const [prefilledEmail, setPrefilledEmail] = useState('');
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string>(() =>
    typeof window !== 'undefined' ? getOrCreateDeviceToken() : '',
  );

  // Initialize Device ID and search URL reset tokens
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const dId = getOrCreateDeviceToken();
      setDeviceId(dId);

      const params = new URLSearchParams(window.location.search);
      const token = params.get('token');
      if (token) {
        setResetToken(token);
      }
    }
  }, []);

  const pageRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const authError = useAppSelector((s) => s.auth.error);

  const handleThemeChange = (t: Theme) => {
    dispatch(setThemeMode(t));
  };

  const handleCancelVerification = () => {
    dispatch(cancelVerification());
    setIsLoginMode(true);
    setIsForgotPasswordMode(false);
  };

  const renderActiveForm = () => {
    if (resetToken) {
      return (
        <ResetPasswordForm
          token={resetToken}
          onSuccess={() => {
            setResetToken(null);
            // Remove token from query parameters without reloading
            if (typeof window !== 'undefined' && window.history) {
              const url = new URL(window.location.href);
              url.searchParams.delete('token');
              window.history.replaceState({}, '', url.toString());
            }
            setIsLoginMode(true);
            setIsForgotPasswordMode(false);
          }}
        />
      );
    }

    if (requiresVerification && verificationEmail) {
      return (
        <VerifyEmailForm
          email={verificationEmail}
          onCancel={handleCancelVerification}
        />
      );
    }

    if (requires2FA && temp2FAUserId && verificationEmail) {
      return (
        <TwoFactorForm
          userId={temp2FAUserId}
          email={verificationEmail}
          deviceId={deviceId}
          onCancel={handleCancelVerification}
        />
      );
    }

    if (isForgotPasswordMode) {
      return (
        <ForgotPasswordForm onCancel={() => setIsForgotPasswordMode(false)} />
      );
    }

    if (isLoginMode) {
      return (
        <LoginForm
          prefilledEmail={prefilledEmail}
          deviceId={deviceId}
          onSwitchToSignUp={() => {
            setIsLoginMode(false);
            dispatch(clearAuthError());
          }}
          onSwitchToForgotPassword={() => {
            setIsForgotPasswordMode(true);
            dispatch(clearAuthError());
          }}
        />
      );
    }

    return (
      <SignUpForm
        onSwitchToSignIn={(email) => {
          if (email) {
            setPrefilledEmail(email);
          }
          setIsLoginMode(true);
          dispatch(clearAuthError());
        }}
      />
    );
  };

  const formKey = resetToken
    ? 'reset'
    : requiresVerification && verificationEmail
      ? 'verify'
      : requires2FA && temp2FAUserId && verificationEmail
        ? '2fa'
        : isForgotPasswordMode
          ? 'forgot'
          : isLoginMode
            ? 'login'
            : 'signup';

  useAuthGateMotion({ pageRef, cardRef, stageRef, formKey, authError });

  return (
    <div
      ref={pageRef}
      className="relative grid place-items-center min-h-dvh w-screen p-4 sm:p-6 overflow-y-auto overflow-x-hidden bg-theme-primary"
    >
      {/* Ambient light behind the card: soft radial glows that drift slowly
          (transform and opacity only, see "Auth ambient" in global.css). The
          auth card drops its backdrop blur there, so the drift never makes
          it re-blur. */}
      <div aria-hidden className="auth-ambient">
        <span className="auth-ambient-glow auth-ambient-glow--a" />
        <span className="auth-ambient-glow auth-ambient-glow--b" />
        <span className="auth-ambient-glow auth-ambient-glow--c" />
      </div>

      {/* Theme switcher in corner */}
      <div className="absolute top-[max(1.25rem,env(safe-area-inset-top))] right-5 z-50 md:fixed md:top-5 md:right-5">
        <ThemeSwitcher theme={theme} onChange={handleThemeChange} />
      </div>

      <div
        ref={cardRef}
        className="auth-card relative flex flex-col md:flex-row w-full max-w-112.5 md:w-225 md:max-w-full min-h-0 md:min-h-145 overflow-hidden glass-panel"
      >
        {/* Left Branding Panel */}
        <div className="auth-brand hidden md:flex relative flex-[1.1] flex-col justify-center items-center p-12 text-white text-center overflow-hidden bg-linear-to-br from-(--accent-primary) to-(--accent-secondary)">
          <div
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.18)_0%,transparent_65%),radial-gradient(circle_at_85%_90%,rgba(255,255,255,0.1)_0%,transparent_55%)]"
          />

          {/* Brand icon */}
          <div className="auth-reveal relative z-10 w-14 h-14 rounded-2xl overflow-hidden mb-6 bg-[rgba(255,255,255,0.1)] border border-[rgba(255,255,255,0.15)] shadow-[0_10px_30px_rgba(0,0,0,0.18)]">
            <img
              src="/logo.png"
              alt="RelayFlow Logo"
              className="w-full h-full object-cover"
            />
          </div>

          <h1 className="auth-reveal relative z-10 text-[38px] font-bold tracking-tight mb-3">
            RelayFlow
          </h1>
          <p className="auth-reveal relative z-10 text-[15px] leading-relaxed opacity-85 max-w-65">
            One place to message, meet and call your people.
          </p>

          <div className="relative z-10 flex flex-col gap-2.5 mt-8 w-full">
            {[
              {
                icon: <IconChat />,
                text: 'Direct messages and group channels',
              },
              { icon: <IconCamera size={16} />, text: 'Voice and video calls' },
              { icon: <IconPeople />, text: 'See which friends are around' },
            ].map(({ icon, text }) => (
              <div
                key={text}
                className="auth-reveal flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-[13px] text-left bg-[rgba(255,255,255,0.12)] [&_svg]:size-4"
              >
                {icon}
                <span>{text}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Right Form Panel */}
        <div className="flex-1 flex flex-col justify-center p-6 sm:p-12 bg-theme-chat">
          {/* Compact brand on phones, where the branding panel is hidden */}
          <div className="auth-reveal md:hidden flex items-center gap-3 mb-7">
            <img
              src="/logo.png"
              alt=""
              className="w-11 h-11 rounded-[14px] object-cover shadow-(--btn-shadow)"
            />
            <span className="text-[22px] font-bold tracking-tight text-theme-primary">
              RelayFlow
            </span>
          </div>
          <div ref={stageRef} key={formKey}>
            {renderActiveForm()}
          </div>
        </div>
      </div>
    </div>
  );
}
