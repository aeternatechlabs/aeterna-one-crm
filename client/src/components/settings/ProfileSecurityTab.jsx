import React, { useState, useEffect } from 'react';
import { Camera, Trash2, Save, Lock, LogOut, User, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import { authService } from '../../services/auth.service';
import { ROLE_LABELS } from '../../config/roles';
import { BRANCH_LABELS } from '../../config/constants';
import { getUserAvatarUrl } from '../../utils/avatarUrl';

const convertImageFileToWebp = (file, maxDim = 512, quality = 0.82) =>
  new Promise((resolve) => {
    if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') {
      return resolve(file);
    }
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolve(file);
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (!blob) return resolve(file);
          const baseName = (file.name || 'avatar').replace(/\.[^.]+$/, '');
          resolve(new File([blob], `${baseName}.webp`, { type: 'image/webp' }));
        },
        'image/webp',
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });

export const ProfileSecurityTab = ({ user, onUserUpdated, onLogout }) => {
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [avatarError, setAvatarError] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);

  const [loggingOutAll, setLoggingOutAll] = useState(false);

  const avatarUrl = getUserAvatarUrl(user?._id, user?.avatarUpdatedAt);
  const userInitial = user?.name ? user.name.charAt(0).toUpperCase() : 'U';

  useEffect(() => {
    setName(user?.name || '');
    setPhone(user?.phone || '');
  }, [user?.name, user?.phone]);

  useEffect(() => {
    setAvatarError(false);
  }, [avatarUrl]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!name.trim() || name.trim().length < 2) {
      toast.error('Name must be at least 2 characters');
      return;
    }
    setSavingProfile(true);
    try {
      const res = await authService.updateMyProfile({ name: name.trim(), phone: phone.trim() });
      const updatedUser = res?.user || res?.data?.user;
      if (updatedUser) onUserUpdated?.(updatedUser);
      toast.success(res?.message || 'Profile updated successfully');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAvatarChange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast.error('Only JPEG, PNG, or WEBP images are allowed');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image must be 5 MB or smaller');
      return;
    }

    setUploadingAvatar(true);
    try {
      const webpFile = await convertImageFileToWebp(file);
      const res = await authService.uploadMyAvatar(webpFile);
      const updatedUser = res?.user || res?.data?.user;
      if (updatedUser) onUserUpdated?.(updatedUser);
      toast.success('Profile photo converted to WebP and saved');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to upload profile photo');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setRemovingAvatar(true);
    try {
      const res = await authService.deleteMyAvatar();
      const updatedUser = res?.user || res?.data?.user;
      if (updatedUser) onUserUpdated?.(updatedUser);
      toast.success('Profile photo removed');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to remove profile photo');
    } finally {
      setRemovingAvatar(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!currentPassword || !newPassword || !confirmPassword) {
      toast.error('All password fields are required');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New password and confirmation do not match');
      return;
    }
    setChangingPassword(true);
    try {
      const res = await authService.changePassword({
        currentPassword,
        newPassword,
        confirmPassword,
      });
      if (res?.token) {
        localStorage.setItem('aeterna_token', res.token);
      }
      if (res?.refreshToken) {
        localStorage.setItem('aeterna_refresh_token', res.refreshToken);
      }
      if (res?.user) {
        onUserUpdated?.(res.user);
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success(res?.message || 'Password updated successfully');
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to change password');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleLogoutAll = async () => {
    if (!window.confirm('Sign out from all active devices and sessions? You will need to log in again.')) {
      return;
    }
    setLoggingOutAll(true);
    try {
      await authService.logoutAllDevices();
      toast.success('Signed out from all devices');
      onLogout?.();
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to sign out from all devices');
    } finally {
      setLoggingOutAll(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Profile Photo & Identity */}
      <div className="access-inspector-card">
        <div className="inspector-section-header">
          <h3>My Profile & Photo</h3>
          <p>
            Uploaded photos are automatically converted to optimized WebP format and stored securely in the database.
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '24px', alignItems: 'center', marginBottom: '20px' }}>
          <div
            style={{
              width: '84px',
              height: '84px',
              borderRadius: '9999px',
              background: '#5a0c1e',
              color: '#f7e6c4',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '28px',
              fontWeight: 800,
              overflow: 'hidden',
              border: '3px solid #ebd9c8',
              flexShrink: 0,
            }}
          >
            {avatarUrl && !avatarError ? (
              <img
                src={avatarUrl}
                alt={user?.name || 'Profile'}
                onError={() => setAvatarError(true)}
                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              userInitial
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
              <label
                className="action-pill-btn"
                style={{
                  background: '#5a0c1e',
                  color: '#ffffff',
                  cursor: uploadingAvatar ? 'wait' : 'pointer',
                  padding: '8px 14px',
                }}
              >
                <Camera size={14} />
                <span>{uploadingAvatar ? 'Converting to WebP...' : 'Upload Photo'}</span>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarChange}
                  disabled={uploadingAvatar}
                  style={{ display: 'none' }}
                />
              </label>

              {avatarUrl && !avatarError && (
                <button
                  type="button"
                  onClick={handleRemoveAvatar}
                  disabled={removingAvatar}
                  className="action-pill-btn"
                  style={{
                    background: '#fef2f2',
                    color: '#b91c1c',
                    border: '1px solid #fecaca',
                    padding: '8px 14px',
                  }}
                >
                  <Trash2 size={14} />
                  <span>{removingAvatar ? 'Removing...' : 'Remove'}</span>
                </button>
              )}
            </div>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              JPG, PNG, or WEBP up to 5 MB. Automatically resized (max 512×512) &amp; converted to WebP.
            </span>
          </div>
        </div>

        <form onSubmit={handleSaveProfile} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Full Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              maxLength={60}
              style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Phone Number</label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              maxLength={25}
              placeholder="+91 98xxx xxxxx"
              style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Email (Read-Only)</label>
            <input
              type="text"
              value={user?.email || ''}
              disabled
              style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #e5e7eb', background: '#f9fafb', color: '#6b7280', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Role &amp; Branch (Read-Only)</label>
            <div style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #e5e7eb', background: '#f9fafb', color: '#374151', fontSize: '13px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <User size={14} color="#5a0c1e" />
              <span>{ROLE_LABELS[user?.role] || user?.role} &bull; {BRANCH_LABELS[user?.branch] || user?.branch}</span>
            </div>
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
            <button
              type="submit"
              disabled={savingProfile}
              className="action-pill-btn"
              style={{ background: '#5a0c1e', color: '#ffffff', padding: '9px 18px' }}
            >
              <Save size={14} />
              <span>{savingProfile ? 'Saving...' : 'Save Profile'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Password & Session Security */}
      <div className="access-inspector-card">
        <div className="inspector-section-header">
          <h3>Password &amp; Session Security</h3>
          <p>Update your password or invalidate active sessions across all browsers and devices.</p>
        </div>

        <form onSubmit={handleChangePassword} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Current Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              required
              style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '12px', fontWeight: 600, color: '#374151' }}>Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              style={{ padding: '9px 12px', borderRadius: '8px', border: '1px solid #d1d5db', fontSize: '13px' }}
            />
          </div>

          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginTop: '6px' }}>
            <button
              type="button"
              onClick={handleLogoutAll}
              disabled={loggingOutAll}
              className="action-pill-btn"
              style={{ background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', padding: '9px 16px' }}
            >
              <LogOut size={14} />
              <span>{loggingOutAll ? 'Signing out...' : 'Sign Out All Devices'}</span>
            </button>

            <button
              type="submit"
              disabled={changingPassword}
              className="action-pill-btn"
              style={{ background: '#5a0c1e', color: '#ffffff', padding: '9px 18px' }}
            >
              <Lock size={14} />
              <span>{changingPassword ? 'Updating...' : 'Update Password'}</span>
            </button>
          </div>
        </form>

        {user?.lastLogin && (
          <div style={{ marginTop: '14px', fontSize: '12px', color: '#6b7280', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <ShieldCheck size={14} color="#059669" />
            <span>Last login: {new Date(user.lastLogin).toLocaleString('en-IN')}</span>
          </div>
        )}
      </div>
    </div>
  );
};
