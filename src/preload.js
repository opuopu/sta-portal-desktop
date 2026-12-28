// Gives the portal page one thing: a way to bring the window back from the tray (used when a notification is clicked).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('staDesktop', {
  show: () => ipcRenderer.send('sta:show'),
});
