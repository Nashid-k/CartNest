const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function sameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const fetchSite = req.get('sec-fetch-site');
  if (fetchSite === 'cross-site') {
    return res.status(403).send('Cross-site request blocked');
  }

  const source = req.get('origin') || req.get('referer');
  if (!source) return res.status(403).send('Request origin is required');

  try {
    const sourceOrigin = new URL(source).origin;
    const appOrigin = new URL(`${req.protocol}://${req.get('host')}`).origin;
    if (sourceOrigin !== appOrigin) return res.status(403).send('Cross-origin request blocked');
  } catch {
    return res.status(403).send('Invalid request origin');
  }

  next();
}

module.exports = sameOrigin;
