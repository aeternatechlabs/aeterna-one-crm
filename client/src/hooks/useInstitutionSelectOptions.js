import { useMemo, useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { handleApiCall } from '../services/apiErrorHandler';
import { useDebouncedValue } from './useDebouncedValue';

export const useInstitutionSelectOptions = ({
  enabled = true,
  limit = 15,
} = {}) => {
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, 350);

  const query = useInfiniteQuery({
    queryKey: ['institutions', 'select-options', debouncedSearch.trim()],
    queryFn: ({ pageParam = 1, signal }) =>
      handleApiCall(
        'get',
        '/institutions/options',
        {
          page: pageParam,
          limit,
          ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
        },
        { showSpinner: false, showToast: false, signal }
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => {
      const pagination = lastPage?.pagination || lastPage?.data?.pagination || null;
      return pagination?.hasMore ? pagination.page + 1 : undefined;
    },
    enabled,
    staleTime: 2 * 60 * 1000,
  });

  const options = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const page of query.data?.pages || []) {
      const items = page?.options || page?.data?.options || [];
      if (!Array.isArray(items)) continue;
      for (const item of items) {
        if (!item?._id || seen.has(item._id)) continue;
        seen.add(item._id);
        list.push({
          value: item._id,
          label: item.label || item.name,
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
    errorMessage: query.isError ? 'Failed to load organizations.' : '',
    search,
    setSearch,
  };
};
