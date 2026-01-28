import { AUTH_CONFIG, AUTH_ENDPOINTS } from './constants';
import { tokenStorage } from './token';
import type {
  AuthResponse,
  RegisterPayload,
  LoginPayload,
  UpdateUserPayload,
  Tokens,
  User,
} from './types';

class AuthApiService {
  private baseUrl = AUTH_CONFIG.API_BASE_URL;
  private tenantId = AUTH_CONFIG.TENANT_ID;
  private isRefreshing = false;
  private refreshPromise: Promise<AuthResponse<{ tokens: Tokens }>> | null = null;
  
  private getHeaders(withAuth = false): HeadersInit {
    const headers: HeadersInit = {
      'Content-Type': 'application/json',
      'x-tenant-id': this.tenantId,
    };
    
    if (withAuth) {
      const token = tokenStorage.getAccessToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
    }
    
    return headers;
  }
  
  private async handleResponse<T>(response: Response): Promise<AuthResponse<T>> {
    const data = await response.json();
    
    if (!response.ok) {
      return { error: data.error || { code: 'UNKNOWN', message: response.statusText } };
    }
    
    return { data: data.data };
  }
  
  // Helper to handle 401 and retry with refresh token
  private async fetchWithAuth<T>(
    url: string,
    options: RequestInit,
    retryOnce = true
  ): Promise<AuthResponse<T>> {
    const response = await fetch(url, options);
    
    // Handle 401 - try refresh token
    if (response.status === 401 && retryOnce) {
      const refreshToken = tokenStorage.getRefreshToken();
      
      if (!refreshToken) {
        // No refresh token available
        tokenStorage.clearTokens();
        return { 
          error: { 
            code: 'UNAUTHENTICATED', 
            message: 'Session expired. Please login again.' 
          } 
        };
      }
      
      // Prevent multiple simultaneous refresh calls
      if (!this.isRefreshing) {
        this.isRefreshing = true;
        this.refreshPromise = this.refreshToken(refreshToken);
      }
      
      try {
        const refreshResult = await this.refreshPromise!;
        this.isRefreshing = false;
        this.refreshPromise = null;
        
        if (refreshResult.data?.tokens) {
          // Retry original request with new token
          const newHeaders = {
            ...options.headers,
            'Authorization': `Bearer ${refreshResult.data.tokens.accessToken}`,
          };
          
          return this.fetchWithAuth<T>(
            url,
            { ...options, headers: newHeaders },
            false // Don't retry again
          );
        } else {
          // Refresh failed
          tokenStorage.clearTokens();
          return { 
            error: { 
              code: 'UNAUTHENTICATED', 
              message: 'Session expired. Please login again.' 
            } 
          };
        }
      } catch (error) {
        this.isRefreshing = false;
        this.refreshPromise = null;
        tokenStorage.clearTokens();
        return { 
          error: { 
            code: 'UNAUTHENTICATED', 
            message: 'Session expired. Please login again.' 
          } 
        };
      }
    }
    
    return this.handleResponse<T>(response);
  }
  
  // 1. Register
  async register(payload: RegisterPayload): Promise<AuthResponse<{}>> {
    const response = await fetch(`${this.baseUrl}${AUTH_ENDPOINTS.REGISTER}`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    
    return this.handleResponse(response);
  }
  
  // 2. Login
  async login(email: string, password: string): Promise<AuthResponse<{
    tokens: Tokens;
    user: User;
  }>> {
    const payload: LoginPayload = {
      provider: 'OAUTH_PROVIDER_MAIL',
      email,
      passWord: password, // ⚠️ API requires "passWord"
    };
    
    const response = await fetch(`${this.baseUrl}${AUTH_ENDPOINTS.LOGIN}`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    
    const result = await this.handleResponse<{ tokens: Tokens; user: User }>(response);
    
    // Store tokens on successful login
    if (result.data?.tokens) {
      tokenStorage.setTokens(result.data.tokens);
    }
    
    return result;
  }
  
  // 3. Get User
  async getUser(userId: string): Promise<AuthResponse<User>> {
    return this.fetchWithAuth<User>(
      `${this.baseUrl}${AUTH_ENDPOINTS.GET_USER(userId)}`,
      {
        method: 'GET',
        headers: this.getHeaders(true),
      }
    );
  }
  
  // 4. Logout
  async logout(): Promise<AuthResponse<{ success: boolean; message: string }>> {
    const accessToken = tokenStorage.getAccessToken();
    
    const response = await fetch(`${this.baseUrl}${AUTH_ENDPOINTS.LOGOUT}`, {
      method: 'POST',
      headers: this.getHeaders(true),
      body: JSON.stringify({ access_token: accessToken }),
    });
    
    // Always clear tokens locally
    tokenStorage.clearTokens();
    
    return this.handleResponse(response);
  }
  
  // 5. Refresh Token
  async refreshToken(refreshToken: string): Promise<AuthResponse<{ tokens: Tokens }>> {
    const response = await fetch(`${this.baseUrl}${AUTH_ENDPOINTS.REFRESH}`, {
      method: 'POST',
      headers: this.getHeaders(true),
      body: JSON.stringify({ refreshToken }),
    });
    
    const result = await this.handleResponse<{ tokens: Tokens }>(response);
    
    // Update tokens if successful
    if (result.data?.tokens) {
      tokenStorage.setTokens(result.data.tokens);
    }
    
    return result;
  }
  
  // 6. Update User
  async updateUser(payload: UpdateUserPayload): Promise<AuthResponse<{}>> {
    return this.fetchWithAuth<{}>(
      `${this.baseUrl}${AUTH_ENDPOINTS.UPDATE}`,
      {
        method: 'POST',
        headers: this.getHeaders(true),
        body: JSON.stringify(payload),
      }
    );
  }
}

export const authApi = new AuthApiService();
