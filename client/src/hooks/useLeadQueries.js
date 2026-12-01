import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { leadService } from '../services/lead.service';

export const LEAD_KEYS = {
  all: ['leads'],
  lists: () => [...LEAD_KEYS.all, 'list'],
  list: (filters = {}) => [...LEAD_KEYS.lists(), filters],
};

export const useLeads = (filters = {}, queryOptions = {}) => {
  const query = useQuery({
    queryKey: LEAD_KEYS.list(filters),
    queryFn: async () => {
      const res = await leadService.getLeads(filters);
      // Dual Access Pattern: res.data.leads || res.leads || res.data.data.leads
      const leads = res?.data?.leads || res?.leads || res?.data?.data?.leads || [];
      const pagination = res?.data?.pagination || res?.pagination || res?.data?.data?.pagination || {
        page: 1,
        limit: 20,
        total: leads.length,
        totalPages: 1,
      };
      const stats = res?.data?.stats || res?.stats || res?.data?.data?.stats || {
        total: 0,
        new: 0,
        interested: 0,
        follow_up: 0,
        deal_closed: 0,
      };
      return { leads, pagination, stats };
    },
    placeholderData: (previousData) => previousData,
    staleTime: 3 * 60 * 1000, // 3 minutes fresh cache
    gcTime: 10 * 60 * 1000,
    ...queryOptions,
  });

  return {
    leads: query.data?.leads || [],
    pagination: query.data?.pagination || { page: 1, limit: 20, total: 0, totalPages: 1 },
    stats: query.data?.stats || { total: 0, new: 0, interested: 0, follow_up: 0, deal_closed: 0 },
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refetch: query.refetch,
  };
};

export const useLeadMutations = () => {
  const queryClient = useQueryClient();

  const patchLeadLists = (updater) => {
    queryClient.setQueriesData({ queryKey: LEAD_KEYS.lists() }, (old) => {
      if (!old || !Array.isArray(old.leads)) return old;
      return updater(old);
    });
  };

  const createMutation = useMutation({
    mutationFn: (data) => leadService.createLead(data),
    onSuccess: (res) => {
      const created = res?.data?.lead || res?.lead;
      if (!created?._id) return;
      patchLeadLists((old) => {
        const exists = old.leads.some((l) => l._id === created._id);
        const leads = exists
          ? old.leads.map((l) => (l._id === created._id ? created : l))
          : [created, ...old.leads];
        return {
          ...old,
          leads,
          pagination: {
            ...old.pagination,
            total: exists ? old.pagination?.total : (old.pagination?.total ?? old.leads.length) + 1,
          },
          stats: exists
            ? old.stats
            : {
                ...old.stats,
                total: (old.stats?.total ?? 0) + 1,
                new: (old.stats?.new ?? 0) + (created.current_status === 'New' ? 1 : 0),
              },
        };
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, data }) => leadService.updateLead(id, data),
    onSuccess: (res) => {
      const updated = res?.data?.lead || res?.lead;
      if (!updated?._id) return;
      patchLeadLists((old) => ({
        ...old,
        leads: old.leads.map((l) => (l._id === updated._id ? updated : l)),
      }));
    },
  });

  const updateStatusMutation = useMutation({
    mutationFn: ({ id, data }) => leadService.updateLeadStatus(id, data),
    onSuccess: (res) => {
      const updated = res?.data?.lead || res?.lead;
      if (!updated?._id) return;
      patchLeadLists((old) => ({
        ...old,
        leads: old.leads.map((l) => (l._id === updated._id ? updated : l)),
      }));
    },
  });

  const convertMutation = useMutation({
    mutationFn: (id) => leadService.convertToStudent(id),
    onSuccess: (res, leadId) => {
      patchLeadLists((old) => ({
        ...old,
        leads: old.leads.map((l) =>
          l._id === leadId
            ? { ...l, converted_to_student: true, current_status: 'Deal Closed' }
            : l
        ),
      }));

      const pipelineStudent = res?.data?.pipelineStudent || res?.pipelineStudent;
      if (pipelineStudent?._id) {
        queryClient.setQueriesData({ queryKey: ['pipeline'] }, (old) => {
          if (!old) return old;
          if (Array.isArray(old.students)) {
            return { ...old, students: [pipelineStudent, ...old.students] };
          }
          if (old.data && Array.isArray(old.data.students)) {
            return { ...old, data: { ...old.data, students: [pipelineStudent, ...old.data.students] } };
          }
          return old;
        });
      }

      const studentProfile = res?.data?.studentProfile || res?.studentProfile;
      if (studentProfile?._id) {
        queryClient.setQueriesData({ queryKey: ['students', 'list'] }, (old) => {
          if (!old) return old;
          if (Array.isArray(old.students)) {
            return { ...old, students: [studentProfile, ...old.students] };
          }
          if (old.data && Array.isArray(old.data.students)) {
            return { ...old, data: { ...old.data, students: [studentProfile, ...old.data.students] } };
          }
          return old;
        });
      }
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => leadService.deleteLead(id),
    onSuccess: (_, leadId) => {
      patchLeadLists((old) => ({
        ...old,
        leads: old.leads.filter((l) => l._id !== leadId),
        pagination: {
          ...old.pagination,
          total: Math.max(0, (old.pagination?.total ?? old.leads.length) - 1),
        },
        stats: {
          ...old.stats,
          total: Math.max(0, (old.stats?.total ?? 0) - 1),
        },
      }));
    },
  });

  return {
    createLead: createMutation.mutateAsync,
    updateLead: updateMutation.mutateAsync,
    updateLeadStatus: updateStatusMutation.mutateAsync,
    convertToStudent: convertMutation.mutateAsync,
    deleteLead: deleteMutation.mutateAsync,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isUpdatingStatus: updateStatusMutation.isPending,
    isConverting: convertMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
};
