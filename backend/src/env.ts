export interface Bindings {
  DATABASE_URL: string;
  DATABASE_COORDINATOR: DurableObjectNamespace;
  JWT_SECRET: string;
  FRONTEND_URL?: string;
  CORS_ORIGINS?: string;
  RESET_WEBHOOK_URL?: string;
  RESET_WEBHOOK_TOKEN?: string;
  MODERATOR_IDS?: string;
  ERROR_MONITOR_URL?: string;
  ERROR_MONITOR_TOKEN?: string;
  DIGEST_WEBHOOK_URL?: string;
  DIGEST_WEBHOOK_TOKEN?: string;
}

export interface Variables {
  userId: string | undefined;
  requestId: string;
}
