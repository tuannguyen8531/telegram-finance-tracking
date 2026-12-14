export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: 'expired' | 'forbidden' | 'unconfigured' | 'validation' | 'error'; message?: string };

export async function apiGet<T>(url: string, signal?: AbortSignal): Promise<ApiResult<T>> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      redirect: 'manual',
      signal,
    });

    if (res.type === 'opaqueredirect' || res.status === 401) {
      return { ok: false, kind: 'expired' };
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      return { ok: false, kind: 'expired' };
    }

    if (res.status === 403) {
      return { ok: false, kind: 'forbidden' };
    }

    const payload = (await res.json()) as { ok?: boolean; error?: string; message?: string };
    if (res.status === 503) {
      if (payload.error === 'AUTH_NOT_CONFIGURED') {
        return { ok: false, kind: 'unconfigured' };
      }
      return { ok: false, kind: 'error', message: payload.message };
    }
    if (res.status === 400) {
      return { ok: false, kind: 'validation', message: payload.message };
    }
    if (!res.ok) {
      return { ok: false, kind: 'error', message: payload.message };
    }

    return { ok: true, data: payload as T };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return { ok: false, kind: 'error' };
  }
}

export type CsvDownloadResult =
  | { ok: true; blob: Blob; filename: string; count: number; truncated: boolean }
  | { ok: false; kind: 'expired' | 'forbidden' | 'unconfigured' | 'validation' | 'error'; message?: string };

export async function apiDownloadCsv(url: string): Promise<CsvDownloadResult> {
  try {
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      redirect: 'manual',
    });

    if (res.type === 'opaqueredirect' || res.status === 401) {
      return { ok: false, kind: 'expired' };
    }
    if (res.status === 403) {
      return { ok: false, kind: 'forbidden' };
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (!res.ok) {
      if (contentType.includes('application/json')) {
        const payload = (await res.json()) as { error?: string; message?: string };
        if (res.status === 503 && payload.error === 'AUTH_NOT_CONFIGURED') {
          return { ok: false, kind: 'unconfigured' };
        }
        if (res.status === 400) {
          return { ok: false, kind: 'validation', message: payload.message };
        }
        return { ok: false, kind: 'error', message: payload.message };
      }
      return { ok: false, kind: 'error' };
    }

    if (!contentType.includes('text/csv')) {
      return { ok: false, kind: 'expired' };
    }

    const disposition = res.headers.get('content-disposition') ?? '';
    const match = /filename="([^"]+)"/.exec(disposition);
    const filename = match?.[1] || 'so-thu-chi.csv';
    const count = Number(res.headers.get('x-export-count') ?? '0') || 0;
    const truncated = res.headers.get('x-export-truncated') === '1';
    const blob = await res.blob();

    return { ok: true, blob, filename, count, truncated };
  } catch {
    return { ok: false, kind: 'error', message: 'Mất kết nối khi xuất tệp CSV.' };
  }
}
