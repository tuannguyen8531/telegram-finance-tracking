import { logTask } from './telemetry';
import { Hono } from 'hono';
import { runDailyCron, runEveningCron } from './cron';
import { verifySchemaVersion } from './db/settings';
import { handleTelegramUpdate, UpdateRegistrationError, type TelegramUpdate } from './telegram/webhook';
import type { AppEnv } from './types';
import { timingSafeEqual } from './utils/crypto';

const app = new Hono<{ Bindings: AppEnv }>();
let warnedMissingWebhookSecret = false;

app.get('/health', async (c) => {
  try {
    await verifySchemaVersion(c.env.DB);
    return c.json({ ok: true, schemaVersion: 1 });
  } catch {
    return c.json({ ok: false, error: 'STORAGE_ERROR' }, 500);
  }
});

app.post('/telegram/webhook', async (c) => {
  const configuredSecret = c.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (configuredSecret) {
    const headerSecret = c.req.header('X-Telegram-Bot-Api-Secret-Token') ?? '';
    const valid = await timingSafeEqual(configuredSecret, headerSecret);
    if (!valid) {
      return c.json({ ok: false, error: 'UNAUTHORIZED' }, 401);
    }
  } else if (!warnedMissingWebhookSecret) {
    warnedMissingWebhookSecret = true;
    console.warn(JSON.stringify({ event: 'telegram_webhook_secret_missing' }));
  }

  let update: TelegramUpdate;
  try {
    update = await c.req.json<TelegramUpdate>();
  } catch {
    return c.json({ ok: false, error: 'INVALID_JSON' }, 400);
  }

  try {
    await handleTelegramUpdate(c.env, c.executionCtx, update);
  } catch (err) {
    // No handler ran yet. Telegram may safely retry the same update ID.
    if (err instanceof UpdateRegistrationError) {
      return c.json({ ok: false, error: 'STORAGE_UNAVAILABLE' }, 503);
    }
    // Never log financial payloads or secrets in infrastructure error logs
    console.error(
      JSON.stringify({
        event: 'telegram_webhook_error',
        error: err instanceof Error ? err.name : 'UnknownError',
      }),
    );
  }

  // Always acknowledge 200 to Telegram so it does not retry indefinitely on user errors
  return c.json({ ok: true });
});

export default {
  fetch: app.fetch,
  async scheduled(
    controller: ScheduledController,
    env: AppEnv,
    ctx: ExecutionContext,
  ): Promise<void> {
    logTask(controller.cron === '0 15 * * *' ? 'cron_evening' : 'cron_daily');
    const runner =
      controller.cron === '0 15 * * *' ? runEveningCron(env) : runDailyCron(env);
    ctx.waitUntil(
      runner.catch((err) => {
        console.error(
          JSON.stringify({
            event: 'scheduled_cron_error',
            cron: controller.cron,
            error: err instanceof Error ? err.name : 'UnknownError',
          }),
        );
      }),
    );
  },
};
