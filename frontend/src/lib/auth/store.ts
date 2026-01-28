'use client';

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { authApi } from './api';
import { tokenStorage } from './token';
import type { User, AuthState } from './types';

interface AuthActions {
  // Actions
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (email: string, password: string, fullName: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  updateUser: (data: Partial<User>) => Promise<{ success: boolean; error?: string }>;
  refreshUser: () => Promise<void>;
  
  // Internal
  setUser: (user: User | null) => void;
  setLoading: (loading: boolean) => void;
  initialize: () => Promise<void>;
}

type AuthStore = AuthState & AuthActions;

export const useAuthStore = create<AuthStore>()(
  persist(
    (set, get) => ({
      // State
      user: null,
      tokens: null,
      isAuthenticated: false,
      isLoading: true,
      
      // Actions
      login: async (email, password) => {
        set({ isLoading: true });
        try {
          const result = await authApi.login(email, password);
          
          if (result.error) {
            set({ isLoading: false });
            return { success: false, error: result.error.message };
          }
          
          if (result.data) {
            // Fetch full user info including avatar
            try {
              const fullUserResult = await authApi.getUser(result.data.user.id);
              const fullUser = fullUserResult.data || result.data.user;
              
              set({
                user: fullUser,
                tokens: result.data.tokens,
                isAuthenticated: true,
                isLoading: false,
              });
            } catch {
              // Fallback to basic user info if getUser fails
              set({
                user: result.data.user,
                tokens: result.data.tokens,
                isAuthenticated: true,
                isLoading: false,
              });
            }
            return { success: true };
          }
          
          set({ isLoading: false });
          return { success: false, error: 'Unknown error' };
        } catch (error) {
          set({ isLoading: false });
          return { success: false, error: (error as Error).message };
        }
      },
      
      register: async (email, password, fullName) => {
        set({ isLoading: true });
        try {
          const result = await authApi.register({ email, password, fullName });
          
          set({ isLoading: false });
          
          if (result.error) {
            return { success: false, error: result.error.message };
          }
          
          return { success: true };
        } catch (error) {
          set({ isLoading: false });
          return { success: false, error: (error as Error).message };
        }
      },
      
      logout: async () => {
        try {
          await authApi.logout();
        } finally {
          tokenStorage.clearTokens();
          set({
            user: null,
            tokens: null,
            isAuthenticated: false,
          });
        }
      },
      
      updateUser: async (data) => {
        const { user } = get();
        if (!user) return { success: false, error: 'Not authenticated' };
        
        try {
          const result = await authApi.updateUser({
            id: user.id,
            email: user.email,
            fullName: data.fullName || user.fullName,
            phoneNumber: data.phoneNumber,
            avatar: data.avatar,
            address: data.address,
          });
          
          if (result.error) {
            // 401 = force logout
            if (result.error.code === 'UNAUTHENTICATED') {
              await get().logout();
            }
            return { success: false, error: result.error.message };
          }
          
          // Update local state
          set({ user: { ...user, ...data } });
          return { success: true };
        } catch (error) {
          return { success: false, error: (error as Error).message };
        }
      },
      
      refreshUser: async () => {
        const { user, tokens } = get();
        if (!user || !tokens) return;
        
        try {
          const result = await authApi.getUser(user.id);
          if (result.data) {
            set({ user: result.data });
          }
        } catch {
          // Ignore refresh errors
        }
      },
      
      setUser: (user) => set({ user, isAuthenticated: !!user }),
      setLoading: (isLoading) => set({ isLoading }),
      
      initialize: async () => {
        const accessToken = tokenStorage.getAccessToken();
        
        if (!accessToken) {
          set({ isLoading: false, isAuthenticated: false });
          return;
        }
        
        // Check if token is expired
        if (tokenStorage.isTokenExpired(accessToken)) {
          const refreshToken = tokenStorage.getRefreshToken();
          if (refreshToken) {
            try {
              const result = await authApi.refreshToken(refreshToken);
              if (!result.data?.tokens) {
                tokenStorage.clearTokens();
                set({ isLoading: false, isAuthenticated: false });
                return;
              }
            } catch {
              tokenStorage.clearTokens();
              set({ isLoading: false, isAuthenticated: false });
              return;
            }
          } else {
            tokenStorage.clearTokens();
            set({ isLoading: false, isAuthenticated: false });
            return;
          }
        }
        
        // Get user from token
        const userFromToken = tokenStorage.getUserFromToken(accessToken);
        if (userFromToken?.id) {
          try {
            const result = await authApi.getUser(userFromToken.id);
            if (result.data) {
              const tokens = {
                accessToken,
                refreshToken: tokenStorage.getRefreshToken() || '',
              };
              set({
                user: result.data,
                tokens,
                isAuthenticated: true,
                isLoading: false,
              });
              return;
            }
          } catch {
            // Token invalid
          }
        }
        
        tokenStorage.clearTokens();
        set({ isLoading: false, isAuthenticated: false });
      },
    }),
    {
      name: 'guru-auth',
      storage: createJSONStorage(() => localStorage),
      partialize: (state) => ({
        user: state.user,
      }),
    }
  )
);
