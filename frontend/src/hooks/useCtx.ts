import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import type { Catalog, Context, Me } from "@/lib/types";

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: () => apiGet<Me>("/me"), retry: 1 });
}

export function useCtx() {
  const me = useMe();
  // Only users with at least one company have a tenant context; skip the call otherwise.
  const q = useQuery({
    queryKey: ["context"], queryFn: () => apiGet<Context>("/context"), retry: false,
    enabled: Boolean(me.data && me.data.companies.length > 0),
  });
  const perms = new Set(q.data?.permissions ?? []);
  return {
    ...q,
    can: (p: string) => perms.has(p),
    moduleOn: (m: string) => Boolean(q.data?.modules?.[m]),
  };
}

export function useCatalog() {
  return useQuery({ queryKey: ["catalog"], queryFn: () => apiGet<Catalog>("/catalog"), staleTime: Infinity });
}
