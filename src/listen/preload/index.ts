import { contextBridge, ipcRenderer } from "electron";
import { LISTEN_CHANNELS, type ListenBridge, type ListenState } from "../shared/view";

/** The window's only reach: Listen's own channels, never the first mate's (docs/listen.md, "How it is built"). */
const bridge: ListenBridge = {
  ready: () => ipcRenderer.send(LISTEN_CHANNELS.ready),
  onState: (listener) => {
    ipcRenderer.on(LISTEN_CHANNELS.state, (_event, state: ListenState) => listener(state));
  },
  points: (cardId) => ipcRenderer.invoke(LISTEN_CHANNELS.points, cardId),
  figures: (cardId) => ipcRenderer.invoke(LISTEN_CHANNELS.figures, cardId),
  act: (press) => ipcRenderer.invoke(LISTEN_CHANNELS.act, press),
};

contextBridge.exposeInMainWorld("listen", bridge);
