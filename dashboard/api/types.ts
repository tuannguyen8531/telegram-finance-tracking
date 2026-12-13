export interface DashboardEnv {
  DB?: D1Database;
  ASSETS?: Fetcher;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  ACCESS_ALLOWED_EMAIL?: string;
}

export interface AccessIdentity {
  email: string;
  sub: string;
}

export interface DashboardSessionResponse {
  ok: true;
  authenticated: true;
  email: string;
  mode: 'read-only';
  dbBound: boolean;
  schemaVersion: number | null;
}

export interface DashboardHealthResponse {
  ok: true;
  service: 'finance-dashboard';
  mode: 'read-only';
  dbBound: boolean;
  schemaVersion: number | null;
}

export interface DashboardErrorResponse {
  ok: false;
  error:
    | 'AUTH_NOT_CONFIGURED'
    | 'UNAUTHORIZED'
    | 'FORBIDDEN'
    | 'METHOD_NOT_ALLOWED'
    | 'NOT_FOUND'
    | 'STORAGE_ERROR';
}
