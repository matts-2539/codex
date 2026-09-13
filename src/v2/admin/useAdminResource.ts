import { useCallback, useEffect, useRef, useState } from "react";

export interface AdminResource<T> {
  data: T | null;
  loading: boolean;
  refreshing: boolean;
  error: string;
  reload: () => Promise<void>;
}

export function useAdminResource<T>(loader: () => Promise<T>, dependencies: unknown[] = []): AdminResource<T> {
  const loaderRef = useRef(loader);
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const dependencyKey = JSON.stringify(dependencies);
  const [loadedDependencyKey, setLoadedDependencyKey] = useState("");

  useEffect(() => {
    loaderRef.current = loader;
  }, [loader]);

  const reload = useCallback(async () => {
    setError("");
    setRefreshing(true);
    try {
      setData(await loaderRef.current());
    } catch (nextError) {
      setError(nextError instanceof Error ? nextError.message : "The requested data could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    loaderRef.current()
      .then((nextData) => {
        if (!active) return;
        setData(nextData);
        setError("");
        setLoadedDependencyKey(dependencyKey);
      })
      .catch((nextError: unknown) => {
        if (!active) return;
        setError(nextError instanceof Error ? nextError.message : "The requested data could not be loaded.");
        setLoadedDependencyKey(dependencyKey);
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setRefreshing(false);
      });
    return () => {
      active = false;
    };
  }, [dependencyKey]);

  const dependencyChanged = loadedDependencyKey !== dependencyKey;
  return {
    data: dependencyChanged ? null : data,
    loading: dependencyChanged || loading,
    refreshing: dependencyChanged ? false : refreshing,
    error: dependencyChanged ? "" : error,
    reload,
  };
}
