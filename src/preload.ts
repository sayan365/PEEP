import { contextBridge, ipcRenderer } from "electron";
import type { Request } from "./assistant";
contextBridge.exposeInMainWorld("peep", {
  measure: (width: number, height: number, top: number) =>
    ipcRenderer.send("quick-size", width, height, top),
  shown: (id: string, rev: number) => ipcRenderer.send("quick-shown", id, rev),
  quick: (fn: (state: unknown) => void) =>
    ipcRenderer.on("quick", (_, state) => fn(state)),
  review: (fn: (result: unknown) => void) =>
    ipcRenderer.on("review", (_, result) => fn(result)),
  hidden: (fn: () => void) => ipcRenderer.on("composer-hidden", () => fn()),
  alert: (fn: (value: unknown) => void) =>
    ipcRenderer.on("timed-alert", (_, value) => fn(value)),
  alertSize: (height: number) => ipcRenderer.send("timed-alert-size", height),
  alertAction: (id: string, rev: number, action: string) =>
    ipcRenderer.invoke("timed-alert-action", id, rev, action),
  send: (request: Request) => ipcRenderer.invoke("peep", request),
  listen: (fn: (page: string) => void) =>
    ipcRenderer.on("open", (_, page) => fn(page)),
});
