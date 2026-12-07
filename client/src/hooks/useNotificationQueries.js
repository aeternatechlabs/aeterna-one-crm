import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { notificationService } from '../services/notification.service';

export const NOTIFICATION_KEYS = {
  all: ['notifications'],
  list: (params = {}) => [...NOTIFICATION_KEYS.all, 'list', params],
};

/**
 * Cached Query Hook for In-App Notifications
 */
export const useNotifications = (params = { limit: 10 }, queryOptions = {}) => {
  const query = useQuery({
    queryKey: NOTIFICATION_KEYS.list(params),
    queryFn: async () => {
      const res = await notificationService.getNotifications(params);
      return res?.data || res;
    },
    placeholderData: (previousData) => previousData,
    staleTime: 2 * 60 * 1000, // 2 minutes fresh cache
    gcTime: 10 * 60 * 1000,
    ...queryOptions,
  });

  const rawData = query.data;

  const notifications = useMemo(() => {
    return rawData?.notifications || [];
  }, [rawData]);

  const unreadCount = useMemo(() => {
    return rawData?.unreadCount ?? 0;
  }, [rawData]);

  const pagination = useMemo(() => {
    return rawData?.pagination || { page: 1, totalPages: 1, hasMore: false };
  }, [rawData]);

  return {
    ...query,
    notifications,
    unreadCount,
    pagination,
  };
};

/**
 * In-App Notification Mutations with Cache Invalidation
 */
export const useNotificationMutations = () => {
  const queryClient = useQueryClient();

  const markAsReadMutation = useMutation({
    mutationFn: (id) => notificationService.markAsRead(id),
    onSuccess: (res, id) => {
      const updated = res?.data || res;
      queryClient.setQueriesData({ queryKey: NOTIFICATION_KEYS.all }, (old) => {
        if (!old || !Array.isArray(old.notifications)) return old;
        let decremented = false;
        const notifications = old.notifications.map((n) => {
          if (n._id === id) {
            if (!n.isRead) decremented = true;
            return updated?._id ? { ...n, ...updated, isRead: true } : { ...n, isRead: true };
          }
          return n;
        });
        return {
          ...old,
          notifications,
          unreadCount: decremented
            ? Math.max(0, (old.unreadCount ?? 0) - 1)
            : old.unreadCount,
        };
      });
    },
  });

  const markAllAsReadMutation = useMutation({
    mutationFn: () => notificationService.markAllAsRead(),
    onSuccess: () => {
      queryClient.setQueriesData({ queryKey: NOTIFICATION_KEYS.all }, (old) => {
        if (!old || !Array.isArray(old.notifications)) return old;
        return {
          ...old,
          notifications: old.notifications.map((n) => ({ ...n, isRead: true })),
          unreadCount: 0,
        };
      });
    },
  });

  return {
    markAsRead: markAsReadMutation.mutateAsync,
    markAllAsRead: markAllAsReadMutation.mutateAsync,
    isMarkingRead: markAsReadMutation.isPending,
    isMarkingAllRead: markAllAsReadMutation.isPending,
  };
};
