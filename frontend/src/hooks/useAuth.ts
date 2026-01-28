'use client';

import { useAuthStore } from '@/lib/auth/store';
import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { ROUTES } from '@/lib/auth/constants';

export function useAuth() {
  const router = useRouter();
  const {
    user,
    isAuthenticated,
    isLoading,
    login: storeLogin,
    register: storeRegister,
    logout: storeLogout,
    updateUser,
    refreshUser,
  } = useAuthStore();
  
  const login = useCallback(async (email: string, password: string) => {
    const result = await storeLogin(email, password);
    if (result.success) {
      router.push(ROUTES.HOME);
    }
    return result;
  }, [storeLogin, router]);
  
  const register = useCallback(async (email: string, password: string, fullName: string) => {
    const result = await storeRegister(email, password, fullName);
    if (result.success) {
      router.push(ROUTES.LOGIN);
    }
    return result;
  }, [storeRegister, router]);
  
  const logout = useCallback(async () => {
    await storeLogout();
    router.push(ROUTES.LOGIN);
  }, [storeLogout, router]);
  
  return {
    user,
    isAuthenticated,
    isLoading,
    login,
    register,
    logout,
    updateUser,
    refreshUser,
  };
}
