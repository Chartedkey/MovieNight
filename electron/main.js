'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, net, safeStorage } = require('electron');
const fs = require('fs');
const path = require('path');
const { autoUpdater } = require('electron-updater');
const { Service } = require('../src/service');
const { writeBackup, readBackup, restoreBackup } = require('../src/library-backup');
const { createTmdb } = require('../src/tmdb');

let win;
let service;

// Журнал ошибок рядом с данными: по нему можно понять, что случилось на компьютере пользователя.
function logLine(text) {
  try {
    fs.appendFileSync(path.join(app.getPath('userData'), 'movie-night.log'), `${new Date().toISOString()} ${text}\n`);
  } catch (e) { /* журнал не должен мешать работе */ }
}
process.on('uncaughtException', (e) => logLine(`main: ${e.stack || e}`));
process.on('unhandledRejection', (e) => logLine(`main: ${(e && e.stack) || e}`));

const keyFile = () => path.join(app.getPath('userData'), 'tmdb.key');

function readKey() {
  try {
    const raw = fs.readFileSync(keyFile());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8');
  } catch (e) {
    return null;
  }
}

function writeKey(key) {
  const data = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key, 'utf8');
  fs.writeFileSync(keyFile(), data, { mode: 0o600 });
}

function ffprobePath() {
  try {
    return require('ffprobe-static').path.replace('app.asar', 'app.asar.unpacked');
  } catch (e) {
    logLine(`ffprobe: ${e.message}`);
    return null;
  }
}

const makeTmdb = (key) => createTmdb({ key, fetchImpl: (url, opts) => net.fetch(url, opts) });

// Методы, которые может вызывать интерфейс. Остальное в процесс не проникает.
const SERVICE_METHODS = new Set(['rejectFilmCorrection', 'searchFilmCorrection', 'previewFilmCorrection', 'applyFilmCorrection', 'checkArchive', 'resolveArchiveEntry', 'confirmArchiveMissing', 'stopArchiveCheck', 'resetNightDraft', 'saveNightDraft', 'generateNight', 'saveNightTemplate', 'removeNightTemplate', 'setNightTags', 'approveNight', 'removeNight', 'reviseNight', 'setNightTask', 'setNightResult', 'rateNight', 'setRenamePreference', 'getState', 'loadSeed', 'runImport', 'stopImport', 'progress', 'reviewList', 'resolveItem', 'skipItem', 'searchForReview', 'directorFilms', 'addFolder', 'removeFolder', 'setFolderRole', 'setAllConnected', 'scanAll', 'updateFolderPath', 'confirmLost', 'chooseEntryFilm', 'addEntryFilm', 'ignoreEntry', 'unignoreEntry', 'unlinkEntry', 'entryIsFilm', 'excludeSeriesFolder', 'keepOnDisk', 'duplicateOk', 'duplicates', 'renamePlan', 'applyRename', 'undoRename', 'candidateInfo', 'rescueReview', 'setFilmStatus', 'rate', 'toggleRewatch', 'finishReview', 'dismissMorningPicks', 'setTitle', 'setLibrarySort', 'saveDirectorNameDraft', 'discardDirectorNameDraft', 'rebaseDirectorNameDraft', 'applyDirectorNames', 'undoDirectorNames', 'suggestDirectorNames', 'setDirectorName', 'refreshDirectorNames', 'toggleFav', 'ban', 'setWish', 'addWish', 'addNear', 'removeNear', 'moveNear', 'filmography', 'markFilm', 'finishMarkup', 'chooseNext', 'searchAdd', 'addFilm', 'addDirector']);
for (const method of ['previewNightTransfer', 'executeNightTransfer', 'getNightTransferProgress', 'cancelNightTransfer', 'recoverNightTransfer', 'dismissNightTransfer']) SERVICE_METHODS.add(method);

const BACKUP_FILTERS = [{ name: 'Резервная копия Movie Night', extensions: ['json'] }];
const backupMethods = new Set(['exportLibraryBackup', 'restoreLibraryBackup']);
const backupReadMethods = new Set(['getState', 'version', 'hasKey', 'getNightTransferProgress', 'reviewList', 'progress']);
let pendingRequests = 0;
let backupBusy = false;

function checkBackupDestination(destination) {
  const profile = fs.realpathSync(app.getPath('userData'));
  const parent = fs.realpathSync(path.dirname(destination));
  const relative = path.relative(profile, parent);
  if (!relative || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))) {
    throw Error('Выбери папку вне папки данных Movie Night.');
  }
}

const local = {
  async hasKey() { return !!service.tmdb; },
  async setKey(key) {
    const clean = String(key || '').trim();
    const t = makeTmdb(clean);
    await t.ping();
    writeKey(clean);
    service.tmdb = t;
    return true;
  },
  async exportLibraryBackup() {
    const date = new Date().toISOString().slice(0, 10);
    const selection = await dialog.showSaveDialog(win, {
      title: 'Сохранить резервную копию библиотеки',
      defaultPath: path.join(app.getPath('documents'), `Movie-Night-backup-${date}.json`),
      filters: BACKUP_FILTERS,
    });
    if (selection.canceled) return null;
    checkBackupDestination(selection.filePath);
    writeBackup(selection.filePath, service.state);
    return selection.filePath;
  },
  async restoreLibraryBackup() {
    const selection = await dialog.showOpenDialog(win, {
      title: 'Выбери резервную копию библиотеки',
      filters: BACKUP_FILTERS,
      properties: ['openFile'],
    });
    if (selection.canceled) return null;
    const source = selection.filePaths[0];
    const backup = readBackup(source);
    const confirmation = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Восстановление библиотеки',
      message: 'Заменить текущую библиотеку данными из этой копии?',
      detail: `${source}\nФильмов в копии: ${Object.keys(backup.library.films).length}.\nТекущая библиотека будет сохранена отдельной копией перед заменой.`,
      buttons: ['Отмена', 'Восстановить'],
      defaultId: 0,
      cancelId: 0,
    });
    if (confirmation.response !== 1) return null;
    const safetyCopy = restoreBackup(service, backup);
    await dialog.showMessageBox(win, {
      type: 'info',
      title: 'Библиотека восстановлена',
      message: 'Библиотека восстановлена',
      detail: `Копия прежней библиотеки сохранена здесь:\n${safetyCopy}`,
    });
    win.reload();
    return true;
  },
  async pickSeed() {
    const r = await dialog.showOpenDialog(win, { title: 'Файл начальных данных', filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled) return false;
    service.loadSeed(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
    return true;
  },
  async openExternal(url) {
    if (/^https:\/\/(www\.)?kinopoisk\.ru\//.test(url) || /^https:\/\/(www\.)?themoviedb\.org\//.test(url)) await shell.openExternal(url);
  },
  async pickFolder() {
    const r = await dialog.showOpenDialog(win, { title: 'Выбери папку с фильмами', properties: ['openDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  },
  // Открывается только то, что нашёл сканер.
  async openArchiveEntry(id) {
    const e=service.state.archiveEntries?.[id];
    if(!e||!require('../src/archive').roots(service.state).some(f=>require('../src/archive').canonical(f.path)===require('../src/archive').canonical(e.root)))throw Error('Запись архива недоступна.');
    if(!fs.existsSync(e.path))throw Error('Подключи резервный NAS и проверь путь.');
    if(e.kind==='file')shell.showItemInFolder(e.path);else {const error=await shell.openPath(e.path);if(error)throw Error(error);}
    return true;
  },
  async openEntry(id) {
    const e = service.getState().files && service.getState().files[id];
    if (!e) return false;
    if (e.file || e.kind === 'file') shell.showItemInFolder(e.video || e.path);
    else { const err = await shell.openPath(e.path); if (err) throw new Error(err); }
    return true;
  },
  async version() { return app.getVersion(); },
  async logPath() { return path.join(app.getPath('userData'), 'movie-night.log'); },
  async installUpdate() { autoUpdater.quitAndInstall(); },
};

function setupUpdates() {
  if (!app.isPackaged) return;
  const send = (u) => win && win.webContents.send('update', u);
  autoUpdater.on('update-available', (i) => send({ state: 'downloading', version: i.version }));
  autoUpdater.on('update-downloaded', (i) => send({ state: 'ready', version: i.version }));
  autoUpdater.on('error', () => {});
  autoUpdater.checkForUpdatesAndNotify().catch(() => {});
}

if (process.env.MN_USERDATA) app.setPath('userData', process.env.MN_USERDATA);

app.whenReady().then(() => {
  const dir = path.join(app.getPath('userData'), 'data');
  service = new Service({ dir, onProgress: (p) => win && win.webContents.send('progress', p) });
  service.ffprobePath = ffprobePath();
  service.onScan = (p) => win && win.webContents.send('scan', p);
  service.onTransfer = (p) => win && !win.isDestroyed() && win.webContents.send('transfer', p);
  const key = readKey();
  if (key) service.tmdb = makeTmdb(key);

  ipcMain.handle('api', async (_e, method, args) => {
    if(service.archiveChecking&&!['getState','stopArchiveCheck','version','logPath','hasKey'].includes(method))throw Error('Дождись завершения проверки резервного NAS.');
    if (service.transferBusy && !['getState', 'hasKey', 'reviewList', 'progress', 'getNightTransferProgress', 'cancelNightTransfer', 'openEntry', 'version', 'logPath'].includes(method)) throw new Error('Дождись завершения переноса. Другие изменения временно недоступны.');
    if (backupMethods.has(method)) {
      if (backupBusy || pendingRequests || service.running || service.scanning || service.transferBusy || service.archiveChecking) {
        throw Error('Дождись завершения текущей операции и попробуй снова.');
      }
      backupBusy = true;
      try {
        return await local[method]();
      } finally {
        backupBusy = false;
      }
    }
    if (backupBusy && !backupReadMethods.has(method)) throw Error('Дождись завершения работы с резервной копией.');
    pendingRequests++;
    try {
      if (Object.hasOwn(local, method)) return await local[method](...args);
      if (SERVICE_METHODS.has(method)) return await service[method](...args);
      throw new Error(`Неизвестный метод: ${method}`);
    } finally {
      pendingRequests--;
    }
  });

  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1000, minHeight: 640, backgroundColor: '#0f1114',
    icon: path.join(__dirname, '..', 'build', 'icon.png'), autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true },
  });
  win.webContents.on('preload-error', (_e, p, err) => logLine(`preload ${p}: ${err.stack || err}`));
  win.webContents.on('console-message', (_e, level, message, line, source) => { if (level >= 2) logLine(`renderer ${source}:${line} ${message}`); });
  win.webContents.on('render-process-gone', (_e, d) => logLine(`renderer gone: ${d.reason}`));
  win.webContents.on('before-input-event', (_e, input) => { if (input.type === 'keyDown' && input.key === 'F12') win.webContents.toggleDevTools(); });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.webContents.once('did-finish-load', () => {
    setupUpdates();
    if (process.env.MN_SMOKE) {
      setTimeout(async () => {
        const text = await win.webContents.executeJavaScript('document.getElementById("app").innerText + " | api=" + typeof window.api').catch((e) => `ERR ${e}`);
        let log = '';
        try { log = fs.readFileSync(path.join(app.getPath('userData'), 'movie-night.log'), 'utf8'); } catch (e) { /* журнала нет */ }
        let probe = 'нет';
        try { probe = require('child_process').execFileSync(service.ffprobePath, ['-version']).toString().split('\n')[0]; } catch (e) { probe = `ОШИБКА ${e.message}`; }
        fs.writeFileSync(process.env.MN_SMOKE, `TEXT: ${text}\nFFPROBE: ${probe}\nLOG: ${log}\n`);
        app.quit();
      }, 5000);
    }
  });
});

app.on('window-all-closed', () => app.quit());
