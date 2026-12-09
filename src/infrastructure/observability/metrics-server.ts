import { createServer, type Server } from 'node:http';
import { metricsAllowed, metricsRegistry } from './metrics.js';

/**
 * A tiny HTTP server for the worker, which has no Nest HTTP layer: GET
 * /metrics for Prometheus and GET /health/live for the container health
 * check. Listen only on the private network (docs/ops/observability.md).
 */
export function startMetricsServer(
  port: number,
  token: string | undefined,
  production: boolean,
): Server {
  const server = createServer((request, response) => {
    const path = (request.url ?? '/').split('?')[0];
    if (request.method === 'GET' && path === '/health/live') {
      response.writeHead(200, { 'Content-Type': 'application/json' });
      response.end('{"status":"ok"}');
      return;
    }
    if (
      request.method === 'GET' &&
      path === '/metrics' &&
      metricsAllowed(request, token, production)
    ) {
      metricsRegistry
        .metrics()
        .then((body) => {
          response.writeHead(200, {
            'Content-Type': metricsRegistry.contentType,
            'Cache-Control': 'no-store',
          });
          response.end(body);
        })
        .catch(() => {
          response.writeHead(500);
          response.end();
        });
      return;
    }
    response.writeHead(404);
    response.end();
  });
  server.listen(port);
  server.unref();
  return server;
}
