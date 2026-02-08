'use client';

import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { AuthGuard } from '@/components/auth/AuthGuard';
import toast from 'react-hot-toast';
import { FiUser, FiMail, FiPhone, FiMapPin, FiSave, FiLogOut, FiImage } from 'react-icons/fi';
import Link from 'next/link';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';

function ProfileContent() {
  const { user, updateUser, logout } = useAuth();
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [avatarError, setAvatarError] = useState(false);
  const [showLogoutDialog, setShowLogoutDialog] = useState(false);
  
  const [formData, setFormData] = useState({
    fullName: user?.fullName || '',
    email: user?.email || '',
    phoneNumber: user?.phoneNumber || '',
    address: user?.address || '',
    avatar: user?.avatar || '',
  });
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    
    try {
      const result = await updateUser(formData);
      if (result.success) {
        toast.success('Profile updated successfully! 🎉');
        setIsEditing(false);
      } else {
        toast.error(result.error || 'Failed to update profile');
      }
    } finally {
      setIsSaving(false);
    }
  };
  
  const handleLogout = async () => {
    await logout();
    toast.success('Logged out successfully');
  };
  
  return (
    <div className="min-h-screen bg-background py-12 px-4 sm:px-6 lg:px-8 relative">
      {/* Ambient gradient background */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-1/2 -left-1/4 w-[800px] h-[800px] rounded-full bg-[var(--guru-accent)]/5 blur-[120px] animate-gradient" />
        <div className="absolute -bottom-1/4 -right-1/4 w-[600px] h-[600px] rounded-full bg-[var(--guru-mid)]/10 blur-[100px] animate-gradient animation-delay-2000" />
      </div>

      <div className="max-w-4xl mx-auto relative z-10">
        {/* Header */}
        <div className="glass-strong rounded-2xl overflow-hidden mb-6 border border-[var(--glass-border)]">
          <div className="h-32 bg-gradient-to-r from-[var(--guru-navy)] via-[var(--guru-mid)] to-[var(--guru-accent)] relative">
            <div className="absolute inset-0 bg-gradient-to-t from-black/20 to-transparent" />
          </div>
          <div className="px-8 pb-8">
            <div className="relative -mt-16 mb-4">
              <div className="inline-block">
                <div className="w-32 h-32 rounded-full border-4 border-[var(--background)] shadow-xl overflow-hidden glow">
                  {user?.avatar && !avatarError ? (
                    <img
                      src={user.avatar}
                      alt={user.fullName}
                      className="w-full h-full object-cover"
                      onError={() => setAvatarError(true)}
                    />
                  ) : (
                    <div className="w-full h-full bg-gradient-to-br from-[var(--guru-accent)] to-[var(--guru-glow)] flex items-center justify-center text-white text-4xl font-bold">
                      {user?.fullName?.charAt(0).toUpperCase() || 'U'}
                    </div>
                  )}
                </div>
              </div>
            </div>
            
            <div className="flex items-start justify-between">
              <div>
                <h1 className="text-3xl font-bold text-[var(--foreground)]">{user?.fullName}</h1>
                <p className="text-[var(--muted-foreground)] mt-1">{user?.email}</p>
              </div>
              
              <div className="flex gap-2">
                <Link
                  href="/"
                  className="px-4 py-2 btn-glass rounded-lg transition duration-200"
                >
                  Home
                </Link>
                <button
                  onClick={() => setShowLogoutDialog(true)}
                  className="px-4 py-2 bg-red-500/10 text-red-500 rounded-lg hover:bg-red-500/20 transition duration-200 flex items-center gap-2 border border-red-500/20 cursor-pointer"
                >
                  <FiLogOut className="w-4 h-4" />
                  Logout
                </button>
              </div>
            </div>
          </div>
        </div>
        
        {/* Profile Form */}
        <div className="glass-strong rounded-2xl p-8 border border-[var(--glass-border)] noise-overlay">
          <div className="flex items-center justify-between mb-6 relative z-10">
            <h2 className="text-2xl font-bold text-[var(--foreground)]">Profile Information</h2>
            {!isEditing && (
              <button
                onClick={() => setIsEditing(true)}
                className="px-4 py-2 btn-gradient text-white rounded-lg transition duration-200 cursor-pointer"
              >
                Edit Profile
              </button>
            )}
          </div>
          
          <form onSubmit={handleSubmit} className="space-y-6 relative z-10">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                  <FiUser className="inline w-4 h-4 mr-2" />
                  Full Name
                </label>
                <input
                  type="text"
                  value={formData.fullName}
                  onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                  disabled={!isEditing}
                  className="w-full px-4 py-3 input-glass rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition duration-200"
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                  <FiMail className="inline w-4 h-4 mr-2" />
                  Email Address
                </label>
                <input
                  type="email"
                  value={formData.email}
                  disabled
                  className="w-full px-4 py-3 input-glass rounded-xl opacity-50 cursor-not-allowed"
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                  <FiPhone className="inline w-4 h-4 mr-2" />
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={formData.phoneNumber}
                  onChange={(e) => setFormData({ ...formData, phoneNumber: e.target.value })}
                  disabled={!isEditing}
                  placeholder="+1 (555) 000-0000"
                  className="w-full px-4 py-3 input-glass rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition duration-200"
                />
              </div>
              
              <div>
                <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                  <FiMapPin className="inline w-4 h-4 mr-2" />
                  Address
                </label>
                <input
                  type="text"
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                  disabled={!isEditing}
                  placeholder="City, Country"
                  className="w-full px-4 py-3 input-glass rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition duration-200"
                />
              </div>
            </div>
            
            <div>
              <label className="block text-sm font-medium text-[var(--foreground)] mb-2">
                <FiImage className="inline w-4 h-4 mr-2" />
                Avatar URL
              </label>
              <input
                type="url"
                value={formData.avatar}
                onChange={(e) => setFormData({ ...formData, avatar: e.target.value })}
                disabled={!isEditing}
                placeholder="https://example.com/avatar.jpg"
                className="w-full px-4 py-3 input-glass rounded-xl disabled:opacity-50 disabled:cursor-not-allowed transition duration-200"
              />
            </div>
            
            {isEditing && (
              <div className="flex gap-4 pt-4">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 btn-gradient text-white py-3 px-6 rounded-xl font-medium disabled:opacity-50 disabled:cursor-not-allowed transition duration-200 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FiSave className="w-5 h-5" />
                  {isSaving ? 'Saving...' : 'Save Changes'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(false);
                    setFormData({
                      fullName: user?.fullName || '',
                      email: user?.email || '',
                      phoneNumber: user?.phoneNumber || '',
                      address: user?.address || '',
                      avatar: user?.avatar || '',
                    });
                  }}
                  className="px-6 py-3 btn-glass rounded-xl transition duration-200 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </form>
          
          {/* Account Info */}
          <div className="mt-8 pt-8 border-t border-[var(--glass-border)]">
            <h3 className="text-lg font-semibold text-[var(--foreground)] mb-4">Account Information</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
              <div>
                <span className="text-[var(--muted-foreground)]">User ID:</span>
                <p className="font-mono text-[var(--foreground)] mt-1">{user?.id}</p>
              </div>
              <div>
                <span className="text-[var(--muted-foreground)]">Status:</span>
                <p className="mt-1">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-emerald-500/20 text-emerald-500 border border-emerald-500/30">
                    Active
                  </span>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={showLogoutDialog}
        onClose={() => setShowLogoutDialog(false)}
        onConfirm={handleLogout}
        title="Logout"
        message="Are you sure you want to logout?"
        confirmText="Logout"
        cancelText="Cancel"
        variant="warning"
      />
    </div>
  );
}

export default function ProfilePage() {
  return (
    <AuthGuard>
      <ProfileContent />
    </AuthGuard>
  );
}
