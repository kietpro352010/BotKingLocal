'use strict';

const crypto = require('node:crypto');
const path = require('node:path');
const zlib = require('node:zlib');
const express = require('express');
const { isLocalOrPrivateHost } = require('../config/proxy');
const {
  DASHBOARD_STYLES,
  DASHBOARD_SCRIPTS,
  renderDashboardHtml
} = require('./views/dashboard-html');

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1']);

function isLoopbackHostname(rawHostOrHeader) {
  let raw = String(rawHostOrHeader || '').trim().toLowerCase();
  if (!raw) return false;
  if (raw.startsWith('http://') || raw.startsWith('https://')) {
    try {
      raw = new URL(raw).hostname.toLowerCase();
    } catch {
      return false;
    }
  } else if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    raw = end !== -1 ? raw.slice(0, end + 1) : raw;
  } else {
    const colonCount = (raw.match(/:/g) || []).length;
    if (colonCount === 1) raw = raw.split(':')[0];
  }
  return LOOPBACK_HOSTS.has(raw);
}

function buildPrecompressedAsset(content, contentType) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(String(content || ''), 'utf8');
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 12);
  const etag = `"local-${hash}"`;
  const br = zlib.brotliCompressSync(buf, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } });
  const gz = zlib.gzipSync(buf, { level: 6 });
  return { buf, br, gz, hash, etag, contentType };
}

function sendPrecompressed(req, res, asset, cacheControl = 'no-cache') {
  const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
  if (ifNoneMatch && (ifNoneMatch === asset.etag || ifNoneMatch === `W/${asset.etag}`)) {
    return res.status(304).set('ETag', asset.etag).set('Cache-Control', cacheControl).end();
  }
  const acceptEnc = String(req.headers['accept-encoding'] || '').toLowerCase();
  res.setHeader('Content-Type', asset.contentType);
  res.setHeader('ETag', asset.etag);
  res.setHeader('Vary', 'Accept-Encoding');
  res.setHeader('Cache-Control', cacheControl);
  if (acceptEnc.includes('br')) {
    res.setHeader('Content-Encoding', 'br');
    return res.status(200).send(asset.br);
  }
  if (acceptEnc.includes('gzip')) {
    res.setHeader('Content-Encoding', 'gzip');
    return res.status(200).send(asset.gz);
  }
  return res.status(200).send(asset.buf);
}

function createApp({ apiRouter, allowLan = false } = {}) {
  const app = express();
  app.disable('x-powered-by');

  const cssAsset = buildPrecompressedAsset(DASHBOARD_STYLES, 'text/css; charset=utf-8');
  const jsAsset = buildPrecompressedAsset(DASHBOARD_SCRIPTS, 'application/javascript; charset=utf-8');
  const cssHref = `/assets/dashboard.${cssAsset.hash}.css`;
  const jsSrc = `/assets/dashboard.${jsAsset.hash}.js`;
  const htmlAsset = buildPrecompressedAsset(
    renderDashboardHtml({ cssHref, jsSrc }),
    'text/html; charset=utf-8'
  );

  // Allow localhost, LAN IPs and custom PC hostnames; block only remote-website Origin CSRF
  app.use((req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) && !allowLan) {
      const origin = req.headers.origin;
      if (origin) {
        let originHost = '';
        try {
          originHost = new URL(origin).hostname.toLowerCase();
        } catch {
          return res.status(403).json({
            ok: false,
            error: 'Forbidden: Invalid Origin header on Local server.'
          });
        }
        const rawHostHeader = String(req.headers.host || '').trim().toLowerCase();
        let reqHost = rawHostHeader;
        if (rawHostHeader.startsWith('[')) {
          const end = rawHostHeader.indexOf(']');
          reqHost = end !== -1 ? rawHostHeader.slice(1, end) : rawHostHeader;
        } else if (rawHostHeader.includes(':')) {
          reqHost = rawHostHeader.split(':')[0];
        }
        const allowed = isLoopbackHostname(origin)
          || isLocalOrPrivateHost(originHost)
          || (reqHost && originHost === reqHost);
        if (!allowed) {
          return res.status(403).json({
            ok: false,
            error: 'Forbidden: Cross-origin request blocked on Local server.'
          });
        }
      }
    }
    return next();
  });

  app.use(express.json({ limit: '6mb' }));

  app.get(['/', '/index.html', '/dashboard'], (req, res) => {
    sendPrecompressed(req, res, htmlAsset, 'no-cache');
  });

  app.get(cssHref, (req, res) => {
    sendPrecompressed(req, res, cssAsset, 'public, max-age=31536000, immutable');
  });

  app.get(jsSrc, (req, res) => {
    sendPrecompressed(req, res, jsAsset, 'public, max-age=31536000, immutable');
  });

  const texturesDir = path.resolve(__dirname, '../../public/textures');
  app.use('/textures', express.static(texturesDir, {
    maxAge: '7d',
    etag: true,
    fallthrough: true
  }));

  if (apiRouter) {
    app.use('/api', apiRouter);
  }

  app.use('/api', (req, res) => {
    res.status(404).json({
      ok: false,
      error: `Endpoint không tồn tại trong KBOT Local: ${req.method} ${req.originalUrl}`
    });
  });

  app.use((err, req, res, _next) => {
    const status = Number(err?.status) || 500;
    const message = err?.message || 'Lỗi máy chủ KBOT Local.';
    if (req.path.startsWith('/api')) {
      return res.status(status).json({ ok: false, error: message });
    }
    return res.status(status).type('text/plain').send(message);
  });

  return app;
}

module.exports = {
  createApp,
  isLoopbackHostname
};
