const server = require('../server.js');

module.exports = (req, res) => {
  try {
    const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const forwardedPath = parsed.searchParams.get('__path');
    if (forwardedPath !== null) {
      parsed.searchParams.delete('__path');
      const normalized = forwardedPath.startsWith('/api/')
        ? forwardedPath
        : '/api/' + forwardedPath.replace(/^\/+/, '');
      const remainingQuery = parsed.searchParams.toString();
      req.url = normalized + (remainingQuery ? `?${remainingQuery}` : '');
    } else if (req.url && req.url.startsWith('/api/index')) {
      const originalUrl = req.headers['x-vercel-original-url'];
      if (originalUrl && originalUrl.startsWith('/api/') && !originalUrl.startsWith('/api/index')) {
        req.url = originalUrl;
      }
    }
  } catch (e) {
    // Keep original req.url on parse failure
  }

  server.emit('request', req, res);
};
