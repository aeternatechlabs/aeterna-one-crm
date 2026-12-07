const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '');

export const getUserAvatarUrl = (userId, avatarUpdatedAt) => {
  if (!userId || !avatarUpdatedAt) return null;
  const version = new Date(avatarUpdatedAt).getTime();
  if (!Number.isFinite(version) || version <= 0) return null;
  return `${API_BASE}/users/${userId}/avatar?v=${version}`;
};
