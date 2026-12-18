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
  send: (request: Request) => ipcRenderer.invoke("peep", request),
  listen: (fn: (page: string) => void) =>
    ipcRenderer.on("open", (_, page) => fn(page)),
});
