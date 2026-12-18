/** Stable, collision-resistant IDs for records. crypto.randomUUID needs a secure context (HTTPS/localhost). */
export function createId(): string {
  return crypto.randomUUID();
}
