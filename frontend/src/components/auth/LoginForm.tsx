'use client';

import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import Link from 'next/link';
import toast from 'react-hot-toast';
import { FiMail, FiLock, FiEye, FiEyeOff, FiCopy } from 'react-icons/fi';
import { motion } from 'framer-motion';

export function LoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [focusedField, setFocusedField] = useState<string | null>(null);
  const { login } = useAuth();

  const TRIAL_EMAIL = 'anthony@beguru.ai';

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(TRIAL_EMAIL);
      toast.success('Email copied to clipboard');
    } catch {
      toast.error('Failed to copy');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!email || !password) {
      toast.error('Please fill in all fields');
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await login(email, password);
      if (!result.success) {
        toast.error(result.error || 'Login failed');
      } else {
        toast.success('Welcome back!');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full max-w-md mx-auto">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
      >
        <div className="text-center mb-10">
          <motion.div
            initial={{ scale: 0, rotate: -180 }}
            animate={{ scale: 1, rotate: 0 }}
            transition={{ duration: 0.8, ease: [0.34, 1.56, 0.64, 1], delay: 0.2 }}
            className="inline-flex items-center justify-center mb-6 relative"
          >
            <div className="absolute inset-0 scale-150 bg-[var(--guru-glow)]/[0.08] rounded-full blur-2xl" />
            <img
              src="/logo-no-text-light.png"
              alt="GURU"
              className="h-24 w-24 object-contain relative z-10 drop-shadow-lg"
            />
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.4, duration: 0.5 }}
            className="text-4xl font-bold bg-gradient-to-r from-slate-900 via-[var(--guru-accent)] to-[var(--guru-glow)] bg-clip-text text-transparent mb-3"
          >
            Welcome Back
          </motion.h1>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.5, duration: 0.5 }}
            className="text-slate-500 text-base"
          >
            Sign in to continue building with <span className="text-[var(--guru-glow)] font-semibold">GURU</span>
          </motion.p>
        </div>

        <motion.form
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.6, duration: 0.5 }}
          onSubmit={handleSubmit}
          className="space-y-5"
        >
          <div className="space-y-1.5">
            <label htmlFor="email" className="block text-sm font-medium text-slate-700 pl-1">
              Email
            </label>
            <div className={`relative group rounded-xl transition-all duration-300 ${focusedField === 'email' ? 'ring-2 ring-[var(--guru-glow)]/25 shadow-lg shadow-[var(--guru-glow)]/[0.08]' : ''}`}>
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none z-10">
                <FiMail className={`h-[18px] w-[18px] transition-colors duration-300 ${focusedField === 'email' ? 'text-[var(--guru-glow)]' : 'text-slate-400'}`} />
              </div>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onFocus={() => setFocusedField('email')}
                onBlur={() => setFocusedField(null)}
                required
                className="block w-full pl-12 pr-4 py-3.5 bg-slate-50/80 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[var(--guru-glow)]/40 focus:bg-white transition-all duration-300 text-[15px]"
                placeholder="you@example.com"
              />
              <div className={`absolute bottom-0 left-1/2 -translate-x-1/2 h-[2px] bg-gradient-to-r from-transparent via-[var(--guru-glow)] to-transparent transition-all duration-500 rounded-full ${focusedField === 'email' ? 'w-[90%] opacity-100' : 'w-0 opacity-0'}`} />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="block text-sm font-medium text-slate-700 pl-1">
              Password
            </label>
            <div className={`relative group rounded-xl transition-all duration-300 ${focusedField === 'password' ? 'ring-2 ring-[var(--guru-glow)]/25 shadow-lg shadow-[var(--guru-glow)]/[0.08]' : ''}`}>
              <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none z-10">
                <FiLock className={`h-[18px] w-[18px] transition-colors duration-300 ${focusedField === 'password' ? 'text-[var(--guru-glow)]' : 'text-slate-400'}`} />
              </div>
              <input
                id="password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onFocus={() => setFocusedField('password')}
                onBlur={() => setFocusedField(null)}
                required
                className="block w-full pl-12 pr-14 py-3.5 bg-slate-50/80 border border-slate-200 rounded-xl text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[var(--guru-glow)]/40 focus:bg-white transition-all duration-300 text-[15px]"
                placeholder="Enter your password"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute inset-y-0 right-0 pr-4 flex items-center z-10 cursor-pointer"
              >
                {showPassword ? (
                  <FiEyeOff className="h-[18px] w-[18px] text-slate-400 hover:text-slate-600 transition-colors duration-200" />
                ) : (
                  <FiEye className="h-[18px] w-[18px] text-slate-400 hover:text-slate-600 transition-colors duration-200" />
                )}
              </button>
              <div className={`absolute bottom-0 left-1/2 -translate-x-1/2 h-[2px] bg-gradient-to-r from-transparent via-[var(--guru-glow)] to-transparent transition-all duration-500 rounded-full ${focusedField === 'password' ? 'w-[90%] opacity-100' : 'w-0 opacity-0'}`} />
            </div>
          </div>

          <motion.button
            type="submit"
            disabled={isSubmitting}
            whileHover={{ scale: 1.01, y: -1 }}
            whileTap={{ scale: 0.99 }}
            className="relative w-full py-3.5 px-4 rounded-xl font-semibold text-[15px] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-all duration-300 overflow-hidden group mt-2 shadow-lg shadow-[var(--guru-glow)]/20 hover:shadow-xl hover:shadow-[var(--guru-glow)]/30"
          >
            <div className="absolute inset-0 bg-gradient-to-r from-[var(--guru-accent)] via-[var(--guru-glow)] to-[var(--guru-light)] transition-opacity duration-300" />
            <div className="absolute inset-0 bg-gradient-to-r from-[var(--guru-glow)] via-[var(--guru-light)] to-[var(--guru-accent)] opacity-0 group-hover:opacity-100 transition-opacity duration-500" />
            <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500">
              <div className="absolute inset-0 bg-gradient-to-r from-transparent via-white/15 to-transparent -translate-x-full group-hover:translate-x-full transition-transform duration-1000" />
            </div>
            <span className="relative z-10 text-white flex items-center justify-center gap-2">
              {isSubmitting ? (
                <>
                  <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Signing in...
                </>
              ) : (
                'Sign In'
              )}
            </span>
          </motion.button>
        </motion.form>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.8, duration: 0.5 }}
          className="mt-8 text-center"
        >
          {/* <p className="text-sm text-slate-600">
            Don&apos;t have an account?{' '}
            <Link
              href="/register"
              className="font-semibold text-[var(--guru-glow)] hover:text-[var(--guru-accent)] transition-colors duration-200 relative group"
            >
              Create one now
              <span className="absolute -bottom-0.5 left-0 w-0 h-[1px] bg-[var(--guru-glow)] group-hover:w-full transition-all duration-300" />
            </Link>
          </p> */}
          <p className="text-sm text-slate-600">
            Don&apos;t have an account? Email{' '}
            <a
              href={`mailto:${TRIAL_EMAIL}`}
              className="font-semibold text-[var(--guru-glow)] hover:text-[var(--guru-accent)] transition-colors duration-200"
            >
              anthony@beguru.ai
            </a>
            <button
              type="button"
              onClick={handleCopyEmail}
              className="inline-flex ml-1.5 align-middle p-0.5 rounded text-slate-400 hover:text-[var(--guru-glow)] hover:bg-slate-100 transition-colors duration-200"
              aria-label="Copy email"
            >
              <FiCopy className="h-3.5 w-3.5" />
            </button>
            {' '}to request a trial
          </p>
        </motion.div>
      </motion.div>
    </div>
  );
}
