import { handleApi } from './api.js';
export default {
  async fetch(request, env, ctx) {
    const pathname = new URL(request.url).pathname;
    if (pathname.startsWith('/api/')) {
      try {
        const response = await handleApi(request, env, ctx);
        return response || Response.json({ error: 'Not found.' }, { status: 404 });
      } catch (error) {
        console.error('Realm request failed', { path: pathname, name: error.name });
        return Response.json({ error: 'The realm is temporarily unavailable. Your saved progress is safe.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }
    return env.ASSETS.fetch(request);
  },
};
