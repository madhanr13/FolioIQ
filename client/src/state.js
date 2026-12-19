import { create } from "zustand";
import { createContext, useContext, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { io } from "socket.io-client";
import { api, apiBase } from "./utils";
export const useUI = create((set) => ({
  dark: localStorage.theme === "dark",
  toggle: () =>
    set((s) => {
      localStorage.theme = s.dark ? "light" : "dark";
      return { dark: !s.dark };
    }),
  menu: false,
  show: (menu) => set({ menu }),
  modal: null,
  open: (kind, record) => set({ modal: kind ? { kind, record } : null }),
}));
export const Context = createContext(null);
export const useBook = () => useContext(Context);
export function useWorkspace() {
  const [signedIn, setSignedIn] = useState(!!localStorage.signedIn);
  const [connected, setConnected] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const client = useQueryClient();
  const queryKey = ["account"];
  const query = useQuery({
    queryKey,
    enabled: signedIn,
    queryFn: () => api("book"),
    staleTime: 10000,
    refetchInterval: 30000,
    retry: (count, error) =>
      count < 2 && (!error.status || error.status >= 500),
    networkMode: "always",
  });
  useEffect(() => {
    if (query.error?.status === 401) {
      client.clear();
      delete localStorage.signedIn;
      setSignedIn(false);
      useUI.getState().open(null);
    }
  }, [query.error]);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  useEffect(() => {
    if (!signedIn || !online) return;
    let retry,
      disposed = false;
    const socket = io(apiBase || location.origin, {
      withCredentials: !apiBase,
      auth: apiBase
        ? (done) =>
            api("socket-ticket", {})
              .then(({ ticket }) => {
                if (!disposed) done({ ticket });
              })
              .catch(() => done({}))
        : undefined,
      transports: ["websocket"],
    });
    socket
      .on("connect", () => {
        setConnected(true);
        client.invalidateQueries({ queryKey: ["account"] });
      })
      .on("connect_error", () => {
        if (!socket.active && !disposed)
          retry = setTimeout(() => socket.connect(), 8000);
      })
      .on("disconnect", (reason) => {
        setConnected(false);
        if (reason === "io server disconnect" && !disposed) {
          delete localStorage.signedIn;
          client.clear();
          setSignedIn(false);
          useUI.getState().open(null);
        }
      })
      .on("refresh", () => client.invalidateQueries({ queryKey: ["account"] }));
    socket.on("valuation", ({ version, valuation, feed }) =>
      client.setQueryData(["account"], (current) => {
        if (!current || version !== current.version) return current;
        return {
          ...current,
          feed,
          summary: { ...current.summary, ...valuation },
        };
      }),
    );
    return () => {
      disposed = true;
      clearTimeout(retry);
      socket.disconnect();
      setConnected(false);
    };
  }, [signedIn, client, online]);
  useEffect(() => {
    const reset = (e) => {
      if (e.persisted || e.key === "signedIn") location.reload();
    };
    window.addEventListener("pageshow", reset);
    window.addEventListener("storage", reset);
    return () => {
      window.removeEventListener("pageshow", reset);
      window.removeEventListener("storage", reset);
    };
  }, []);
  function session(active) {
    if (!active) delete localStorage.signedIn;
    else localStorage.signedIn = "1";
    client.clear();
    setConnected(false);
    setSignedIn(active);
    useUI.getState().open(null);
  }
  async function save(command) {
    await api("book", { ...command, version: query.data.version });
    await query.refetch();
  }
  return {
    ...query.data,
    loading: query.isLoading,
    error: query.error,
    refresh: query.refetch,
    save,
    session,
    signedIn,
    connected,
    online,
  };
}
