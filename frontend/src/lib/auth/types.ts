// User types
export interface User {
  id: string;
  email: string;
  fullName: string;
  phoneNumber?: string;
  status?: number;
  userType?: number;
  avatar?: string;
  address?: string;
  createdAt?: string;
  updatedAt?: string;
  expiredAt?: string;
  createBy?: string;
  updateBy?: string;
}

// Token types
export interface Tokens {
  accessToken: string;
  refreshToken: string;
}

// Auth state
export interface AuthState {
  user: User | null;
  tokens: Tokens | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

// API Response types
export interface AuthResponse<T> {
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}

// Request payloads
export interface RegisterPayload {
  email: string;
  password: string;
  fullName: string;
}

export interface LoginPayload {
  provider: 'OAUTH_PROVIDER_MAIL';
  email: string;
  passWord: string; // ⚠️ API requires "passWord" not "password"
}

export interface UpdateUserPayload {
  id: string;
  email: string;
  fullName: string;
  phoneNumber?: string;
  avatar?: string;
  address?: string;
}

export interface LogoutPayload {
  access_token: string;
}

export interface RefreshTokenPayload {
  refreshToken: string;
}
