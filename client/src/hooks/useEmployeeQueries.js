import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { employeeService } from '../services/employee.service';
import toast from 'react-hot-toast';

export const EMPLOYEE_KEYS = {
  all: ['employees'],
  lists: () => [...EMPLOYEE_KEYS.all, 'list'],
  list: (filters = {}) => [...EMPLOYEE_KEYS.lists(), filters],
  details: () => [...EMPLOYEE_KEYS.all, 'detail'],
  detail: (id) => [...EMPLOYEE_KEYS.details(), id],
};

export const useEmployees = (filters = {}, queryOptions = {}) => {
  const query = useQuery({
    queryKey: EMPLOYEE_KEYS.list(filters),
    queryFn: () => employeeService.getEmployees(filters),
    placeholderData: (previousData) => previousData,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    ...queryOptions,
  });

  const rawData = query.data;

  const employees = useMemo(() => {
    if (!rawData) return [];
    return (
      rawData?.data?.employees ||
      rawData?.employees ||
      rawData?.data ||
      []
    );
  }, [rawData]);

  const pagination = useMemo(() => {
    return (
      rawData?.data?.pagination ||
      rawData?.pagination || {
        total: employees.length,
        page: 1,
        limit: 10,
        totalPages: 1,
      }
    );
  }, [rawData, employees.length]);

  const stats = useMemo(() => {
    return (
      rawData?.data?.stats ||
      rawData?.stats || {
        totalActive: employees.filter((e) => e.deletionStage === 'ACTIVE').length,
        totalTrash: employees.filter((e) => e.deletionStage === 'TRASH').length,
        totalCount: employees.length,
      }
    );
  }, [rawData, employees]);

  return {
    ...query,
    employees,
    pagination,
    stats,
  };
};

export const useEmployeeMutations = () => {
  const queryClient = useQueryClient();

  const extractEmployee = (res) =>
    res?.data?.employee || res?.employee || (res?.data?._id ? res.data : null);

  const patchEmployeeLists = (updater) => {
    queryClient.setQueriesData({ queryKey: EMPLOYEE_KEYS.lists() }, (old) => {
      if (!old) return old;
      if (Array.isArray(old.employees)) {
        return updater(old);
      }
      if (old.data && Array.isArray(old.data.employees)) {
        return { ...old, data: updater(old.data) };
      }
      return old;
    });
  };

  const createMutation = useMutation({
    mutationFn: (data) => employeeService.createEmployee(data),
    onSuccess: (res) => {
      const created = extractEmployee(res);
      if (!created) return;
      patchEmployeeLists((container) => ({
        ...container,
        employees: [created, ...container.employees],
        stats: container.stats
          ? {
              ...container.stats,
              totalActive: (container.stats.totalActive ?? 0) + 1,
              totalCount: (container.stats.totalCount ?? 0) + 1,
            }
          : container.stats,
      }));
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => employeeService.updateEmployee(id, data),
    onSuccess: (res, { id }) => {
      const updated = extractEmployee(res);
      if (!updated) return;
      patchEmployeeLists((container) => ({
        ...container,
        employees: container.employees.map((e) => (e._id === id ? updated : e)),
      }));
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }) => employeeService.toggleStatus(id, status),
    onSuccess: (res, { id, status }) => {
      const updated = extractEmployee(res);
      patchEmployeeLists((container) => ({
        ...container,
        employees: container.employees.map((e) =>
          e._id === id ? (updated || { ...e, employment_status: status }) : e
        ),
      }));
    },
  });

  const moveToTrashMutation = useMutation({
    mutationFn: ({ id, reason }) => employeeService.moveToTrash(id, reason),
    onSuccess: (_, { id }) => {
      patchEmployeeLists((container) => ({
        ...container,
        employees: container.employees.filter((e) => e._id !== id),
        stats: container.stats
          ? {
              ...container.stats,
              totalActive: Math.max(0, (container.stats.totalActive ?? 0) - 1),
              totalTrash: (container.stats.totalTrash ?? 0) + 1,
            }
          : container.stats,
      }));
    },
  });

  const restoreMutation = useMutation({
    mutationFn: (id) => employeeService.restoreEmployee(id),
    onSuccess: (_, id) => {
      patchEmployeeLists((container) => ({
        ...container,
        employees: container.employees.filter((e) => e._id !== id),
        stats: container.stats
          ? {
              ...container.stats,
              totalActive: (container.stats.totalActive ?? 0) + 1,
              totalTrash: Math.max(0, (container.stats.totalTrash ?? 0) - 1),
            }
          : container.stats,
      }));
    },
  });

  const permanentDeleteMutation = useMutation({
    mutationFn: (id) => employeeService.permanentDelete(id),
    onSuccess: (_, id) => {
      patchEmployeeLists((container) => ({
        ...container,
        employees: container.employees.filter((e) => e._id !== id),
        stats: container.stats
          ? {
              ...container.stats,
              totalTrash: Math.max(0, (container.stats.totalTrash ?? 0) - 1),
              totalCount: Math.max(0, (container.stats.totalCount ?? 0) - 1),
            }
          : container.stats,
      }));
    },
  });

  return {
    createEmployee: createMutation.mutateAsync,
    updateEmployee: updateMutation.mutateAsync,
    toggleStatus: toggleStatusMutation.mutateAsync,
    moveToTrash: moveToTrashMutation.mutateAsync,
    restoreEmployee: restoreMutation.mutateAsync,
    permanentDelete: permanentDeleteMutation.mutateAsync,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isTrashing: moveToTrashMutation.isPending,
    isDeletingPermanently: permanentDeleteMutation.isPending,
  };
};
