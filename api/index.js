const server = require('../server.js');

function resolveOriginalApiPath(req, parsed) {
  if (req.query && req.query.__path) {
    return Array.isArray(req.query.__path) ? req.query.__path.join('/') : String(req.query.__path);
  }
  const sp = parsed.searchParams.get('__path');
  if (sp !== null && sp !== '' && sp !== 'index.js') {
    return sp;
  }
  const routeMatches = req.headers['x-now-route-matches'];
  if (routeMatches && typeof routeMatches === 'string') {
    const m = new URLSearchParams(routeMatches);
    const val = m.get('1') || m.get('__path') || m.get('path');
    if (val && val !== 'index.js') return val;
  }
  const headerUrl = req.headers['x-vercel-original-url'] || req.headers['x-invoke-path'];
  if (headerUrl && typeof headerUrl === 'string' && headerUrl.startsWith('/api/') && !headerUrl.startsWith('/api/index')) {
    return headerUrl;
  }
  return null;
}

module.exports = (req, res) => {
  let overrideUrl = null;
  try {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const forwardedPath = resolveOriginalApiPath(req, parsed);
    if (forwardedPath !== null) {
      parsed.searchParams.delete('__path');
      const cleaned = decodeURIComponent(forwardedPath)
        .split('?')[0]
        .replace(/^\/?(?:api\/)+/, '')
        .replace(/^\/+/, '');
      const remainingQuery = parsed.searchParams.toString();
      overrideUrl = `/api/${cleaned}` + (remainingQuery ? `?${remainingQuery}` : '');
    }
  } catch (e) {
    overrideUrl = null;
  }

  return server.handleRequest(req, res, overrideUrl);
};
