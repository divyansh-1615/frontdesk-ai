export function logInfo(message: string, meta?: Record<string, unknown>): void {
  console.log(JSON.stringify({ level: 'info', ts: new Date().toISOString(), message, ...meta }));
}

export function logWarn(message: string, meta?: Record<string, unknown>): void {
  console.warn(JSON.stringify({ level: 'warn', ts: new Date().toISOString(), message, ...meta }));
}

export function logError(message: string, err?: unknown, meta?: Record<string, unknown>): void {
  const errorMsg = err instanceof Error ? err.message : String(err ?? '');
  console.error(JSON.stringify({ level: 'error', ts: new Date().toISOString(), message, error: errorMsg, ...meta }));
}
