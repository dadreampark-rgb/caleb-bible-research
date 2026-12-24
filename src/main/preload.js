'use strict';
const { contextBridge, ipcRenderer } = require('electron');

// 렌더러에 안전한 API만 노출 (contextIsolation)
contextBridge.exposeInMainWorld('api', {
  appInfo: function () { return ipcRenderer.invoke('app:info'); },

  getSettings: function () { return ipcRenderer.invoke('settings:get'); },
  setSettings: function (patch) { return ipcRenderer.invoke('settings:set', patch); },

  shelfState:()=>ipcRenderer.invoke('shelf:state'),
  shelfControl:(action,id)=>ipcRenderer.invoke('shelf:control',action,id),
  onShelfChange:cb=>ipcRenderer.on('shelf:change',(_event,p)=>cb(p)),
  listBooks: function () { return ipcRenderer.invoke('library:list'); },
  addFolder: function () { return ipcRenderer.invoke('library:addFolder'); },
  addFiles: function () { return ipcRenderer.invoke('library:addFiles'); },
  reindex: function () { return ipcRenderer.invoke('library:reindex'); },
  removeBook: function (id) { return ipcRenderer.invoke('library:remove', id); },
  onIndexProgress: function (cb) {
    const h = function (_e, p) { cb(p); };
    ipcRenderer.on('library:progress', h);
    return function () { ipcRenderer.removeListener('library:progress', h); };
  },

  search: function (text) { return ipcRenderer.invoke('search:query', text); },
  readPage: (id,page) => ipcRenderer.invoke('library:page',id,page),
  openPdf: function (bookId, page) { return ipcRenderer.invoke('pdf:open', { bookId: bookId, page: page }); },

  research: function (query, options) { return ipcRenderer.invoke('ai:research', query, options); },
  cancelResearch: function () { return ipcRenderer.invoke('ai:cancel'); },
  onAiData: function (cb) { const h = function (_e, t) { cb(t); }; ipcRenderer.on('ai:data', h); return function () { ipcRenderer.removeListener('ai:data', h); }; },
  onAiDone: function (cb) { const h = function (_e, c) { cb(c); }; ipcRenderer.on('ai:done', h); return function () { ipcRenderer.removeListener('ai:done', h); }; },
  onAiError: function (cb) { const h = function (_e, m) { cb(m); }; ipcRenderer.on('ai:error', h); return function () { ipcRenderer.removeListener('ai:error', h); }; },

  agentRun: function (topic, options) { return ipcRenderer.invoke('agent:run', topic, options); },
  agentCancel: function () { return ipcRenderer.invoke('agent:cancel'); },
  onAgentStep: function (cb) { const h = function (_e, s) { cb(s); }; ipcRenderer.on('agent:step', h); return function () { ipcRenderer.removeListener('agent:step', h); }; },
  onAgentData: function (cb) { const h = function (_e, t) { cb(t); }; ipcRenderer.on('agent:data', h); return function () { ipcRenderer.removeListener('agent:data', h); }; },
  onAgentDone: function (cb) { const h = function (_e, r) { cb(r); }; ipcRenderer.on('agent:done', h); return function () { ipcRenderer.removeListener('agent:done', h); }; },
  onAgentError: function (cb) { const h = function (_e, m) { cb(m); }; ipcRenderer.on('agent:error', h); return function () { ipcRenderer.removeListener('agent:error', h); }; },

  verseInfo: function (text) { return ipcRenderer.invoke('verse:info', text); },
  verseTool: function (ref) { return ipcRenderer.invoke('verse:tool', ref); },
  compose: function (kind, source, topic) { return ipcRenderer.invoke('compose:run', { kind: kind, source: source, topic: topic }); },
  cliCancel: function () { return ipcRenderer.invoke('cli:cancel'); },

  graphBuild: function () { return ipcRenderer.invoke('graph:build'); },
  diagRun: function () { return ipcRenderer.invoke('diag:run'); },

  listNotes: function () { return ipcRenderer.invoke('notes:list'); },
  saveNote: function (title, content) { return ipcRenderer.invoke('notes:save', { title: title, content: content }); },
  readNote: function (file) { return ipcRenderer.invoke('notes:read', file); },

  checkUpdate: function () { return ipcRenderer.invoke('update:check'); },
  installUpdate: function () { return ipcRenderer.invoke('update:install'); },
  onUpdateStatus: function (cb) { const h = function (_e, s) { cb(s); }; ipcRenderer.on('update:status', h); return function () { ipcRenderer.removeListener('update:status', h); }; },

  openUserData: function () { return ipcRenderer.invoke('open:userData'); },
  openExternal: function (url) { return ipcRenderer.invoke('open:external', url); }
});
