// A first invocation is a hint for profiling, not a measurement of startup time.
// Only fixed labels leave the handler. Cloudflare records CPU on the invocation.
let firstInvocation = true;
type Task = 'transaction_add' | 'transaction_edit' | 'transaction_confirm' | 'choose_intent'
  | 'ai_ask' | 'ai_follow_up' | 'ai_reply' | 'ai_image' | 'ai_voice' | 'csv_import'
  | 'callback' | 'command' | 'balance'
  | 'cron_daily' | 'cron_evening';

export function logTask(task: Task) {
  console.log({ event: 'worker_task', task, firstInIsolate: firstInvocation });
  firstInvocation = false;
}
