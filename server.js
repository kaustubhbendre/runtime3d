const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.resolve(__dirname, 'public');
const DATA_DIR = process.env.RUNTIME3D_DATA_DIR
  ? path.resolve(process.env.RUNTIME3D_DATA_DIR)
  : (process.env.VERCEL ? path.join('/tmp', 'data') : path.join(__dirname, 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const SEED_DB_FILE = path.join(__dirname, 'data', 'db.json');
const SECRET_FILE = path.join(DATA_DIR, '.secret');

const MAX_BODY_BYTES = 1024 * 1024; // 1MB request limit to prevent memory DoS
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const ALLOWED_PUBLIC_ROLES = new Set([
  'Lead Architect',
  'Fullstack Engineer',
  'Cloud DevOps',
  'Cloud DevOps Engineer',
  'DevOps Engineer',
  'Architect',
  'Viewer'
]);

// Ensure writable directories exist (skip public/ on read-only serverless runtimes)
if (!process.env.VERCEL && !fs.existsSync(PUBLIC_DIR)) {
  try {
    fs.mkdirSync(PUBLIC_DIR, { recursive: true });
  } catch (e) {
    console.error('Error creating public directory:', e.message);
  }
}
if (!fs.existsSync(DATA_DIR)) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  } catch (e) {
    console.error('Error creating data directory:', e.message);
  }
}

// Copy seed database to /tmp or custom data dir if missing
if (!fs.existsSync(DB_FILE) && fs.existsSync(SEED_DB_FILE) && DB_FILE !== SEED_DB_FILE) {
  try {
    fs.copyFileSync(SEED_DB_FILE, DB_FILE);
  } catch (e) {
    console.error('Error copying seed db.json:', e);
  }
}

// ================= SECURITY & CRYPTOGRAPHY SUITE =================
function getAuthSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET;
  }
  try {
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
    return generated;
  } catch (e) {
    return crypto.randomBytes(32).toString('hex');
  }
}

const AUTH_SECRET = getAuthSecret();

// PBKDF2 with SHA-512 & 100,000 iterations for bulletproof credential security
function hashPassword(password, salt = null) {
  if (!salt) salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash || typeof password !== 'string') return false;
  // Seamless migration support for legacy accounts
  if (!storedHash.includes(':')) {
    return password === storedHash;
  }
  const [salt, originalHash] = storedHash.split(':');
  if (!salt || !originalHash) return false;
  const testHash = crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(testHash, 'hex'), Buffer.from(originalHash, 'hex'));
  } catch (e) {
    return false;
  }
}

// Stateless HMAC-SHA256 Session Tokens
function createAuthToken(user) {
  const payload = Buffer.from(JSON.stringify({
    sub: user.id,
    username: user.username,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS
  })).toString('base64url');
  const signature = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${signature}`;
}

function verifyAuthToken(req) {
  const authHeader = req.headers['authorization'] || '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [payload, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', AUTH_SECRET)
    .update(payload)
    .digest('base64url');

  try {
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!decoded.exp || decoded.exp < Date.now()) return null;
    return decoded;
  } catch (e) {
    return null;
  }
}

function isAdminUser(auth) {
  return Boolean(auth && (auth.role === 'Admin' || auth.role === 'System Administrator'));
}

// In-Memory Anti-Brute-Force Rate Limiter (with periodic stale entry cleanup)
const rateLimits = new Map();
function checkRateLimit(ip, maxAttempts = 10, windowMs = 60000) {
  const now = Date.now();
  if (rateLimits.size > 5000) {
    for (const [k, v] of rateLimits.entries()) {
      if (now > v.reset) rateLimits.delete(k);
    }
  }
  const entry = rateLimits.get(ip) || { count: 0, reset: now + windowMs };
  if (now > entry.reset) {
    entry.count = 1;
    entry.reset = now + windowMs;
    rateLimits.set(ip, entry);
    return false;
  }
  entry.count++;
  rateLimits.set(ip, entry);
  return entry.count > maxAttempts;
}

// Input sanitizer to prevent XSS and tag injections
function sanitizeText(str, maxLength = 500) {
  if (typeof str !== 'string') return '';
  return str.replace(/[<>]/g, '').trim().slice(0, maxLength);
}

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-XSS-Protection': '1; mode=block',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
  'Content-Security-Policy': "default-src 'self' 'unsafe-inline' 'unsafe-eval' https: data: blob:; img-src 'self' https: data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none';"
};

// Initialize database file if missing
function loadSeedDbFallback() {
  try {
    if (fs.existsSync(SEED_DB_FILE)) {
      return JSON.parse(fs.readFileSync(SEED_DB_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Error reading seed db.json:', err.message);
  }
  return { users: [], history: [], auditLogs: [] };
}

function loadDb() {
  try {
    if (fs.existsSync(DB_FILE)) {
      return JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('Error reading db.json:', err.message);
  }
  return loadSeedDbFallback();
}

function saveDb(data) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('Error saving db.json:', err.message);
  }
}

function addAuditLog(username, action, details) {
  const db = loadDb();
  const newLog = {
    id: `log-${Date.now().toString(36)}`,
    timestamp: new Date().toISOString(),
    username: sanitizeText(username || 'anonymous', 60) || 'anonymous',
    action: sanitizeText(action, 60),
    details: sanitizeText(details, 300)
  };
  db.auditLogs.unshift(newLog);
  if (db.auditLogs.length > 100) db.auditLogs = db.auditLogs.slice(0, 100);
  saveDb(db);
  return newLog;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8'
};

// Architecture analyzer function restricted safely to workspace scope
function analyzeProjectDirectory(targetDir) {
  const result = {
    name: path.basename(targetDir),
    detectedStack: [],
    components: [],
    boundaries: [],
    primaryPath: []
  };

  const packageJsonPath = path.join(targetDir, 'package.json');
  if (fs.existsSync(packageJsonPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };

      if (deps['react']) result.detectedStack.push('React');
      if (deps['react-router-dom']) result.detectedStack.push('React Router');
      if (deps['@supabase/supabase-js']) result.detectedStack.push('Supabase Client');
      if (deps['@emailjs/browser']) result.detectedStack.push('EmailJS');
      if (deps['express']) result.detectedStack.push('Express Server');
      if (deps['firebase']) result.detectedStack.push('Firebase');
      if (deps['@prisma/client']) result.detectedStack.push('Prisma ORM');
      if (deps['next']) result.detectedStack.push('Next.js');
      if (deps['vue']) result.detectedStack.push('Vue');
      if (deps['tailwindcss']) result.detectedStack.push('Tailwind CSS');
    } catch (e) {
      console.error('Error reading package.json:', e);
    }
  }

  return result;
}

function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (Buffer.isBuffer(req.body)) {
    try {
      return Promise.resolve(req.body.length ? JSON.parse(req.body.toString('utf8')) : {});
    } catch (err) {
      const parseErr = new Error('Invalid JSON request payload.');
      parseErr.statusCode = 400;
      return Promise.reject(parseErr);
    }
  }
  if (typeof req.body === 'string' && req.body.length > 0) {
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch (err) {
      const parseErr = new Error('Invalid JSON request payload.');
      parseErr.statusCode = 400;
      return Promise.reject(parseErr);
    }
  }
  return new Promise((resolve, reject) => {
    let body = '';
    let size = 0;
    let aborted = false;

    req.on('data', chunk => {
      if (aborted) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        aborted = true;
        const err = new Error('Payload too large.');
        err.statusCode = 413;
        if (typeof req.destroy === 'function') req.destroy();
        reject(err);
        return;
      }
      body += chunk;
    });

    req.on('end', () => {
      if (aborted) return;
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        const parseErr = new Error('Invalid JSON request payload.');
        parseErr.statusCode = 400;
        reject(parseErr);
      }
    });

    req.on('error', reject);
  });
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS
  });
  res.end(JSON.stringify(data));
}

async function handleRequest(req, res, overrideUrl = null) {
  let effectiveUrl = overrideUrl || req.url || '/';
  // Resolve Vercel rewritten path (/api/index.js?__path=...) directly inside handleRequest
  try {
    const preParsed = new URL(effectiveUrl, `http://${req.headers.host || 'localhost'}`);
    const forwardedPath = preParsed.searchParams.get('__path');
    if (forwardedPath !== null && forwardedPath !== '') {
      preParsed.searchParams.delete('__path');
      const cleaned = decodeURIComponent(forwardedPath)
        .split('?')[0]
        .replace(/^\/?(?:api\/)+/, '')
        .replace(/^\/+/, '');
      const remainingQuery = preParsed.searchParams.toString();
      effectiveUrl = `/api/${cleaned}` + (remainingQuery ? `?${remainingQuery}` : '');
    }
  } catch (e) {
    // Keep effectiveUrl on parse failure
  }
  const parsedUrl = new URL(effectiveUrl, `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;
  const clientIp = (req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '127.0.0.1').split(',')[0].trim();

  // CORS preflight
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      ...SECURITY_HEADERS
    });
    res.end();
    return;
  }

  // ================= API ROUTES =================

  // 0. Health Check
  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      success: true,
      status: 'ok',
      runtime: process.env.VERCEL ? 'vercel' : 'node',
      timestamp: new Date().toISOString()
    });
  }

  // 1. User Registration (with Validation, Role Whitelist & Rate Limiting)
  if (req.method === 'POST' && pathname === '/api/auth/register') {
    if (checkRateLimit(`reg:${clientIp}`, 8, 60000)) {
      return sendJson(res, 429, { success: false, error: 'Rate limit exceeded: too many registration attempts. Please wait 1 minute.' });
    }

    try {
      const { username, email, password, role } = await parseJsonBody(req);
      if (!username || !email || !password) {
        return sendJson(res, 400, { success: false, error: 'Username, email, and password are required.' });
      }

      const cleanUsername = sanitizeText(username, 30);
      const cleanEmail = sanitizeText(email, 120).toLowerCase();

      if (!/^[a-zA-Z0-9_.-]{3,30}$/.test(cleanUsername)) {
        return sendJson(res, 400, { success: false, error: 'Username must be 3-30 characters long (letters, numbers, underscores, and dashes only).' });
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return sendJson(res, 400, { success: false, error: 'Please enter a valid email address.' });
      }

      if (typeof password !== 'string' || password.length < 8) {
        return sendJson(res, 400, { success: false, error: 'Password must be at least 8 characters long for security compliance.' });
      }

      // Prevent privilege escalation via self-assigned Admin role on registration
      const requestedRole = sanitizeText(role, 40);
      if (requestedRole && !ALLOWED_PUBLIC_ROLES.has(requestedRole)) {
        return sendJson(res, 403, { success: false, error: 'Requested role is not allowed for self-registration.' });
      }
      const safeRole = ALLOWED_PUBLIC_ROLES.has(requestedRole) ? requestedRole : 'Architect';

      const db = loadDb();
      const existingUser = db.users.find(u =>
        u.email.toLowerCase() === cleanEmail ||
        u.username.toLowerCase() === cleanUsername.toLowerCase()
      );

      if (existingUser) {
        return sendJson(res, 409, { success: false, error: 'A user with that email or username already exists.' });
      }

      const newUser = {
        id: `usr-${Date.now().toString(36)}`,
        username: cleanUsername,
        email: cleanEmail,
        password: hashPassword(password),
        role: safeRole,
        createdAt: new Date().toISOString(),
        lastLogin: new Date().toISOString(),
        architecturesCount: 0
      };

      db.users.push(newUser);
      saveDb(db);
      addAuditLog(newUser.username, 'USER_REGISTERED', `Security-verified account created: ${newUser.username} (${newUser.email})`);

      const token = createAuthToken(newUser);
      const { password: _, ...userSafe } = newUser;
      return sendJson(res, 201, { success: true, user: userSafe, token });
    } catch (err) {
      return sendJson(res, err.statusCode || 500, { success: false, error: err.message });
    }
  }

  // 2. User Login (with Anti-Brute-Force Rate Limiting, PBKDF2 & HMAC Token Issuance)
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    if (checkRateLimit(`login:${clientIp}`, 10, 60000)) {
      return sendJson(res, 429, { success: false, error: 'Too many login attempts. Your IP has been temporarily rate limited for 60 seconds.' });
    }

    try {
      const body = await parseJsonBody(req);
      const credential = sanitizeText(body.credential || body.username || body.email, 120);
      const password = body.password;
      if (!credential || !password || typeof password !== 'string') {
        return sendJson(res, 400, { success: false, error: 'Please enter your username/email and password.' });
      }

      const db = loadDb();
      const user = db.users.find(u =>
        (u.email.toLowerCase() === credential.toLowerCase() || u.username.toLowerCase() === credential.toLowerCase())
      );

      if (!user || !verifyPassword(password, user.password)) {
        addAuditLog(credential, 'LOGIN_FAILED', 'Invalid credentials attempted from ' + clientIp);
        return sendJson(res, 401, { success: false, error: 'Invalid username/email or password.' });
      }

      if (!user.password.includes(':')) {
        user.password = hashPassword(password);
      }

      user.lastLogin = new Date().toISOString();
      saveDb(db);
      addAuditLog(user.username, 'USER_LOGIN', `Authenticated successfully via PBKDF2-SHA512. Role: ${user.role}`);

      const token = createAuthToken(user);
      const { password: _, ...userSafe } = user;
      return sendJson(res, 200, { success: true, user: userSafe, token });
    } catch (err) {
      return sendJson(res, err.statusCode || 500, { success: false, error: err.message });
    }
  }

  // 3. Architecture History: GET & POST
  if (pathname === '/api/history') {
    const db = loadDb();
    const auth = verifyAuthToken(req);

    if (req.method === 'GET') {
      if (auth) {
        const list = isAdminUser(auth)
          ? db.history
          : db.history.filter(h => h.username === auth.username || h.id === 'snap-001' || h.id === 'snap-002' || h.id === 'snap-003');
        return sendJson(res, 200, { success: true, history: list });
      }
      // Unauthenticated visitors only see public showcase snapshots (no private user snapshots)
      const publicShowcase = db.history
        .filter(h => h.id === 'snap-001' || h.id === 'snap-002' || h.id === 'snap-003')
        .map(({ userId: _, ...rest }) => rest);
      return sendJson(res, 200, { success: true, history: publicShowcase });
    }

    if (req.method === 'POST') {
      if (!auth) {
        return sendJson(res, 401, { success: false, error: 'Authentication required to save architecture snapshots.' });
      }
      if (checkRateLimit(`hist:${clientIp}`, 30, 60000)) {
        return sendJson(res, 429, { success: false, error: 'Rate limit exceeded for snapshot saves.' });
      }

      try {
        const payload = await parseJsonBody(req);
        const safeStack = Array.isArray(payload.stack)
          ? payload.stack.slice(0, 12).map(s => sanitizeText(String(s), 40)).filter(Boolean)
          : ['Runtime3D Engine'];

        const newSnapshot = {
          id: `snap-${Date.now().toString(36)}`,
          userId: auth.sub,
          username: auth.username,
          name: sanitizeText(payload.name || `Snapshot ${new Date().toLocaleDateString()}`, 100),
          profileKey: sanitizeText(payload.profileKey || 'custom_uploaded', 60),
          componentsCount: Number(payload.componentsCount) || 10,
          conduitsCount: Number(payload.conduitsCount) || 10,
          stack: safeStack,
          createdAt: new Date().toISOString(),
          isAutoSaved: Boolean(payload.isAutoSaved),
          description: sanitizeText(payload.description || 'User-saved architecture state.', 300),
          architectureData: payload.architectureData || null
        };

        db.history.unshift(newSnapshot);
        const userObj = db.users.find(u => u.username === auth.username);
        if (userObj) userObj.architecturesCount = (userObj.architecturesCount || 0) + 1;

        saveDb(db);
        addAuditLog(auth.username, 'SNAPSHOT_CREATED', `Saved snapshot: "${newSnapshot.name}"`);

        return sendJson(res, 201, { success: true, snapshot: newSnapshot });
      } catch (err) {
        return sendJson(res, err.statusCode || 500, { success: false, error: err.message });
      }
    }
  }

  // 4. Delete Snapshot (Protected against IDOR)
  if (req.method === 'DELETE' && pathname.startsWith('/api/history/')) {
    const auth = verifyAuthToken(req);
    if (!auth) {
      return sendJson(res, 401, { success: false, error: 'Authentication required to delete snapshots.' });
    }

    const snapId = sanitizeText(pathname.replace('/api/history/', ''), 60);
    const db = loadDb();
    const index = db.history.findIndex(h => h.id === snapId);
    if (index === -1) {
      return sendJson(res, 404, { success: false, error: 'Snapshot not found.' });
    }

    const targetSnap = db.history[index];
    if (targetSnap.username !== auth.username && !isAdminUser(auth)) {
      addAuditLog(auth.username, 'UNAUTHORIZED_DELETE_ATTEMPT', `Blocked deletion of snapshot ${snapId} owned by ${targetSnap.username}`);
      return sendJson(res, 403, { success: false, error: 'Forbidden: you can only delete your own architecture snapshots.' });
    }

    const removed = db.history.splice(index, 1)[0];
    saveDb(db);
    addAuditLog(auth.username, 'SNAPSHOT_DELETED', `Deleted snapshot: "${removed.name}"`);
    return sendJson(res, 200, { success: true, removed });
  }

  // 5. Admin API: Strict RBAC Protected User List & Audit Logs
  if (req.method === 'GET' && pathname === '/api/admin/users') {
    const auth = verifyAuthToken(req);
    if (!auth) {
      return sendJson(res, 401, { success: false, error: 'Authentication required.' });
    }
    if (!isAdminUser(auth)) {
      return sendJson(res, 403, { success: false, error: 'Forbidden: Administrator privileges required.' });
    }
    const db = loadDb();
    const safeUsers = db.users.map(({ password: _, ...rest }) => rest);
    return sendJson(res, 200, { success: true, users: safeUsers });
  }

  if (req.method === 'GET' && pathname === '/api/admin/logs') {
    const auth = verifyAuthToken(req);
    if (!auth) {
      return sendJson(res, 401, { success: false, error: 'Authentication required.' });
    }
    if (!isAdminUser(auth)) {
      return sendJson(res, 403, { success: false, error: 'Forbidden: Administrator privileges required.' });
    }
    const db = loadDb();
    return sendJson(res, 200, { success: true, logs: db.auditLogs });
  }

  // 6. Analyze folder endpoint (Authenticated & Workspace-Scoped to block Path Traversal)
  if (req.method === 'POST' && pathname === '/api/analyze-folder') {
    const auth = verifyAuthToken(req);
    if (!auth) {
      return sendJson(res, 401, { success: false, error: 'Authentication required.' });
    }
    try {
      const data = await parseJsonBody(req);
      const workspaceRoot = path.resolve(__dirname);
      const targetDir = data.path ? path.resolve(workspaceRoot, String(data.path)) : workspaceRoot;
      if (targetDir !== workspaceRoot && !targetDir.startsWith(workspaceRoot + path.sep)) {
        return sendJson(res, 403, { success: false, error: 'Forbidden: directory path is outside the allowed project workspace.' });
      }
      const analysis = analyzeProjectDirectory(targetDir);
      return sendJson(res, 200, { success: true, analysis });
    } catch (err) {
      return sendJson(res, err.statusCode || 500, { success: false, error: err.message });
    }
  }

  // Explicit Favicon handler
  if (pathname === '/favicon.ico' || pathname === '/favicon.svg') {
    const faviconPath = path.join(PUBLIC_DIR, 'favicon.svg');
    if (fs.existsSync(faviconPath)) {
      res.writeHead(200, {
        'Content-Type': 'image/svg+xml',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        ...SECURITY_HEADERS
      });
      return res.end(fs.readFileSync(faviconPath));
    }
  }

  // ================= STATIC FILE SERVING (PATH-TRAVERSAL PROTECTED) =================
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch (e) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('400 Bad Request');
    return;
  }

  // Block raw path traversal or backslash smuggling early
  const rawPathPart = (req.url || '').split('?')[0];
  if (rawPathPart.includes('\\') || /%5c/i.test(rawPathPart) || /(^|[\\/])\.\.([\\/]|$)/.test(rawPathPart) || /%2e%2e/i.test(rawPathPart)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('403 Forbidden');
    return;
  }

  // Block null bytes, backslashes, and hidden dotfiles
  if (decodedPath.includes('\0') || decodedPath.includes('\\') || decodedPath.split('/').some(seg => seg.startsWith('.') && seg.length > 1)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('403 Forbidden');
    return;
  }

  const normalizedRel = decodedPath === '/' ? 'index.html' : decodedPath.replace(/^\/+/, '');
  let filePath = path.resolve(PUBLIC_DIR, normalizedRel);

  // Enforce strict directory containment inside PUBLIC_DIR
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('403 Forbidden');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      // Fall back to SPA index only for non-traversal UI routes
      if (pathname.startsWith('/api/')) {
        return sendJson(res, 404, { success: false, error: 'API route not found.' });
      }
      filePath = path.join(PUBLIC_DIR, 'index.html');
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    fs.readFile(filePath, (readErr, content) => {
      if (readErr) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        res.end('404 Not Found');
        return;
      }
      res.writeHead(200, { 'Content-Type': contentType, ...SECURITY_HEADERS });
      res.end(content);
    });
  });
}

const server = http.createServer((req, res) => {
  handleRequest(req, res);
});

server.handleRequest = handleRequest;

let currentPort = Number(PORT);

function startServer(p) {
  server.listen(p, () => {
    console.log(`=======================================================`);
    console.log(`🚀 Runtime3D Enterprise Engine is running!`);
    console.log(`👉 Web Interface:  http://localhost:${p}`);
    console.log(`👉 REST API Base:  http://localhost:${p}/api/`);
    console.log(`📁 Project Folder: ${__dirname}`);
    console.log(`=======================================================`);
  });
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`⚠️ Port ${currentPort} is already in use by another running app or background process.`);
    currentPort += 1;
    console.log(`🔄 Automatically switching to next open port: http://localhost:${currentPort}`);
    startServer(currentPort);
  } else {
    console.error('Server error:', err);
  }
});

if (require.main === module) {
  startServer(currentPort);
}

module.exports = server;
