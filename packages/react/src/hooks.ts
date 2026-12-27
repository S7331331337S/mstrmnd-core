import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  createMstrmndClient,
  type MstrmndClient,
  type MstrmndClientOptions,
  type RunSummary,
} from "./client.ts";

const ClientContext = createContext<MstrmndClient | null>(null);

export function MstrmndProvider(props: {
  client?: MstrmndClient;
  options?: MstrmndClientOptions;
  children?: ReactNode;
}) {
  const { client, options } = props;
  const value = useMemo(() => {
    if (client) return client;
    if (!options) throw new Error("MstrmndProvider needs `client` or `options`");
    return createMstrmndClient(options);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, options?.baseUrl]);
  return createElement(ClientContext.Provider, { value }, props.children);
}

export function useMstrmndClient(): MstrmndClient {
  const client = useContext(ClientContext);
  if (!client) throw new Error("useMstrmndClient must be used inside <MstrmndProvider>");
  return client;
}

export interface AsyncState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  refetch: () => void;
}

function useQuery<T>(
  fetcher: (c: MstrmndClient) => Promise<T>,
  deps: unknown[],
  enabled = true
): AsyncState<T> {
  const client = useMstrmndClient();
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({
    loading: enabled,
  });
  const [tick, setTick] = useState(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  useEffect(() => {
    if (!enabled) {
      setState({ loading: false });
      return;
    }
    let cancelled = false;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    fetcherRef
      .current(client)
      .then((data) => !cancelled && setState({ data, loading: false }))
      .catch(
        (e: unknown) =>
          !cancelled &&
          setState({
            loading: false,
            error: e instanceof Error ? e : new Error(String(e)),
          })
      );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, enabled, tick, ...deps]);

  const refetch = useCallback(() => setTick((t) => t + 1), []);
  return { data: state.data, error: state.error, loading: state.loading, refetch };
}

export const useAgents = () => useQuery((c) => c.listAgents(), []);

export const useContextPack = () => useQuery((c) => c.getContext(), []);

export const useMemorySearch = (query: string, limit = 10) =>
  useQuery((c) => c.searchMemory(query, limit), [query, limit], query.trim().length > 0);

export const useWorkspaceListing = (mount?: string, path?: string) =>
  useQuery((c) => c.listWorkspace(mount, path), [mount, path]);

export function useRun() {
  const client = useMstrmndClient();
  const [state, setState] = useState<{
    data?: RunSummary;
    error?: Error;
    running: boolean;
  }>({ running: false });

  const run = useCallback(
    async (goal: string, agentId?: string, dryRun = true) => {
      setState({ running: true });
      try {
        const data = await client.run(goal, agentId, dryRun);
        setState({ data, running: false });
        return data;
      } catch (e) {
        const error = e instanceof Error ? e : new Error(String(e));
        setState({ error, running: false });
        throw error;
      }
    },
    [client]
  );

  return { ...state, run };
}
