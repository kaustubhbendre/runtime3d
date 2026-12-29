const server = require('../server.js');

module.exports = (req, res) => {
  // Preserve original /api/* request path when rewritten by Vercel
  if (req.url && req.url.startsWith('/api/index.js')) {
    const originalUrl = req.headers['x-vercel-original-url'] || req.headers['x-matched-path'];
    if (originalUrl && originalUrl.startsWith('/api/') && !originalUrl.startsWith('/api/index.js')) {
      req.url = originalUrl;
    }
  }
  server.emit('request', req, res);
};
