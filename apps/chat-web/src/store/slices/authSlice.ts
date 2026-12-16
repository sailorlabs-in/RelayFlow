import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import ApiRequest from '@/utils/ApiRequest';
import { encryptPassword } from '@/utils/passwordEncryption';
import { getOrCreateDeviceToken } from '@/utils/deviceToken';

export interface User {
  id: string;
  email: string;
  username?: string;
  displayName?: string;
  avatarUrl?: string;
  avatarThumbnailUrl?: string;
  themeMode?: string;
  themeSchema?: string;
  timeFormat?: '12h' | '24h';
  status?: string;
  visibility?: string;
  notificationsEnabled?: boolean;
  notificationsDmEnabled?: boolean;
  notificationsGroupEnabled?: boolean;
  groupNotificationPref?: 'all' | 'mention' | 'none';
  notificationsInAppEnabled?: boolean;
  notificationsFriendRequestEnabled?: boolean;
  isTwoFactorEnabled?: boolean;
  twoFactorOnlyNewDevice?: boolean;
  loggedInDevices?: string;
  groupOrder?: string;
  customThemes?: string;
  role?: string;
  warnings?: string[];
  retentionMediaDays?: number;
  retentionMessageDays?: number;
  hotReactions?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthState {
  user: User | null;
  /** True while a cookie session exists; tokens never reach JavaScript. */
  isAuthenticated: boolean;
  status: 'idle' | 'loading' | 'succeeded' | 'failed';
  error: string | null;
  themeMode: 'dark' | 'light' | 'system';
  themeSchema: string;
  timeFormat: '12h' | '24h';
  requiresVerification: boolean;
  requires2FA: boolean;
  verificationEmail: string | null;
  temp2FAUserId: string | null;
  /** "Keep me signed in" from the login form, sent again by the 2FA / email step. */
  keepMeSignedIn: boolean;
}

const isBrowser = typeof window !== 'undefined';

const syncHotReactionsStorage = (hotReactions?: string, userId?: string) => {
  if (!isBrowser || !hotReactions) {
    return;
  }
  try {
    localStorage.setItem('rf-hot-reactions', hotReactions);
    if (userId) {
      localStorage.setItem(`rf-hot-reactions-${userId}`, hotReactions);
    }
    const parsed = JSON.parse(hotReactions);
    if (Array.isArray(parsed) && parsed.length > 0) {
      window.dispatchEvent(
        new CustomEvent('rf-hot-reactions-updated', {
          detail: { reactions: parsed, userId },
        }),
      );
    }
  } catch {
    // ignore
  }
};

const initialState: AuthState = {
  user: null,
  isAuthenticated: false,
  status: 'idle',
  error: null,
  themeMode: 'system',
  themeSchema: 'arctic_glass',
  timeFormat: '12h',
  requiresVerification: false,
  requires2FA: false,
  verificationEmail: null,
  temp2FAUserId: null,
  keepMeSignedIn: false,
};

// Async Thunk for User Registration
export const registerUser = createAsyncThunk(
  'auth/register',
  async (
    payload: {
      email: string;
      password: string;
      username: string;
      displayName?: string;
    },
    { rejectWithValue },
  ) => {
    try {
      const response = await ApiRequest(
        '/auth/register',
        'post',
        { ...payload, password: await encryptPassword(payload.password) },
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        (!error.response && error.message) ||
        'Registration failed. Please try again.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk for User Login
export const loginUser = createAsyncThunk(
  'auth/login',
  async (
    payload: {
      email: string;
      password: string;
      deviceId?: string;
      keepMeSignedIn?: boolean;
    },
    { rejectWithValue },
  ) => {
    try {
      const deviceId = payload.deviceId || getOrCreateDeviceToken();
      const response = await ApiRequest(
        '/auth/login',
        'post',
        {
          ...payload,
          password: await encryptPassword(payload.password),
          deviceId,
          keepMeSignedIn: payload.keepMeSignedIn === true,
        },
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        (!error.response && error.message) ||
        'Login failed. Invalid email or password.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk for Verifying Email OTP
export const verifyEmailOtp = createAsyncThunk(
  'auth/verifyEmail',
  async (
    payload: { email: string; otp: string; deviceId?: string },
    { rejectWithValue, getState },
  ) => {
    try {
      const deviceId = payload.deviceId || getOrCreateDeviceToken();
      const { keepMeSignedIn } = (getState() as { auth: AuthState }).auth;
      const response = await ApiRequest(
        '/auth/verify-email',
        'post',
        { ...payload, deviceId, keepMeSignedIn },
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Verification failed. Invalid or expired OTP.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk for Verifying 2FA OTP
export const verify2FaOtp = createAsyncThunk(
  'auth/verify2Fa',
  async (
    payload: {
      userId: string;
      otp: string;
      deviceId?: string;
      rememberDevice?: boolean;
    },
    { rejectWithValue, getState },
  ) => {
    try {
      const deviceId = payload.deviceId || getOrCreateDeviceToken();
      const { keepMeSignedIn } = (getState() as { auth: AuthState }).auth;
      const response = await ApiRequest(
        '/auth/verify-2fa',
        'post',
        { ...payload, deviceId, keepMeSignedIn },
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        '2FA verification failed. Invalid or expired OTP.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk for Resending Verification Code
export const resendVerificationCode = createAsyncThunk(
  'auth/resendVerification',
  async (payload: { email: string }, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        '/auth/resend-verification',
        'post',
        payload,
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to resend verification code.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk to request a password reset link
export const forgotPassword = createAsyncThunk(
  'auth/forgotPassword',
  async (email: string, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        '/auth/forgot-password',
        'post',
        { email },
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to request reset link.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk to reset password with token
export const resetPassword = createAsyncThunk(
  'auth/resetPassword',
  async (payload: { token: string; password: string }, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        '/auth/reset-password',
        'post',
        { ...payload, password: await encryptPassword(payload.password) },
        false,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        (!error.response && error.message) ||
        'Reset failed. The token is invalid or has expired.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk to check username availability
export const checkUsernameAvailability = createAsyncThunk(
  'auth/checkUsername',
  async (username: string, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        `/users/check-username?username=${username}`,
        'get',
        {},
        true,
      );
      return response; // returns { available: boolean }
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to check username.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk for Updating User Profile / Settings
export const updateUserProfile = createAsyncThunk(
  'auth/updateProfile',
  async (
    payload: {
      displayName?: string;
      username?: string;
      password?: string;
      themeMode?: string;
      themeSchema?: string;
      status?: string;
      visibility?: string;
      notificationsEnabled?: boolean;
      notificationsDmEnabled?: boolean;
      notificationsGroupEnabled?: boolean;
      groupNotificationPref?: 'all' | 'mention' | 'none';
      notificationsInAppEnabled?: boolean;
      notificationsFriendRequestEnabled?: boolean;
      isTwoFactorEnabled?: boolean;
      twoFactorOnlyNewDevice?: boolean;
      avatarUrl?: string;
      avatarThumbnailUrl?: string;
      groupOrder?: string;
      customThemes?: string;
      hotReactions?: string;
      retentionMediaDays?: number;
      retentionMessageDays?: number;
    },
    { rejectWithValue },
  ) => {
    try {
      // A new password is RSA-encrypted like on login and sign-up.
      const body = payload.password
        ? { ...payload, password: await encryptPassword(payload.password) }
        : payload;
      const response = await ApiRequest('/users/profile', 'patch', body, true);
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        (!error.response && error.message) ||
        'Failed to update profile settings.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunk to fetch current user profile
export const fetchCurrentUser = createAsyncThunk(
  'auth/fetchCurrentUser',
  async (_, { rejectWithValue }) => {
    try {
      const response = await ApiRequest('/users/me', 'get', {}, true);
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to fetch user profile.';
      return rejectWithValue(errorMsg);
    }
  },
);

// Async Thunks for device sessions
export const fetchDevices = createAsyncThunk(
  'auth/fetchDevices',
  async (_, { rejectWithValue }) => {
    try {
      const response = await ApiRequest('/users/devices', 'get', {}, true);
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to fetch active devices.';
      return rejectWithValue(errorMsg);
    }
  },
);

export const logoutDevice = createAsyncThunk(
  'auth/logoutDevice',
  async (deviceId: string, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        `/users/devices/${deviceId}/logout`,
        'post',
        {},
        true,
      );
      return { deviceId, data: response.data };
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to logout device.';
      return rejectWithValue(errorMsg);
    }
  },
);

export const toggleDeviceNotification = createAsyncThunk(
  'auth/toggleDeviceNotification',
  async (
    payload: { deviceId: string; enabled: boolean },
    { rejectWithValue },
  ) => {
    try {
      const response = await ApiRequest(
        `/users/devices/${payload.deviceId}/notification`,
        'patch',
        { enabled: payload.enabled },
        true,
      );
      return {
        deviceId: payload.deviceId,
        enabled: payload.enabled,
        data: response.data,
      };
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to toggle device notification.';
      return rejectWithValue(errorMsg);
    }
  },
);

export const sendTestNotification = createAsyncThunk(
  'auth/sendTestNotification',
  async (deviceId: string, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        `/users/devices/${deviceId}/test-notification`,
        'post',
        {},
        true,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to send test notification.';
      return rejectWithValue(errorMsg);
    }
  },
);

export const registerDeviceSession = createAsyncThunk(
  'auth/registerDeviceSession',
  async (deviceId: string, { rejectWithValue }) => {
    try {
      const response = await ApiRequest(
        '/users/devices/register',
        'post',
        { deviceId },
        true,
      );
      return response.data;
    } catch (error: any) {
      const errorMsg =
        error.response?.data?.error?.message ||
        error.response?.data?.message ||
        'Failed to register device session.';
      return rejectWithValue(errorMsg);
    }
  },
);

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    restoreSession: (state) => {
      if (isBrowser) {
        // Tokens used to live in localStorage; drop any left behind.
        localStorage.removeItem('chat_token');
        localStorage.removeItem('access_token');

        const userVal = localStorage.getItem('chat_user');
        const theme = localStorage.getItem('rf-theme') || 'system';
        const schema =
          localStorage.getItem('rf-theme-schema') || 'arctic_glass';
        const timeFormat = localStorage.getItem('rf-time-format') || '12h';

        // The cached profile only restores the UI optimistically; the session
        // itself is the httpOnly cookie, checked by the first API/socket call.
        if (userVal) {
          try {
            const parsedUser = JSON.parse(userVal);
            state.isAuthenticated = true;
            state.user = parsedUser;
            state.themeMode = theme as 'dark' | 'light' | 'system';
            state.themeSchema = schema;
            state.timeFormat = timeFormat as '12h' | '24h';
            state.status = 'succeeded';
            if (parsedUser?.hotReactions) {
              syncHotReactionsStorage(parsedUser.hotReactions, parsedUser.id);
            }
          } catch (_) {
            localStorage.removeItem('chat_user');
          }
        }
      }
    },
    /** Clears local auth state; used when the server session is gone. */
    sessionEnded: (state) => {
      state.user = null;
      state.isAuthenticated = false;
      state.status = 'idle';
      state.error = null;
      state.requiresVerification = false;
      state.requires2FA = false;
      state.verificationEmail = null;
      state.temp2FAUserId = null;
      if (isBrowser) {
        localStorage.removeItem('chat_user');
      }
    },
    clearAuthError: (state) => {
      state.error = null;
    },
    cancelVerification: (state) => {
      state.requiresVerification = false;
      state.requires2FA = false;
      state.verificationEmail = null;
      state.temp2FAUserId = null;
      state.error = null;
      state.status = 'idle';
    },
    setThemeMode: (state, action) => {
      state.themeMode = action.payload;
      if (isBrowser) {
        localStorage.setItem('rf-theme', action.payload);
      }
    },
    setThemeSchema: (state, action) => {
      state.themeSchema = action.payload;
      if (isBrowser) {
        localStorage.setItem('rf-theme-schema', action.payload);
      }
    },
    setTimeFormat: (state, action) => {
      state.timeFormat = action.payload;
      if (isBrowser) {
        localStorage.setItem('rf-time-format', action.payload);
      }
      if (state.user) {
        state.user.timeFormat = action.payload;
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
        }
      }
    },
    setLocalCustomThemes: (state, action) => {
      if (state.user) {
        state.user.customThemes = action.payload;
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
        }
      }
    },
    updateUserStatusOptimistic: (state, action) => {
      if (state.user) {
        state.user.status = action.payload;
        if (isBrowser) {
          const cachedUser = localStorage.getItem('chat_user');
          if (cachedUser) {
            try {
              const u = JSON.parse(cachedUser);
              u.status = action.payload;
              localStorage.setItem('chat_user', JSON.stringify(u));
            } catch {
              // Ignore invalid cached user data.
            }
          }
        }
      }
    },
    addWarning: (state, action) => {
      if (state.user) {
        if (!state.user.warnings) {
          state.user.warnings = [];
        }
        state.user.warnings.push(action.payload);
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
        }
      }
    },
    updateRole: (state, action) => {
      if (state.user) {
        state.user.role = action.payload;
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
        }
      }
    },
    adminUpdateUserIdentity: (
      state,
      action: {
        payload: { username?: string; displayName?: string };
      },
    ) => {
      if (state.user) {
        if (action.payload.username !== undefined) {
          state.user.username = action.payload.username;
        }
        if (action.payload.displayName !== undefined) {
          state.user.displayName = action.payload.displayName;
        }
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
        }
      }
    },
    setLocalHotReactions: (state, action) => {
      if (state.user) {
        state.user.hotReactions = action.payload;
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
          if (action.payload) {
            try {
              localStorage.setItem('rf-hot-reactions', action.payload);
              localStorage.setItem(
                `rf-hot-reactions-${state.user.id}`,
                action.payload,
              );
            } catch {
              // ignore
            }
          }
        }
      }
    },
    syncCurrentUser: (state, action) => {
      if (action.payload) {
        state.user = { ...state.user, ...action.payload };
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(state.user));
        }
      }
    },
  },
  extraReducers: (builder) => {
    // Register
    builder
      .addCase(registerUser.pending, (state) => {
        state.status = 'loading';
        state.error = null;
        state.keepMeSignedIn = false;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.error = null;
        if (action.payload && action.payload.email) {
          state.requiresVerification = true;
          state.verificationEmail = action.payload.email;
        }
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      });

    // Login
    builder
      .addCase(loginUser.pending, (state, action) => {
        state.status = 'loading';
        state.error = null;
        state.keepMeSignedIn = action.meta.arg.keepMeSignedIn === true;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.error = null;

        if (action.payload?.requiresVerification) {
          state.status = 'succeeded';
          state.requiresVerification = true;
          state.verificationEmail = action.payload.email;
        } else if (action.payload?.requires2FA) {
          state.status = 'succeeded';
          state.requires2FA = true;
          state.temp2FAUserId = action.payload.userId;
          state.verificationEmail = action.payload.email;
        } else {
          state.status = 'succeeded';
          state.isAuthenticated = true;
          state.user = action.payload.user;

          const userTheme = action.payload.user?.themeMode || 'system';
          const userSchema = action.payload.user?.themeSchema || 'arctic_glass';
          const userTimeFormat = action.payload.user?.timeFormat || '12h';
          state.themeMode = userTheme;
          state.themeSchema = userSchema;
          state.timeFormat = userTimeFormat;

          if (isBrowser) {
            localStorage.setItem(
              'chat_user',
              JSON.stringify(action.payload.user),
            );
            localStorage.setItem('rf-theme', userTheme);
            localStorage.setItem('rf-theme-schema', userSchema);
            localStorage.setItem('rf-time-format', userTimeFormat);
            if (action.payload.user?.hotReactions) {
              syncHotReactionsStorage(
                action.payload.user.hotReactions,
                action.payload.user.id,
              );
            }
          }
        }
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      });

    // Verify Email
    builder
      .addCase(verifyEmailOtp.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(verifyEmailOtp.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.requiresVerification = false;
        state.verificationEmail = null;
        state.error = null;

        const userTheme = action.payload.user?.themeMode || 'system';
        const userSchema = action.payload.user?.themeSchema || 'arctic_glass';
        const userTimeFormat = action.payload.user?.timeFormat || '12h';
        state.themeMode = userTheme;
        state.themeSchema = userSchema;
        state.timeFormat = userTimeFormat;

        if (isBrowser) {
          localStorage.setItem(
            'chat_user',
            JSON.stringify(action.payload.user),
          );
          localStorage.setItem('rf-theme', userTheme);
          localStorage.setItem('rf-theme-schema', userSchema);
          localStorage.setItem('rf-time-format', userTimeFormat);
        }
      })
      .addCase(verifyEmailOtp.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      });

    // Verify 2FA
    builder
      .addCase(verify2FaOtp.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(verify2FaOtp.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.isAuthenticated = true;
        state.user = action.payload.user;
        state.requires2FA = false;
        state.temp2FAUserId = null;
        state.verificationEmail = null;
        state.error = null;

        const userTheme = action.payload.user?.themeMode || 'system';
        const userSchema = action.payload.user?.themeSchema || 'arctic_glass';
        const userTimeFormat = action.payload.user?.timeFormat || '12h';
        state.themeMode = userTheme;
        state.themeSchema = userSchema;
        state.timeFormat = userTimeFormat;

        if (isBrowser) {
          localStorage.setItem(
            'chat_user',
            JSON.stringify(action.payload.user),
          );
          localStorage.setItem('rf-theme', userTheme);
          localStorage.setItem('rf-theme-schema', userSchema);
          localStorage.setItem('rf-time-format', userTimeFormat);
          if (action.payload.user?.hotReactions) {
            syncHotReactionsStorage(
              action.payload.user.hotReactions,
              action.payload.user.id,
            );
          }
        }
      })
      .addCase(verify2FaOtp.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      });

    // Update Profile
    builder
      .addCase(updateUserProfile.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(updateUserProfile.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.user = action.payload;
        state.error = null;

        const userTheme = action.payload?.themeMode || state.themeMode;
        const userSchema = action.payload?.themeSchema || state.themeSchema;
        const userTimeFormat = action.payload?.timeFormat || state.timeFormat;
        state.themeMode = userTheme;
        state.themeSchema = userSchema;
        state.timeFormat = userTimeFormat;

        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(action.payload));
          localStorage.setItem('rf-theme', userTheme);
          localStorage.setItem('rf-theme-schema', userSchema);
          localStorage.setItem('rf-time-format', userTimeFormat);
          if (action.payload?.hotReactions) {
            syncHotReactionsStorage(
              action.payload.hotReactions,
              action.payload.id,
            );
          }
        }
      })
      .addCase(updateUserProfile.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload as string;
      });

    // Fetch Current User
    builder
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.user = action.payload;
        if (isBrowser) {
          localStorage.setItem('chat_user', JSON.stringify(action.payload));
          if (action.payload?.hotReactions) {
            syncHotReactionsStorage(
              action.payload.hotReactions,
              action.payload.id,
            );
          }
        }
      })
      .addCase(fetchCurrentUser.rejected, (state, action) => {
        state.status = 'failed';
        state.error =
          (action.payload as string) || 'Failed to fetch current user profile.';
      });
  },
});

export const {
  sessionEnded,
  clearAuthError,
  cancelVerification,
  setThemeMode,
  setThemeSchema,
  setTimeFormat,
  setLocalCustomThemes,
  updateUserStatusOptimistic,
  restoreSession,
  addWarning,
  updateRole,
  adminUpdateUserIdentity,
  setLocalHotReactions,
  syncCurrentUser,
} = authSlice.actions;

/**
 * Signs out: ends the device session on the server (revokes the refresh
 * token and clears the cookies), then clears local state even if the server
 * could not be reached.
 */
export const logoutUser = createAsyncThunk(
  'auth/logout',
  async (_, { dispatch }) => {
    try {
      await ApiRequest('/auth/logout', 'post', {}, false);
    } catch {
      // Local sign-out still proceeds; the cookies expire on their own.
    }
    dispatch(sessionEnded());
  },
);
export default authSlice.reducer;
