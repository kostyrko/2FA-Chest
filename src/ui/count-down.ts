import { text } from "./text.en";

/** Turns a button off until the next password may be tried. */
export function countDown(button: HTMLButtonElement, until: number): void {
  const label = button.textContent ?? "";
  const count = () => {
    const seconds = Math.ceil((until - Date.now()) / 1000);
    button.disabled = seconds > 0;
    // Shown on the button, because a changing message would be read aloud every second.
    button.textContent = seconds > 0 ? text.unlock.wait(seconds) : label;
    if (seconds <= 0 || !button.isConnected) clearInterval(timer);
  };
  const timer = setInterval(count, 1000);
  count();
}
