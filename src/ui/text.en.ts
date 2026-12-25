/** Every text the user can see, in one file per language. */
export const text = {
  appName: "2FA Chest",
  setup: {
    title: "Set up 2FA Chest",
    headline: "Your 2FA codes, locked in this browser.",
    untested: "2FA Chest is not yet tested on this system.",
    step: (step: number, of: number) => `Step ${step} of ${of}`,
    password: {
      title: "Choose a password",
      intro: "It locks every code. We cannot recover it.",
      suggested: "Suggested passphrase",
      copy: "Copy",
      copied: "Copied",
      another: "New suggestion",
      useOwn: "Use my own password",
      useSuggested: "Use a suggested passphrase",
      own: "Your password",
      repeat: "The same password again",
      show: "Show password",
      tooShort: "Use at least 12 characters.",
      tooEasy: "This password would be too easy to guess. Add a few unusual words.",
      different: "The two passwords are not the same.",
      next: "Continue",
    },
    know: {
      title: "Good to know",
      points: [
        "While the vault is locked, a copy of it is useless without your password.",
        "While it is unlocked, harmful software on this computer could still read your codes. Lock it when you leave.",
        "If you forget your password, nobody can recover your codes. Keep another way into each account.",
      ],
      stored: "I have stored my password somewhere safe.",
      back: "Back",
      create: "Create the vault",
      creating: "Creating the vault…",
    },
    done: {
      title: "Your vault is ready",
      text: "Open 2FA Chest from the toolbar. If you don't see its icon, click the puzzle piece and pin it.",
    },
    exists: "2FA Chest is already set up. Open it from the toolbar.",
  },
  unlock: {
    title: "2FA Chest is locked",
    password: "Password",
    show: "Show",
    hide: "Hide",
    unlock: "Unlock",
    unlocking: "Unlocking…",
    wrong: "That password didn't work.",
    wait: (seconds: number) =>
      seconds === 1 ? "Try again in 1 second" : `Try again in ${seconds} seconds`,
  },
  list: {
    lock: "Lock now",
    empty: "No accounts yet.",
    emptyHint: "Early development build: adding accounts comes next.",
  },
  damaged: {
    title: "Your vault could not be read",
    text: "Nothing was changed or deleted. Don't remove 2FA Chest from Chrome, because that would delete the stored data.",
  },
  errors: {
    "not-saved": "Not saved. Your computer may have no space left.",
    other: "Something went wrong. Nothing was changed.",
  },
};
