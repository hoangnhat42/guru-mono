export const AUTH_CONFIG = {
  API_BASE_URL: process.env.NEXT_PUBLIC_AUTH_API_URL || 'http://194.233.87.195:8083',
  TENANT_ID: process.env.NEXT_PUBLIC_TENANT_ID || '00000000-0000-0000-0000-000000000001',
  
  // Cookie/Storage keys
  ACCESS_TOKEN_KEY: 'guru_access_token',
  REFRESH_TOKEN_KEY: 'guru_refresh_token',
  USER_KEY: 'guru_user',
  
  // Token expiry buffer (refresh 5 min before expiry)
  TOKEN_EXPIRY_BUFFER: 5 * 60 * 1000,
} as const;

export const AUTH_ENDPOINTS = {
  REGISTER: '/auth/register',
  LOGIN: '/auth/login',
  LOGOUT: '/auth/logout',
  REFRESH: '/auth/refresh',
  UPDATE: '/auth/update',
  GET_USER: (userId: string) => `/auth/user/${userId}`,
} as const;

export const AUTH_ERRORS = {
  ALREADY_EXISTS: 'ALREADY_EXISTS',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  INVALID_CREDENTIALS: 'invalid credentials',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
} as const;

export const ROUTES = {
  HOME: '/',
  LOGIN: '/login',
  REGISTER: '/register',
  PROFILE: '/profile',
  SETTINGS: '/settings',
  PROJECTS: '/projects',
} as const;
