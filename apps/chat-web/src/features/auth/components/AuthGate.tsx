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
import { IconZap, IconShield, IconGlobe } from '@/components/Icons';
import { useAuthGateMotion } from '@/features/auth/hooks/useAuthGateMotion';
import type { Theme } from '@/components/ThemeSwitcher';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';
import { getOrCreateDeviceToken } from '@/utils/deviceToken';

export function AuthGate(): React.JSX.Element {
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

  const [isLoginMode, setIsLoginMode] = useState(true);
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
      {/* Ambient light behind the card */}
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="auth-ambient absolute -top-32 -left-24 w-md h-112 rounded-full blur-3xl opacity-40 bg-(--accent-primary)" />
        <div className="auth-ambient absolute -bottom-40 -right-24 w-120 h-120 rounded-full blur-3xl opacity-30 bg-(--accent-secondary)" />
      </div>

      {/* Theme switcher in corner */}
      <div className="auth-theme absolute top-[max(1.25rem,env(safe-area-inset-top))] right-5 z-50 md:fixed md:top-5 md:right-5">
        <ThemeSwitcher theme={theme} onChange={handleThemeChange} />
      </div>

      <div
        ref={cardRef}
        className="auth-card relative flex flex-col md:flex-row w-full max-w-112.5 md:w-225 md:max-w-full min-h-0 md:min-h-145 overflow-hidden glass-panel"
      >
        {/* Left Branding Panel */}
        <div className="auth-brand hidden md:flex relative flex-[1.1] flex-col justify-center items-center p-12 text-white text-center overflow-hidden bg-linear-to-br from-(--accent-primary) to-(--accent-secondary)">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_20%,rgba(255,255,255,0.18)_0%,transparent_65%)]" />
          {/* Drifting light orbs */}
          <div
            aria-hidden
            className="auth-orb absolute top-[12%] left-[8%] w-40 h-40 rounded-full bg-white/15 blur-2xl"
          />
          <div
            aria-hidden
            className="auth-orb absolute bottom-[10%] right-[6%] w-56 h-56 rounded-full bg-white/10 blur-2xl"
          />
          <div
            aria-hidden
            className="auth-orb absolute top-[55%] left-[35%] w-24 h-24 rounded-full bg-white/20 blur-xl"
          />
          {/* Pointer spotlight */}
          <div
            aria-hidden
            className="auth-spotlight absolute -left-40 -top-40 w-80 h-80 rounded-full opacity-0 bg-[radial-gradient(circle,rgba(255,255,255,0.28)_0%,transparent_70%)]"
          />

          {/* Brand icon */}
          <div className="auth-logo relative z-10 w-14 h-14 rounded-2xl overflow-hidden mb-6 bg-[rgba(255,255,255,0.1)] border border-[rgba(255,255,255,0.15)] backdrop-blur-sm shadow-[0_10px_30px_rgba(0,0,0,0.18)]">
            <img
              src="/logo.png"
              alt="RelayFlow Logo"
              className="w-full h-full object-cover"
            />
          </div>

          <h1
            aria-label="RelayFlow"
            className="relative z-10 text-[38px] font-bold tracking-tight mb-3 perspective-[600px]"
          >
            {'RelayFlow'.split('').map((ch, i) => (
              <span key={i} aria-hidden className="auth-letter inline-block">
                {ch}
              </span>
            ))}
          </h1>
          <p className="auth-tagline relative z-10 text-[15px] leading-relaxed opacity-85 max-w-65">
            Ultra-fast, real-time messaging with NestJS WebSocket Gateway.
          </p>

          <div className="relative z-10 flex flex-col gap-2.5 mt-8 w-full">
            {[
              { icon: <IconZap />, text: 'Sub-millisecond delivery' },
              { icon: <IconShield />, text: 'JWT-secured channels' },
              { icon: <IconGlobe />, text: 'Real-time presence sync' },
            ].map(({ icon, text }) => (
              <div
                key={text}
                className="auth-pill flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-[13px] text-left bg-[rgba(255,255,255,0.12)] backdrop-blur-sm"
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
          <div className="auth-mobile-brand md:hidden flex items-center gap-3 mb-7">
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
