// Static preview gateway. Never enables the old account API or trusts identity headers.
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const deny = (status, message) => new Response(message, {
      status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
    });
    if (path.includes('%') || path.includes('//')) return deny(400, 'Invalid asset path');
    if (/^\/(api(?:\/|$)|signin-with-chatgpt(?:\/|$))/i.test(path)) return deny(503, 'Account service is disabled in this preview');
    if (/^\/(docs|experiments|worker|scripts)(?:\/|$)/i.test(path) || path.split('/').some(part => part.startsWith('.')) || /^\/data\/(planet-recovery|recovered-world)/i.test(path)) return deny(404, 'Not found');
    if (request.method !== 'GET' && request.method !== 'HEAD') return deny(405, 'Method not allowed');
    if (!env?.ASSETS?.fetch) return deny(503, 'Preview assets are unavailable');
    const headers = new Headers();
    for (const key of ['accept', 'range', 'if-none-match', 'if-modified-since']) {
      const value = request.headers.get(key);
      if (value !== null) headers.set(key, value);
    }
    return env.ASSETS.fetch(new Request(url, { method: request.method, headers }));
  }
};
