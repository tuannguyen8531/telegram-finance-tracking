import { backupRoutes } from './backup-routes';
import { Hono, type MiddlewareHandler } from 'hono';
import { verifySchemaVersion } from '../../src/db/settings';
import { type AccessAuthOptions, verifyAccessRequest } from './auth';
import {
  handleBudgets,
  handleCategories,
  handleCompare,
  handleDebts,
  handleOverview,
  handleTransactionDetail,
  handleTransactionsExport,
  handleTransactionsList,
  handleWallets,
} from './routes';
import type {
  AccessIdentity,
  DashboardEnv,
  DashboardErrorResponse,
  DashboardHealthResponse,
  DashboardSessionResponse,
} from './types';

interface DashboardVariables {
  identity: AccessIdentity;
}

export function createDashboardApp(authOptions?: AccessAuthOptions) {
  const app = new Hono<{ Bindings: DashboardEnv; Variables: DashboardVariables }>();

  const apiAuthMiddleware: MiddlewareHandler<{
    Bindings: DashboardEnv;
    Variables: DashboardVariables;
  }> = async (c, next) => {
    c.header('Cache-Control', 'private, no-store');

    const auth = await verifyAccessRequest(c.req.raw, c.env, authOptions);
    if (!auth.ok) {
      const body: DashboardErrorResponse = { ok: false, error: auth.error };
      return c.json(body, auth.status);
    }

    if (c.req.method === 'POST' && /^\/api\/backups(?:\/[a-zA-Z0-9_-]{1,80}\/advance)?$/.test(c.req.path)) {
      // Require same-origin JSON with a non-simple header. No cross-origin preflight is granted.
      if (c.req.header('Origin') !== new URL(c.req.url).origin ||
          c.req.header('X-Backup-Request') !== '1' ||
          c.req.header('Content-Type')?.split(';')[0]?.trim() !== 'application/json' ||
          (c.req.header('Sec-Fetch-Site') && c.req.header('Sec-Fetch-Site') !== 'same-origin')) {
        return c.json({ ok: false, error: 'FORBIDDEN' }, 403);
      }
    } else if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const body: DashboardErrorResponse = { ok: false, error: 'METHOD_NOT_ALLOWED' };
      return c.json(body, 405);
    }

    c.set('identity', auth.identity);
    await next();
  };

  app.use('/api', apiAuthMiddleware);
  app.use('/api/*', apiAuthMiddleware);

  app.get('/api/health', async (c) => {
    let schemaVersion: number | null = null;
    if (c.env.DB) {
      try {
        await verifySchemaVersion(c.env.DB);
        schemaVersion = 1;
      } catch {
        const body: DashboardErrorResponse = { ok: false, error: 'STORAGE_ERROR' };
        return c.json(body, 500);
      }
    }

    const body: DashboardHealthResponse = {
      ok: true,
      service: 'finance-dashboard',
      mode: 'read-only',
      dbBound: Boolean(c.env.DB),
      schemaVersion,
    };
    return c.json(body);
  });

  app.get('/api/session', async (c) => {
    let schemaVersion: number | null = null;
    if (c.env.DB) {
      try {
        await verifySchemaVersion(c.env.DB);
        schemaVersion = 1;
      } catch {
        const body: DashboardErrorResponse = { ok: false, error: 'STORAGE_ERROR' };
        return c.json(body, 500);
      }
    }

    const identity = c.get('identity');
    const body: DashboardSessionResponse = {
      ok: true,
      authenticated: true,
      email: identity.email,
      mode: 'read-only',
      dbBound: Boolean(c.env.DB),
      schemaVersion,
    };
    return c.json(body);
  });

  app.route('/api/backups', backupRoutes);
  app.get('/api/overview', handleOverview);
  app.get('/api/compare', handleCompare);
  app.get('/api/transactions', handleTransactionsList);
  app.get('/api/transactions/export', handleTransactionsExport);
  app.get('/api/transactions/:id', handleTransactionDetail);
  app.get('/api/wallets', handleWallets);
  app.get('/api/categories', handleCategories);
  app.get('/api/budgets', handleBudgets);
  app.get('/api/debts', handleDebts);

  app.all('/api', (c) => {
    c.header('Cache-Control', 'private, no-store');
    const body: DashboardErrorResponse = { ok: false, error: 'NOT_FOUND' };
    return c.json(body, 404);
  });

  app.all('/api/*', (c) => {
    const body: DashboardErrorResponse = { ok: false, error: 'NOT_FOUND' };
    return c.json(body, 404);
  });

  app.notFound(async (c) => {
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) {
      c.header('Cache-Control', 'private, no-store');
      const body: DashboardErrorResponse = { ok: false, error: 'NOT_FOUND' };
      return c.json(body, 404);
    }
    if (c.env.ASSETS) {
      return c.env.ASSETS.fetch(c.req.raw);
    }
    return c.text('Not Found', 404);
  });

  return app;
}

const app = createDashboardApp();

export default {
  fetch: app.fetch,
};
