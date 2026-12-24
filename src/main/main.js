'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const log = require('electron-log');
const { autoUpdater } = require('electron-updater');

// An unpacked preview must never update or overwrite the installed edition.
const portable = Boolean(require('../../package.json').portableStudy);
if (portable && !app.commandLine.hasSwitch('user-data-dir')) {
  const profile = path.join(app.getPath('appData'), 'CalebBibleResearch-Workspace');
  fs.mkdirSync(profile, {recursive:true});
  app.setPath('userData',profile);
}
const store = require('./store');
const library = require('./library');
const shelf = require('./shelf-controller');
const ai = require('./ai');
const agent = require('./agent');
const verse = require('./verse');
const graph = require('./graph');

log.transports.file.level = 'info';
autoUpdater.logger = log;
autoUpdater.autoDownload = true;

let mainWindow = null;
let aiCancel = null;
let agentCancel = null;
let cliCancel = null;

function createWindow() {
  // 멀티패널 워크스페이스 — 화면 작업영역에 맞춰 크게 시작
  const wa = screen.getPrimaryDisplay().workAreaSize;
  mainWindow = new BrowserWindow({
    width: Math.min(1720, wa.width - 24),
    height: Math.min(1000, wa.height - 24),
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#eaeef4',
    title: '갈렙바이블연구',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  mainWindow.webContents.on('will-navigate', event => event.preventDefault());
  mainWindow.removeMenu();
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  // 외부 링크는 기본 브라우저로
  mainWindow.webContents.setWindowOpenHandler(function (details) {
    if (/^https?:/.test(details.url)) { shell.openExternal(details.url); return { action: 'deny' }; }
    return { action: 'deny' };
  });
}

// ---------- 자동 업데이트 ----------
function setupAutoUpdate() {
  if (portable || !app.isPackaged) {
    log.info('dev 모드 — 자동 업데이트 건너뜀');
    return;
  }
  function send(status, info) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('update:status', { status: status, info: info || null });
    }
  }
  autoUpdater.on('checking-for-update', function () { send('checking'); });
  autoUpdater.on('update-available', function (i) { send('available', { version: i.version }); });
  autoUpdater.on('update-not-available', function () { send('none'); });
  autoUpdater.on('download-progress', function (p) { send('downloading', { percent: Math.round(p.percent) }); });
  autoUpdater.on('update-downloaded', function (i) { send('downloaded', { version: i.version }); });
  autoUpdater.on('error', function (e) { send('error', { message: String(e && e.message || e) }); });

  setTimeout(function () {
    autoUpdater.checkForUpdates().catch(function (e) { log.warn('update check 실패', e); });
  }, 4000);
}

// ---------- 노트 ----------
function listNotes() {
  const dir = store.notesDir();
  let files = [];
  try { files = fs.readdirSync(dir).filter(function (f) { return /\.md$/i.test(f); }); } catch (e) { /* 무시 */ }
  return files.map(function (f) {
    const full = path.join(dir, f);
    let st = { mtimeMs: 0 };
    try { st = fs.statSync(full); } catch (e) { /* 무시 */ }
    let title = f.replace(/\.md$/i, '');
    try {
      const head = fs.readFileSync(full, 'utf8').split('\n')[0] || '';
      const m = head.match(/^#\s+(.*)/);
      if (m) title = m[1].trim();
    } catch (e) { /* 무시 */ }
    return { file: f, title: title, mtime: st.mtimeMs };
  }).sort(function (a, b) { return b.mtime - a.mtime; });
}
function saveNote(title, content) {
  const dir = store.notesDir();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const file = stamp + '_' + require('crypto').randomUUID() + '.md';
  const body = '# ' + (title || '제목 없음') + '\n\n' + (content || '');
  fs.writeFileSync(path.join(dir, file), body, 'utf8');
  return listNotes();
}
function readNote(file) {
  if (typeof file !== 'string' || file !== path.basename(file) || !/\.md$/i.test(file)) return '';
  if (!fs.readdirSync(store.notesDir()).includes(file)) return '';
  try { return fs.readFileSync(path.join(store.notesDir(), file), 'utf8'); } catch (e) { return ''; }
}
function listNotesFull() {
  const dir = store.notesDir();
  let files = [];
  try { files = fs.readdirSync(dir).filter(function (f) { return /\.md$/i.test(f); }); } catch (e) { /* 무시 */ }
  return files.map(function (f) {
    let content = '';
    try { content = fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) { /* 무시 */ }
    let title = f.replace(/\.md$/i, '');
    const m = (content.split('\n')[0] || '').match(/^#\s+(.*)/);
    if (m) title = m[1].trim();
    return { file: f, title: title, content: content };
  });
}

// ---------- IPC ----------
function registerIpc() {
  ipcMain.handle('app:info', function () {
    return {
      version: app.getVersion(),
      isPackaged: app.isPackaged,
      platform: process.platform,
      userData: app.getPath('userData')
    };
  });

  ipcMain.handle('settings:get', function () { return store.getSettings(); });
  ipcMain.handle('settings:set', function (_e, patch) { return store.setSettings(patch); });

  ipcMain.handle('library:list', () => shelf.all());
  ipcMain.handle('shelf:state', () => shelf.status());
  ipcMain.handle('shelf:control', async (_e,action,id) => {
    if(action==='set'){
      const result=await dialog.showOpenDialog(mainWindow,{properties:['openDirectory']});
      if(result.canceled)return shelf.status();
      return shelf.control('set',result.filePaths[0]);
    }
    if(['pause','refresh','off','index'].includes(action))return shelf.control(action,id);
    return shelf.status();
  });

  ipcMain.handle('library:addFolder', async function (event) {
    const r = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    const pdfs = library.listPdfsInFolder(r.filePaths[0]);
    if (!pdfs.length) return { canceled: false, added: 0, total: library.getBooks().length, empty: true };
    const unique=pdfs.filter(file=>!shelf.get(library.bookIdFor(file)));
    const res = await library.addPdfs(unique, function (p) { event.sender.send('library:progress', p); });
    return Object.assign({ canceled: false }, res);
  });

  ipcMain.handle('library:addFiles', async function (event) {
    const r = await dialog.showOpenDialog(mainWindow, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'PDF', extensions: ['pdf'] }]
    });
    if (r.canceled || !r.filePaths.length) return { canceled: true };
    const res = await library.addPdfs(r.filePaths.filter(file=>!shelf.get(library.bookIdFor(file))), function (p) { event.sender.send('library:progress', p); });
    return Object.assign({ canceled: false }, res);
  });

  ipcMain.handle('library:reindex', async function (event) {
    const res = await library.reindexAll(function (p) { event.sender.send('library:progress', p); });
    return res;
  });

  ipcMain.handle('library:remove', function (_e, bookId) { library.removeBook(bookId);return shelf.all(); });

  async function findPages(text,limit){
    const local=library.search(text,limit).filter(h=>!shelf.get(h.bookId));
    const linked=await shelf.find(text,limit);
    return local.concat(linked).sort((a,b)=>(b.priority||0)-(a.priority||0)||b.score-a.score).slice(0,limit);
  }
  ipcMain.handle('search:query', async function (_e, text) {
    try { return { ok: true, results: await findPages(text,60), verseRef: library.verseInfo(text) }; }
    catch (e) { return { ok: false, message: String(e && e.message || e) }; }
  });

  ipcMain.handle('library:page', (_e,id,page) => {
    const connected=shelf.get(id);
    const book=connected||library.getBooks().find(b=>b.id===id);
    if(!book || !Number.isInteger(page) || page<1 || page>book.numPages)return null;
    const row=connected?shelf.readPage(book,page):store.loadPages(id).find(p=>p.page===page);
    return row ? {title:book.title,page,total:book.numPages,text:row.text} : null;
  });

  ipcMain.handle('pdf:open', function (_e, payload) {
    const books = library.getBooks();
    const book = shelf.get(payload.bookId)||books.find(function (b) { return b.id === payload.bookId; });
    if (!book) return { ok: false, message: '책을 찾을 수 없습니다.' };
    if (!fs.existsSync(book.path)) return { ok: false, message: '원본 파일이 이동/삭제되었습니다: ' + book.path };
    const win = new BrowserWindow({
      width: 1000, height: 1000, title: book.title,
      webPreferences: { plugins: true }
    });
    win.removeMenu();
    const u = pathToFileURL(book.path);
    u.hash = 'page=' + (payload.page || 1);
    win.loadURL(u.href);
    return { ok: true };
  });

  ipcMain.handle('ai:research', function (event, query, options) {
    if (aiCancel) { try { aiCancel(); } catch (e) { /* 무시 */ } aiCancel = null; }
    const sender = event.sender;
    aiCancel = ai.research(query, options || {}, {
      onData: function (t) { if (!sender.isDestroyed()) sender.send('ai:data', t); },
      onDone: function (code) { if (!sender.isDestroyed()) sender.send('ai:done', code); aiCancel = null; },
      onError: function (m) { if (!sender.isDestroyed()) sender.send('ai:error', m); aiCancel = null; }
    });
    return { started: true };
  });
  ipcMain.handle('ai:cancel', function () {
    if (aiCancel) { try { aiCancel(); } catch (e) { /* 무시 */ } aiCancel = null; return { canceled: true }; }
    return { canceled: false };
  });

  ipcMain.handle('agent:run', async function (event, topic, options) {
    if (agentCancel) { try { agentCancel(); } catch (e) { /* 무시 */ } agentCancel = null; }
    const sender = event.sender;
    let stopped = false, kill;
    const cancel = () => {stopped=true;if(kill)kill();};
    agentCancel=cancel;
    const deps = {
      runCli: ai.runCli,
      searchTopic: q=>findPages(q,20),
      search: function (q) { return library.search(q, 20); }
    };
    const hooks = {
      step: function (id, status, detail) { if (!sender.isDestroyed()) sender.send('agent:step', { id: id, status: status, detail: detail }); },
      data: function (t) { if (!sender.isDestroyed()) sender.send('agent:data', t); },
      onSpawn: function (fn) { kill=fn; },
      canceled: () => stopped
    };
    try {
      const res = await agent.runResearch(topic, options || {}, deps, hooks);
      if (!stopped && !sender.isDestroyed()) sender.send('agent:done', { ok: res.ok, error: res.error, markdown: res.markdown, plan: res.plan, evidence: res.evidence });
    } catch (e) {
      if (!stopped && !sender.isDestroyed()) sender.send('agent:error', String(e && e.message || e));
    } finally {
      if(agentCancel===cancel)agentCancel = null;
    }
    return { started: true };
  });
  ipcMain.handle('agent:cancel', function () {
    if (agentCancel) { try { agentCancel(); } catch (e) { /* 무시 */ } agentCancel = null; return { canceled: true }; }
    return { canceled: false };
  });

  ipcMain.handle('verse:info', function (_e, text) { return library.verseInfo(text); });
  ipcMain.handle('verse:tool', async function (_e, refText) {
    if (cliCancel) { try { cliCancel(); } catch (e) { /* 무시 */ } cliCancel = null; }
    const r = await ai.runCli(ai.buildVersePrompt(refText), { onSpawn: function (k) { cliCancel = k; } });
    cliCancel = null;
    return { ok: r.ok, text: r.text, error: r.error };
  });
  ipcMain.handle('compose:run', async function (_e, payload) {
    if (cliCancel) { try { cliCancel(); } catch (e) { /* 무시 */ } cliCancel = null; }
    payload = payload || {};
    const r = await ai.runCli(ai.buildComposePrompt(payload.kind, payload.source, payload.topic), { onSpawn: function (k) { cliCancel = k; } });
    cliCancel = null;
    return { ok: r.ok, text: r.text, error: r.error };
  });
  ipcMain.handle('cli:cancel', function () {
    if (cliCancel) { try { cliCancel(); } catch (e) { /* 무시 */ } cliCancel = null; return { canceled: true }; }
    return { canceled: false };
  });

  ipcMain.handle('graph:build', function () {
    const items = [];
    listNotesFull().forEach(function (n) {
      items.push({ source: { type: 'note', id: n.file, title: n.title, file: n.file }, refs: verse.parseRefs(n.content) });
    });
    library.versePageItems().forEach(function (it) { items.push(it); });
    return graph.buildGraph(items);
  });
  ipcMain.handle('diag:run', function () {
    const d = library.diag();
    const linked=shelf.all().filter(b=>b.linked);
    d.connected=linked.length;
    d.searchable=linked.filter(b=>b.status==='ready').length;
    d.scans=linked.filter(b=>b.status==='empty').length;
    d.notes = listNotesFull().length;
    return d;
  });

  ipcMain.handle('notes:list', function () { return listNotes(); });
  ipcMain.handle('notes:save', function (_e, p) { return saveNote(p && p.title, p && p.content); });
  ipcMain.handle('notes:read', function (_e, file) { return readNote(file); });

  ipcMain.handle('update:check', function () {
    if (portable) return {ok:false,message:'독립 실행판에서는 자동 업데이트를 사용하지 않습니다.'};
    if (!app.isPackaged) return { ok: false, message: 'dev 모드에서는 업데이트를 확인하지 않습니다.' };
    autoUpdater.checkForUpdates().catch(function (e) { log.warn(e); });
    return { ok: true };
  });
  ipcMain.handle('update:install', function () {
    if (!portable && app.isPackaged) autoUpdater.quitAndInstall();
    return { ok: true };
  });

  ipcMain.handle('open:userData', function () { shell.openPath(app.getPath('userData')); return { ok: true }; });
  ipcMain.handle('open:external', function (_e, url) {
    if (typeof url === 'string' && /^https?:\/\//i.test(url)) shell.openExternal(url);
    return { ok: true };
  });
}

app.whenReady().then(function () {
  registerIpc();
  shelf.init(change=>{
    if(mainWindow && !mainWindow.isDestroyed())mainWindow.webContents.send('shelf:change',{...change,state:shelf.status()});
  });
  createWindow();
  setupAutoUpdate();
  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
