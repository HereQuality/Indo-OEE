import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getSetupNumbers } from "../api/setupNumbers.api";

export const setupNumbersQueryKey = (sheet) => ["setupNumbers", sheet];

// A process's Setup No. list (server/utils/setupNumbers.js — "press", "rivet",
// "spm"), shared by every machine block in the form: `setList` puts the list an
// add / remove returned straight into every block's dropdown.
export const useSetupNumbers = (sheet) => {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: setupNumbersQueryKey(sheet),
    queryFn: async () => {
      const response = await getSetupNumbers(sheet);
      return response?.data?.data || [];
    },
    staleTime: 30 * 1000,
  });
  const setList = (list) => queryClient.setQueryData(setupNumbersQueryKey(sheet), list);
  return { list: query.data || [], isLoading: query.isLoading, setList };
};
