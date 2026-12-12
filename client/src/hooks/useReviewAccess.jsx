import { useQuery } from "@tanstack/react-query";
import { getReviewAccess } from "../api/oeeReview.api";

// Whether the logged-in user may review OEE entries: Admin / Super Admin over
// every process (`isAdmin`, processIds null), or a process's OEE review
// approver over the processes listed (`processes`: [{ _id, processName }]).
// Admins may also change a process's Operator Planned Shift. The server
// enforces the same rule on every request; this only decides what the screens offer.
export const useReviewAccess = () => {
  const { data, isLoading } = useQuery({
    queryKey: ["oee-review", "access"],
    queryFn: async () => (await getReviewAccess())?.data?.data || { canReview: false },
    staleTime: 5 * 60 * 1000,
  });
  return {
    canReview: !!data?.canReview,
    isAdmin: !!data?.isAdmin,
    processIds: Array.isArray(data?.processIds) ? data.processIds : null,
    processes: Array.isArray(data?.processes) ? data.processes : [],
    loading: isLoading,
  };
};
