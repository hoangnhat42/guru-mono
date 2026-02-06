import Cookies from 'js-cookie';
import { AUTH_CONFIG } from './constants';
import type { Tokens, User } from './types';

// Secure cookie options
// Secure cookie options
const getCookieOptions = () => {
  const isSecure = typeof window !== 'undefined'
    ? window.location.protocol === 'https:'
    : process.env.NODE_ENV === 'production';

  return {
    secure: isSecure,
    sameSite: 'lax' as const,
    path: '/',
  };
};

export const tokenStorage = {
  // Get tokens
  getAccessToken: (): string | null => {
    if (typeof window === 'undefined') return null;
    return Cookies.get(AUTH_CONFIG.ACCESS_TOKEN_KEY) || null;
  },

  getRefreshToken: (): string | null => {
    if (typeof window === 'undefined') return null;
    return Cookies.get(AUTH_CONFIG.REFRESH_TOKEN_KEY) || null;
  },

  // Set tokens
  setTokens: (tokens: Tokens): void => {
    const options = getCookieOptions();
    Cookies.set(AUTH_CONFIG.ACCESS_TOKEN_KEY, tokens.accessToken, {
      ...options,
      expires: 7, // 7 days
    });
    Cookies.set(AUTH_CONFIG.REFRESH_TOKEN_KEY, tokens.refreshToken, {
      ...options,
      expires: 15, // 15 days
    });
  },

  // Clear tokens
  clearTokens: (): void => {
    Cookies.remove(AUTH_CONFIG.ACCESS_TOKEN_KEY, { path: '/' });
    Cookies.remove(AUTH_CONFIG.REFRESH_TOKEN_KEY, { path: '/' });
  },

  // Check if token is expired
  isTokenExpired: (token: string): boolean => {
    try {
      // Parse JWT without verification (format: header.payload.signature)
      const parts = token.split('.');
      if (parts.length !== 3) return true;

      const payload = JSON.parse(atob(parts[1]));
      if (!payload.exp) return true;

      const expiryTime = payload.exp * 1000;
      return Date.now() >= expiryTime - AUTH_CONFIG.TOKEN_EXPIRY_BUFFER;
    } catch {
      return true;
    }
  },

  // Get user from token
  getUserFromToken: (token: string): Partial<User> | null => {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) return null;

      const payload = JSON.parse(atob(parts[1])) as {
        user_id: string;
        email: string;
        full_name: string;
      };

      return {
        id: payload.user_id,
        email: payload.email,
        fullName: payload.full_name,
      };
    } catch {
      return null;
    }
  },
};
