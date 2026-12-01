import { useMemo } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { handleApiCall } from '../services/apiErrorHandler';

export const useUserSelectOptions = ({
  branch = 'all',
  role = '',
  enabled = true,
} = {}) => {
  const query = useInfiniteQuery({
    queryKey: ['users', 'select-options', branch || 'all', role || ''],
    queryFn: ({ pageParam = 1 }) =>
      handleApiCall('get', '/users/options', {
        page: pageParam,
        limit: 10,
        ...(branch && branch !== 'all' ? { branch } : {}),
        ...(role ? { role } : {}),
      }, { showSpinner: false }),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const pagination =
        lastPage?.pagination || lastPage?.data?.pagination || null;
      return pagination?.hasMore ? pagination.page + 1 : undefined;
    },
    enabled,
    staleTime: 2 * 60 * 1000,
  });

  const options = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const page of query.data?.pages || []) {
      const items =
        page?.options || page?.data?.options || [];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (!item?._id || seen.has(item._id)) continue;
        seen.add(item._id);
        list.push({
          value: item._id,
          label: item.label,
        });
      }
    }
    return list;
  }, [query.data]);

  return {
    options,
    hasMore: Boolean(query.hasNextPage),
    isLoadingMore: query.isFetchingNextPage,
    onLoadMore: query.fetchNextPage,
    isLoading: query.isLoading,
  };
};
