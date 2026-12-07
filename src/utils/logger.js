'use strict';

function createLogger(base = {}) {
  const level = String(process.env.LOG_LEVEL || 'info').trim().toLowerCase();
  const silent = level === 'silent' || process.env.NODE_ENV === 'test';
  const order = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
  const threshold = order[level] ?? 20;

  function log(lvl, msg, meta = {}) {
    if (silent || (order[lvl] ?? 20) < threshold) return;
    const rec = {
      time: new Date().toISOString(),
      level: lvl,
      msg,
      ...base,
      ...(meta && typeof meta === 'object' ? meta : { detail: meta })
    };
    const line = JSON.stringify(rec);
    if (lvl === 'error') console.error(line);
    else if (lvl === 'warn') console.warn(line);
    else console.log(line);
  }

  return {
    debug: (m, meta) => log('debug', m, meta),
    info: (m, meta) => log('info', m, meta),
    warn: (m, meta) => log('warn', m, meta),
    error: (m, meta) => log('error', m, meta),
    child: (extra = {}) => createLogger({ ...base, ...extra })
  };
}

module.exports = { createLogger };
