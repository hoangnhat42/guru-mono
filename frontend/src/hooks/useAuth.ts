import { useAuthStore } from '@/lib/auth/store';
import { useNavigate } from 'react-router-dom';
import { useCallback } from 'react';
import { ROUTES } from '@/lib/auth/constants';

export function useAuth() {
  const navigate = useNavigate();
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
      navigate(ROUTES.HOME);
    }
    return result;
  }, [storeLogin, navigate]);

  const register = useCallback(async (email: string, password: string, fullName: string) => {
    const result = await storeRegister(email, password, fullName);
    if (result.success) {
      navigate(ROUTES.LOGIN);
    }
    return result;
  }, [storeRegister, navigate]);

  const logout = useCallback(async () => {
    await storeLogout();
    navigate(ROUTES.LOGIN);
  }, [storeLogout, navigate]);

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
