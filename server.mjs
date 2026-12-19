#!/usr/bin/env node
/* ==========================================================================
   微光 · LITTLE LIGHT — tiny zero-dependency leaderboard server
   Serves the single-file game and a small JSON API:
     GET  /api/leaderboard?limit=50&token=...
     POST /api/leaderboard  { token, name, levels:[{i,loops,shard}] }
   Persistent storage: a JSON file (DATA_FILE, default ./data/leaderboard.json).
   ========================================================================== */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const DATA_FILE = path.resolve(process.env.DATA_FILE || path.join(__dirname, 'data', 'leaderboard.json'));
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const LEVEL_PARS = [2, 3, 3, 3, 4, 4, 4, 4, 5];
const LEVEL_COUNT = LEVEL_PARS.length;
const MAX_STARS = LEVEL_COUNT * 3;
const NAME_MAX = 12;
const NAME_FORBIDDEN = /[\u0000-\u001f\u007f<>&"'`\\]/;
const TOKEN_RE = /^[A-Za-z0-9_-]{8,80}$/;

/* ---------- Static allowlist (never expose server.mjs, package.json or data/) ---------- */
const STATIC_ALLOW = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['preview.png', 'image/png'],
  ['gameplay.png', 'image/png'],
  ['leaderboard.png', 'image/png'],
  ['favicon.svg', 'image/svg+xml; charset=utf-8'],
  ['robots.txt', 'text/plain; charset=utf-8'],
]);
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

/* ---------- Storage ---------- */
/** @type {Map<string, {token:string,name:string,stars:number,loops:number,shards:number,completed:number,levels:Array<{i:number,loops:number,shard:boolean}>,createdAt:string,updatedAt:string}>} */
const entries = new Map();
let persistTimer = null;
let persistChain = Promise.resolve();
let dirty = false;

function sanitizeLoadedEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (typeof raw.token !== 'string' || !TOKEN_RE.test(raw.token)) return null;
  const name = normalizeName(raw.name);
  if (!name) return null;
  if (!Array.isArray(raw.levels) || raw.levels.length < 1 || raw.levels.length > LEVEL_COUNT) return null;
  const v = computeScore(raw.levels);
  if (!v.ok) return null;
  return {
    token: raw.token, name, stars: v.stars, loops: v.loops, shards: v.shards, completed: v.completed, levels: v.levels,
    createdAt: isValidDate(raw.createdAt) ? raw.createdAt : new Date().toISOString(),
    updatedAt: isValidDate(raw.updatedAt) ? raw.updatedAt : new Date().toISOString(),
  };
}
function isValidDate(v) { return typeof v === 'string' && Number.isFinite(Date.parse(v)); }

async function loadStore() {
  try {
    const raw = JSON.parse(await fsp.readFile(DATA_FILE, 'utf8'));
    const list = raw && Array.isArray(raw.entries) ? raw.entries : [];
    let loaded = 0;
    for (const r of list) {
      const e = sanitizeLoadedEntry(r);
      if (e) { entries.set(e.token, e); loaded++; }
    }
    console.log(`[little-light] loaded ${loaded} leaderboard entries from ${DATA_FILE}`);
  } catch (err) {
    if (err && err.code !== 'ENOENT') {
      console.warn(`[little-light] could not read ${DATA_FILE} (${err.code || err.message}); starting with an empty board`);
    } else {
      console.log(`[little-light] empty leaderboard store at ${DATA_FILE}`);
    }
  }
}

function schedulePersist() {
  dirty = true;
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    persistChain = persistChain.then(persistNow).catch(err => console.error('[little-light] save failed:', err.message));
  }, 40);
}

async function persistNow() {
  if (!dirty) return;
  dirty = false;
  const dir = path.dirname(DATA_FILE);
  await fsp.mkdir(dir, { recursive: true });
  const payload = JSON.stringify({ version: 1, savedAt: new Date().toISOString(), entries: Array.from(entries.values()) }, null, 2);
  const tmp = `${DATA_FILE}.${process.pid}.tmp`;
  await fsp.writeFile(tmp, payload, 'utf8');
  await fsp.rename(tmp, DATA_FILE);
}

async function flushAndExit(signal) {
  try {
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = null;
    if (dirty) await persistNow();
    await persistChain;
  } catch (e) { console.error('[little-light] could not flush leaderboard:', e.message); }
  process.exit(signal ? 0 : 0);
}

/* ---------- Domain helpers ---------- */
function normalizeName(value) {
  if (typeof value !== 'string') return '';
  const cleaned = value.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!cleaned || NAME_FORBIDDEN.test(cleaned)) return '';
  const len = Array.from(cleaned).length;
  if (len < 1 || len > NAME_MAX) return '';
  return cleaned;
}

function computeScore(levelsInput) {
  if (!Array.isArray(levelsInput) || levelsInput.length < 1 || levelsInput.length > LEVEL_COUNT) return { ok: false };
  const seen = new Set();
  const levels = [];
  let stars = 0, loops = 0, shards = 0;
  for (const item of levelsInput) {
    if (!item || typeof item !== 'object') return { ok: false };
    const i = item.i, lp = item.loops;
    if (!Number.isInteger(i) || i < 0 || i >= LEVEL_COUNT || seen.has(i)) return { ok: false };
    if (!Number.isInteger(lp) || lp < LEVEL_PARS[i] || lp > 999) return { ok: false };
    seen.add(i);
    const par = LEVEL_PARS[i];
    const st = lp <= par ? 3 : lp <= par + 1 ? 2 : 1;
    const sd = item.shard === true;
    levels.push({ i, loops: lp, shard: sd });
    stars += st; loops += lp; shards += sd ? 1 : 0;
  }
  levels.sort((a, b) => a.i - b.i);
  return { ok: true, levels, stars, loops, shards, completed: levels.length };
}

function betterScore(a, b) {
  if (a.stars !== b.stars) return a.stars > b.stars;
  if (a.loops !== b.loops) return a.loops < b.loops;
  if (a.shards !== b.shards) return a.shards > b.shards;
  return false;
}

function rankedEntries() {
  const list = Array.from(entries.values());
  list.sort((a, b) => {
    if (a.stars !== b.stars) return b.stars - a.stars;
    if (a.loops !== b.loops) return a.loops - b.loops;
    if (a.shards !== b.shards) return b.shards - a.shards;
    const ca = Date.parse(a.createdAt), cb = Date.parse(b.createdAt);
    if (ca !== cb) return ca - cb;
    return a.token < b.token ? -1 : a.token > b.token ? 1 : 0;
  });
  return list;
}

function publicEntry(e, rank, token) {
  return {
    rank, name: e.name, stars: e.stars, loops: e.loops, shards: e.shards, completed: e.completed,
    updatedAt: e.updatedAt, isMe: !!token && e.token === token,
  };
}

/* ---------- Rate limiting (in-memory, per process) ---------- */
const buckets = new Map();
function rateLimit(ip, scope, limit, windowMs) {
  const key = scope + '|' + ip;
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now >= b.resetAt) { b = { count: 0, resetAt: now + windowMs }; buckets.set(key, b); }
  b.count++;
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
  }
  return b.count <= limit;
}

/* ---------- HTTP helpers ---------- */
function clientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim();
  return req.socket.remoteAddress || 'unknown';
}
function baseHeaders(extra = {}) {
  return {
    ...SECURITY_HEADERS,
    'Access-Control-Allow-Origin': CORS_ORIGIN,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Accept',
    ...extra,
  };
}
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, baseHeaders({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body) }));
  res.end(body);
}
function sendText(res, status, text, extra = {}) {
  res.writeHead(status, baseHeaders({ 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': Buffer.byteLength(text), ...extra }));
  res.end(text);
}
function readJsonBody(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) { reject(Object.assign(new Error('payload too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        if (!text) return reject(Object.assign(new Error('empty body'), { status: 400 }));
        const parsed = JSON.parse(text);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('not an object');
        resolve(parsed);
      } catch (e) { reject(Object.assign(new Error('invalid json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

/* ---------- API handlers ---------- */
async function handleGetLeaderboard(req, res, url) {
  const ip = clientIp(req);
  if (!rateLimit(ip, 'get', 300, 60_000)) return sendJson(res, 429, { ok: false, error: 'rate_limited' });
  const limitRaw = parseInt(url.searchParams.get('limit') || '50', 10);
  const limit = Math.max(1, Math.min(100, Number.isFinite(limitRaw) ? limitRaw : 50));
  const token = url.searchParams.get('token') || '';
  const safeToken = TOKEN_RE.test(token) ? token : '';
  const sorted = rankedEntries();
  const top = sorted.slice(0, limit).map((e, i) => publicEntry(e, i + 1, safeToken));
  let me = null;
  if (safeToken) {
    const idx = sorted.findIndex(e => e.token === safeToken);
    if (idx >= 0) me = publicEntry(sorted[idx], idx + 1, safeToken);
  }
  sendJson(res, 200, {
    ok: true, total: sorted.length, limit, entries: top, me,
    maxStars: MAX_STARS, levelPars: LEVEL_PARS, updatedAt: new Date().toISOString(),
  });
}

async function handlePostLeaderboard(req, res) {
  const ip = clientIp(req);
  if (!rateLimit(ip, 'post', 60, 10 * 60_000)) return sendJson(res, 429, { ok: false, error: 'rate_limited' });
  let body;
  try { body = await readJsonBody(req); }
  catch (err) { return sendJson(res, err.status || 400, { ok: false, error: err.status === 413 ? 'payload_too_large' : 'invalid_json' }); }
  const token = typeof body.token === 'string' ? body.token : '';
  if (!TOKEN_RE.test(token)) return sendJson(res, 400, { ok: false, error: 'invalid_token' });
  const name = normalizeName(body.name);
  if (!name) return sendJson(res, 400, { ok: false, error: 'invalid_name' });
  const score = computeScore(body.levels);
  if (!score.ok) return sendJson(res, 400, { ok: false, error: 'invalid_levels' });

  const now = new Date().toISOString();
  const existing = entries.get(token);
  if (existing) {
    const improved = betterScore(score, existing);
    if (improved) {
      existing.stars = score.stars; existing.loops = score.loops; existing.shards = score.shards;
      existing.completed = score.completed; existing.levels = score.levels; existing.updatedAt = now;
    }
    if (existing.name !== name) { existing.name = name; existing.updatedAt = now; }
  } else {
    entries.set(token, {
      token, name, stars: score.stars, loops: score.loops, shards: score.shards, completed: score.completed,
      levels: score.levels, createdAt: now, updatedAt: now,
    });
  }
  schedulePersist();
  const sorted = rankedEntries();
  const idx = sorted.findIndex(e => e.token === token);
  const entry = publicEntry(sorted[idx], idx + 1, token);
  sendJson(res, 200, { ok: true, rank: idx + 1, total: sorted.length, entry });
}

/* ---------- Static files ---------- */
async function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, baseHeaders({ Allow: 'GET, HEAD' })); return res.end('Method Not Allowed'); }
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  try { rel = decodeURIComponent(rel); } catch (e) { res.writeHead(400, baseHeaders()); return res.end('Bad Request'); }
  if (!/^[A-Za-z0-9._-]+$/.test(rel) || rel.includes('..') || !STATIC_ALLOW.has(rel)) {
    res.writeHead(404, baseHeaders({ 'Content-Type': 'text/plain; charset=utf-8' })); return res.end('Not found');
  }
  const file = path.join(__dirname, rel);
  try {
    const stat = await fsp.stat(file);
    if (!stat.isFile()) throw new Error('not a file');
    const type = STATIC_ALLOW.get(rel);
    const cache = rel === 'index.html' ? 'no-cache' : 'public, max-age=300';
    res.writeHead(200, baseHeaders({ 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': cache }));
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(404, baseHeaders({ 'Content-Type': 'text/plain; charset=utf-8' })); res.end('Not found');
  }
}

/* ---------- Server ---------- */
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    if (req.method === 'OPTIONS') { res.writeHead(204, baseHeaders()); return res.end(); }
    if (pathname === '/api/health') return sendJson(res, 200, { ok: true, name: 'little-light', uptime: Math.round(process.uptime()) });
    if (pathname === '/api/leaderboard') {
      if (req.method === 'GET') return await handleGetLeaderboard(req, res, url);
      if (req.method === 'POST') return await handlePostLeaderboard(req, res);
      res.writeHead(405, baseHeaders({ Allow: 'GET, POST, OPTIONS' })); return res.end('Method Not Allowed');
    }
    return await serveStatic(req, res, pathname);
  } catch (err) {
    console.error('[little-light] request failed:', err);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'server_error' });
    else try { res.end(); } catch (e) { /* ignore */ }
  }
});

await loadStore();
server.listen(PORT, HOST, () => {
  console.log(`[little-light] 微光 is listening on http://localhost:${PORT} (bound ${HOST})`);
  console.log(`[little-light] data file: ${DATA_FILE}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => { console.log(`\n[little-light] ${sig} — flushing leaderboard…`); server.close(); flushAndExit(sig); });
}
