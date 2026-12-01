import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { taskService } from '../services/task.service';
import toast from 'react-hot-toast';

export const TASK_KEYS = {
  all: ['tasks'],
  lists: () => [...TASK_KEYS.all, 'list'],
  list: (filters = {}) => [...TASK_KEYS.lists(), filters],
  queues: () => [...TASK_KEYS.all, 'queue'],
  queue: (filters = {}) => [...TASK_KEYS.queues(), filters],
  details: () => [...TASK_KEYS.all, 'detail'],
  detail: (id) => [...TASK_KEYS.details(), id],
};

export const useTasks = (filters = {}, queryOptions = {}) => {
  const query = useQuery({
    queryKey: TASK_KEYS.list(filters),
    queryFn: () => taskService.getTasks(filters),
    placeholderData: (previousData) => previousData,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    ...queryOptions,
  });

  const rawData = query.data;
  const tasks = useMemo(() => {
    if (!rawData) return [];
    return rawData?.data?.tasks || rawData?.tasks || rawData?.data || [];
  }, [rawData]);

  const pagination = useMemo(() => {
    return (
      rawData?.data?.pagination ||
      rawData?.pagination || {
        total: tasks.length,
        page: 1,
        limit: 20,
        totalPages: 1,
      }
    );
  }, [rawData, tasks.length]);

  return {
    ...query,
    tasks,
    pagination,
  };
};

export const useDailyQueue = (filters = {}, queryOptions = {}) => {
  const query = useQuery({
    queryKey: TASK_KEYS.queue(filters),
    queryFn: () => taskService.getDailyQueue(filters),
    placeholderData: (previousData) => previousData,
    staleTime: 1 * 60 * 1000,
    gcTime: 5 * 60 * 1000,
    ...queryOptions,
  });

  const rawData = query.data;
  const queue = useMemo(() => {
    return (
      rawData?.data?.queue ||
      rawData?.queue || {
        overdue: [],
        dueToday: [],
        upcoming: [],
      }
    );
  }, [rawData]);

  const stats = useMemo(() => {
    return (
      rawData?.data?.stats ||
      rawData?.stats || {
        totalActive: 0,
        overdueCount: 0,
        dueTodayCount: 0,
        upcomingCount: 0,
        completedTodayCount: 0,
        dailyTarget: 25,
      }
    );
  }, [rawData]);

  return {
    ...query,
    queue,
    stats,
  };
};

export const useTaskMutations = () => {
  const queryClient = useQueryClient();

  const extractTask = (res) => {
    if (!res) return null;
    if (res.data?._id) return res.data;
    if (res.data?.task?._id) return res.data.task;
    if (res.task?._id) return res.task;
    if (res._id) return res;
    return null;
  };

  const getQueueBucket = (dueDate) => {
    const due = new Date(dueDate);
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const endOfToday = new Date();
    endOfToday.setHours(23, 59, 59, 999);
    if (due < startOfToday) return 'overdue';
    if (due <= endOfToday) return 'dueToday';
    return 'upcoming';
  };

  const patchTaskLists = (updater) => {
    queryClient.setQueriesData({ queryKey: TASK_KEYS.lists() }, (old) => {
      if (!old) return old;
      if (Array.isArray(old.tasks)) {
        return { ...old, tasks: updater(old.tasks) };
      }
      if (old.data && Array.isArray(old.data.tasks)) {
        return { ...old, data: { ...old.data, tasks: updater(old.data.tasks) } };
      }
      return old;
    });
  };

  const patchTaskQueues = (updater) => {
    queryClient.setQueriesData({ queryKey: TASK_KEYS.queues() }, (old) => {
      if (!old) return old;
      if (old.queue && old.stats) {
        return updater(old);
      }
      if (old.data?.queue && old.data?.stats) {
        return { ...old, data: updater(old.data) };
      }
      return old;
    });
  };

  const createTaskMutation = useMutation({
    mutationFn: (taskData) => taskService.createTask(taskData),
    onSuccess: (res) => {
      const created = extractTask(res);
      if (created) {
        patchTaskLists((tasks) => [created, ...tasks]);
        const bucket = getQueueBucket(created.dueDate);
        patchTaskQueues((container) => ({
          ...container,
          queue: {
            ...container.queue,
            [bucket]: [created, ...(container.queue[bucket] || [])],
          },
          stats: {
            ...container.stats,
            totalActive: (container.stats.totalActive ?? 0) + 1,
            [`${bucket}Count`]: (container.stats[`${bucket}Count`] ?? 0) + 1,
          },
        }));
      }
      toast.success(res?.data?.message || res?.message || 'Task scheduled successfully!');
    },
    onError: (err) => {
      toast.error(err?.friendlyMessage || err?.response?.data?.message || err.message || 'Failed to create task.');
    },
  });

  const logReachoutMutation = useMutation({
    mutationFn: ({ id, reachoutData }) => taskService.logReachout(id, reachoutData),
    onSuccess: (res, { id }) => {
      const updated = extractTask(res);
      const isCompleted = updated?.status === 'completed';
      if (updated) {
        patchTaskLists((tasks) =>
          isCompleted
            ? tasks.filter((t) => t._id !== id)
            : tasks.map((t) => (t._id === id ? updated : t))
        );
        patchTaskQueues((container) => {
          const removeFrom = (arr = []) => arr.filter((t) => t._id !== id);
          const replaceIn = (arr = []) => arr.map((t) => (t._id === id ? updated : t));
          if (isCompleted) {
            return {
              ...container,
              queue: {
                overdue: removeFrom(container.queue.overdue),
                dueToday: removeFrom(container.queue.dueToday),
                upcoming: removeFrom(container.queue.upcoming),
              },
              stats: {
                ...container.stats,
                totalActive: Math.max(0, (container.stats.totalActive ?? 0) - 1),
                completedTodayCount: (container.stats.completedTodayCount ?? 0) + 1,
              },
            };
          }
          return {
            ...container,
            queue: {
              overdue: replaceIn(container.queue.overdue),
              dueToday: replaceIn(container.queue.dueToday),
              upcoming: replaceIn(container.queue.upcoming),
            },
          };
        });
      }
      toast.success(res?.data?.message || res?.message || 'Reach-out logged and disposition recorded!');
    },
    onError: (err) => {
      toast.error(err?.friendlyMessage || err?.response?.data?.message || err.message || 'Failed to log reach-out.');
    },
  });

  const completeTaskMutation = useMutation({
    mutationFn: ({ id, completionData }) => taskService.completeTask(id, completionData),
    onSuccess: (res, { id }) => {
      patchTaskLists((tasks) => tasks.filter((t) => t._id !== id));
      patchTaskQueues((container) => ({
        ...container,
        queue: {
          overdue: (container.queue.overdue || []).filter((t) => t._id !== id),
          dueToday: (container.queue.dueToday || []).filter((t) => t._id !== id),
          upcoming: (container.queue.upcoming || []).filter((t) => t._id !== id),
        },
        stats: {
          ...container.stats,
          totalActive: Math.max(0, (container.stats.totalActive ?? 0) - 1),
          completedTodayCount: (container.stats.completedTodayCount ?? 0) + 1,
        },
      }));
      toast.success(res?.data?.message || res?.message || 'Task marked completed with operational verification!');
    },
    onError: (err) => {
      toast.error(err?.friendlyMessage || err?.response?.data?.message || err.message || 'Failed to complete task.');
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: ({ id, updateData }) => taskService.updateTask(id, updateData),
    onSuccess: (res, { id }) => {
      const updated = extractTask(res);
      if (updated) {
        patchTaskLists((tasks) => tasks.map((t) => (t._id === id ? updated : t)));
        patchTaskQueues((container) => ({
          ...container,
          queue: {
            overdue: (container.queue.overdue || []).map((t) => (t._id === id ? updated : t)),
            dueToday: (container.queue.dueToday || []).map((t) => (t._id === id ? updated : t)),
            upcoming: (container.queue.upcoming || []).map((t) => (t._id === id ? updated : t)),
          },
        }));
      }
      toast.success(res?.data?.message || res?.message || 'Task updated successfully.');
    },
    onError: (err) => {
      toast.error(err?.friendlyMessage || err?.response?.data?.message || err.message || 'Failed to update task.');
    },
  });

  const deleteTaskMutation = useMutation({
    mutationFn: (id) => taskService.deleteTask(id),
    onSuccess: (res, id) => {
      patchTaskLists((tasks) => tasks.filter((t) => t._id !== id));
      patchTaskQueues((container) => ({
        ...container,
        queue: {
          overdue: (container.queue.overdue || []).filter((t) => t._id !== id),
          dueToday: (container.queue.dueToday || []).filter((t) => t._id !== id),
          upcoming: (container.queue.upcoming || []).filter((t) => t._id !== id),
        },
        stats: {
          ...container.stats,
          totalActive: Math.max(0, (container.stats.totalActive ?? 0) - 1),
        },
      }));
      toast.success(res?.data?.message || res?.message || 'Task removed.');
    },
    onError: (err) => {
      toast.error(err?.friendlyMessage || err?.response?.data?.message || err.message || 'Failed to delete task.');
    },
  });

  return {
    createTaskMutation,
    logReachoutMutation,
    completeTaskMutation,
    updateTaskMutation,
    deleteTaskMutation,
  };
};
