'use client';

import { useState, useRef, useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import Link from 'next/link';
import { FiUser, FiSettings, FiLogOut, FiChevronDown } from 'react-icons/fi';

export function UserMenu() {
  const { user, logout } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  if (!user) return null;

  const handleLogout = async () => {
    setIsOpen(false);
    await logout();
  };

  return (
    <div className="relative" ref={menuRef}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-3 py-1.5 btn-glass rounded-lg transition-all duration-200 cursor-pointer hover:scale-105"
      >
        <div className="w-7 h-7 rounded-full overflow-hidden ring-2 ring-[var(--background)] flex-shrink-0">
          {user.avatar && !avatarError ? (
            <img
              src={user.avatar}
              alt={user.fullName}
              className="w-full h-full object-cover"
              onError={() => setAvatarError(true)}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] flex items-center justify-center text-white text-xs font-bold">
              {user.fullName?.charAt(0).toUpperCase() || 'U'}
            </div>
          )}
        </div>
        <span className="hidden lg:block text-sm font-medium text-[var(--foreground)]">
          {user.fullName}
        </span>
        <FiChevronDown className={`w-4 h-4 text-[var(--muted-foreground)] transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-64 glass-strong rounded-xl shadow-2xl border border-[var(--glass-border)] overflow-hidden z-50 animate-slideIn">
          {/* User Info */}
          <div className="p-4 bg-gradient-to-br from-[var(--guru-accent)]/10 to-[var(--guru-glow)]/10 border-b border-[var(--glass-border)]">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-full overflow-hidden ring-2 ring-[var(--background)] flex-shrink-0">
                {user.avatar && !avatarError ? (
                  <img
                    src={user.avatar}
                    alt={user.fullName}
                    className="w-full h-full object-cover"
                    onError={() => setAvatarError(true)}
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] flex items-center justify-center text-white text-lg font-bold">
                    {user.fullName?.charAt(0).toUpperCase() || 'U'}
                  </div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-[var(--foreground)] truncate">
                  {user.fullName}
                </p>
                <p className="text-xs text-[var(--muted-foreground)] truncate">
                  {user.email}
                </p>
              </div>
            </div>
          </div>

          {/* Menu Items */}
          <div className="py-2">
            <Link
              href="/profile"
              onClick={() => setIsOpen(false)}
              className="flex items-center gap-3 px-4 py-2.5 text-sm text-[var(--foreground)] hover:bg-[var(--glass-bg)] transition-colors cursor-pointer"
            >
              <FiUser className="w-4 h-4" />
              <span>My Profile</span>
            </Link>
            
          </div>

          {/* Logout */}
          <div className="border-t border-[var(--glass-border)] py-2">
            <button
              onClick={handleLogout}
              className="flex items-center gap-3 px-4 py-2.5 text-sm text-red-500 hover:bg-red-500/10 transition-colors cursor-pointer w-full"
            >
              <FiLogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
