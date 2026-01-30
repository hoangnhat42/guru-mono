'use client';

import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { FiMail, FiLock, FiUser, FiEye, FiEyeOff, FiUserPlus } from 'react-icons/fi';

export function RegisterForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { register } = useAuth();
  
  const validatePassword = (pwd: string) => {
    // At least 8 characters, 1 uppercase, 1 lowercase, 1 number, 1 special char
    const minLength = pwd.length >= 8;
    const hasUpper = /[A-Z]/.test(pwd);
    const hasLower = /[a-z]/.test(pwd);
    const hasNumber = /\d/.test(pwd);
    const hasSpecial = /[@$!%*?&]/.test(pwd);
    
    return minLength && hasUpper && hasLower && hasNumber && hasSpecial;
  };
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!email || !password || !fullName) {
      toast.error('Please fill in all fields');
      return;
    }
    
    if (!validatePassword(password)) {
      toast.error('Password must be at least 8 characters with uppercase, lowercase, number and special character');
      return;
    }
    
    setIsSubmitting(true);
    
    try {
      const result = await register(email, password, fullName);
      if (!result.success) {
        if (result.error?.includes('already exists')) {
          toast.error('Email already registered. Please login instead.');
        } else {
          toast.error(result.error || 'Registration failed');
        }
      } else {
        toast.success('Account created! Please login.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };
  
  return (
    <div className="w-full max-w-md">
      <div className="glass-strong rounded-2xl p-8 border border-[var(--glass-border)] noise-overlay">
        <div className="text-center mb-8 relative z-10">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] rounded-full mb-4 glow">
            <FiUserPlus className="w-8 h-8 text-white" />
          </div>
          <h2 className="text-3xl font-bold text-[var(--foreground)] mb-2">Create Account</h2>
          <p className="text-[var(--muted-foreground)]">Join GURU and start building</p>
        </div>
        
        <form onSubmit={handleSubmit} className="space-y-6 relative z-10">
          <div>
            <label htmlFor="fullName" className="block text-sm font-medium text-[var(--foreground)] mb-2">
              Full Name
            </label>
            <div className="relative input-glow-line rounded-xl">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none z-10">
                <FiUser className="h-5 w-5 text-[var(--muted-foreground)]" />
              </div>
              <input
                id="fullName"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
                className="block w-full pl-10 pr-3 py-3 input-glass rounded-xl text-[var(--foreground)] placeholder-[var(--muted-foreground)]"
                placeholder="John Doe"
              />
            </div>
          </div>
          
          <div>
            <label htmlFor="email" className="block text-sm font-medium text-[var(--foreground)] mb-2">
              Email Address
            </label>
            <div className="relative input-glow-line rounded-xl">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none z-10">
                <FiMail className="h-5 w-5 text-[var(--muted-foreground)]" />
              </div>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="block w-full pl-10 pr-3 py-3 input-glass rounded-xl text-[var(--foreground)] placeholder-[var(--muted-foreground)]"
                placeholder="you@example.com"
              />
            </div>
          </div>
          
          <div>
            <label htmlFor="password" className="block text-sm font-medium text-[var(--foreground)] mb-2">
              Password
            </label>
            <div className="relative input-glow-line rounded-xl">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none z-10">
                <FiLock className="h-5 w-5 text-[var(--muted-foreground)]" />
              </div>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="block w-full pl-10 pr-12 py-3 input-glass rounded-xl text-[var(--foreground)] placeholder-[var(--muted-foreground)]"
                placeholder="••••••••"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-3 flex items-center z-10 cursor-pointer"
              >
                {showPassword ? (
                  <FiEyeOff className="h-5 w-5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors" />
                ) : (
                  <FiEye className="h-5 w-5 text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors" />
                )}
              </button>
            </div>
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              Must contain 8+ chars, uppercase, lowercase, number & special character
            </p>
          </div>
          
          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full btn-gradient text-white py-3 px-4 rounded-xl font-medium disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition duration-200"
          >
            {isSubmitting ? (
              <span className="flex items-center justify-center">
                <svg className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Creating account...
              </span>
            ) : (
              'Create Account'
            )}
          </button>
        </form>
        
        <div className="mt-6 text-center relative z-10">
          <p className="text-sm text-[var(--muted-foreground)]">
            Already have an account?{' '}
            <Link href="/login" className="font-medium text-[var(--guru-glow)] hover:text-[var(--guru-light)] transition duration-200">
              Sign in instead
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
