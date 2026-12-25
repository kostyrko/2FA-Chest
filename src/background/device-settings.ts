export const AUTO_LOCK_CHOICES = [1, 5, 15, 30, 60];
const DEFAULT_AUTO_LOCK = 5;

/** This setting is stored unencrypted, so anything unexpected in it falls back to the default. */
export async function autoLockMinutes(): Promise<number> {
  const { device } = await chrome.storage.local.get("device");
  const minutes = (device as { autoLockMinutes?: unknown } | undefined)?.autoLockMinutes;
  return AUTO_LOCK_CHOICES.includes(minutes as number) ? (minutes as number) : DEFAULT_AUTO_LOCK;
}
