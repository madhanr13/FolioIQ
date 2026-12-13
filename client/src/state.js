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
    retry: false,
    networkMode: "always",
  });
  useEffect(() => {
    if (query.error?.status === 401) {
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
    if (!signedIn) return;
    const socket = io(apiBase || location.origin, {
      withCredentials: true,
      transports: ["websocket"],
    });
    socket
      .on("connect", () => setConnected(true))
      .on("disconnect", () => setConnected(false))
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
    return () => socket.disconnect();
  }, [signedIn, client]);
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
