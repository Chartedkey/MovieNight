'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');

const FORMAT = 'movie-night-library';
const VERSION = 1;
const digest = data => createHash('sha256').update(data, 'utf8').digest('hex');
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function assertRestorable(state) {
  if (!isRecord(state) || state.version !== 1 || !isRecord(state.films) ||
      !isRecord(state.directors) || !Array.isArray(state.near) ||
      (state.nightTransfers !== undefined && !Array.isArray(state.nightTransfers))) {
    throw Error('Эта копия содержит неподдерживаемую версию базы или повреждённые данные.');
  }
  if ((state.nightTransfers || []).some(job => !['completed', 'dismissed'].includes(job?.status))) {
    throw Error('Сначала заверши восстановление или закрой незавершённый перенос фильма.');
  }
}

function writeBackup(destination, state) {
  assertRestorable(state);
  const payload = JSON.stringify(state);
  const backup = {
    format: FORMAT,
    version: VERSION,
    createdAt: new Date().toISOString(),
    sha256: digest(payload),
    library: state,
  };
  const temp = path.join(path.dirname(destination), `.movie-night-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temp, JSON.stringify(backup), { flag: 'wx', mode: 0o600, flush: true });
    fs.renameSync(temp, destination);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function readBackup(source) {
  let backup;
  try {
    backup = JSON.parse(fs.readFileSync(source, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) throw Error('Файл резервной копии повреждён или имеет неверный формат.');
    throw error;
  }
  if (backup?.format !== FORMAT || backup.version !== VERSION || !isRecord(backup.library)) {
    throw Error('Выбери резервную копию библиотеки Movie Night поддерживаемой версии.');
  }
  if (backup.sha256 !== digest(JSON.stringify(backup.library))) {
    throw Error('Контрольная сумма не совпала. Резервная копия повреждена.');
  }
  assertRestorable(backup.library);
  return backup;
}

function restoreBackup(service, backup) {
  const { emptyState } = require('./service');
  assertRestorable(service.state);
  assertRestorable(backup.library);
  const previous = service.state;
  const safetyCopy = path.join(service.dir, `before-restore-${randomUUID()}.json`);
  writeBackup(safetyCopy, previous);
  service.state = { ...emptyState(), ...structuredClone(backup.library) };
  try {
    service.save();
  } catch (error) {
    service.state = previous;
    throw error;
  }
  service.transferPlans?.clear();
  service.filmCorrectionPlans?.clear();
  service.graveyard?.clear();
  return safetyCopy;
}

module.exports = { writeBackup, readBackup, restoreBackup };
