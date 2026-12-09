import { redactConsole } from '@/server/redact';

/** Runs once when a server instance starts, before it handles any request. */
export function register() {
  redactConsole();
}
