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
