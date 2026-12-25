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
    add: "Add account",
    search: "Search accounts",
    nothingFound: (query: string) => `Nothing found for “${query}”.`,
    copy: "Copy",
    copied: "Copied",
    copyLabel: (account: string) => `Copy the code for ${account}`,
    left: (seconds: number) => `${seconds} s`,
    leftThen: (seconds: number, next: string) => `${seconds} s, then ${next}`,
  },
  add: {
    title: "Add account",
    back: "Back",
    link: "Paste a setup link",
    linkField: "Setup link, starting with otpauth://",
    manual: "Enter by hand",
    next: "Continue",
    issuer: "Site or company",
    name: "Account name",
    secret: "Secret",
    advanced: "Advanced",
    hash: "Hash",
    digits: "Digits",
    period: "Seconds per code",
    previewTitle: "Check before saving",
    codeNow: "Code now",
    settings: (hash: string, digits: number, seconds: number) =>
      `${hash}, ${digits} digits, ${seconds} s`,
    check: "Check that the site accepts this code before you close its setup page.",
    save: "Save",
    saveAnyway: "Add it anyway",
    duplicate: (account: string, space: string) =>
      `This secret is already in your vault: ${account}, in ${space}.`,
    problems: {
      "not-a-link": "This is not a setup link. It should start with otpauth://.",
      type: (value: string) =>
        value === "hotp"
          ? "This link is for counter-based codes, which are not supported yet. Nothing was added."
          : `This link asks for a type of code we don't support (${value}). Nothing was added.`,
      secret: "The secret has a wrong character, or part of it is missing.",
      hash: (value: string) =>
        `This link asks for a hash we don't support (${value}). Nothing was added.`,
      digits: (value: string) =>
        `This link asks for codes with ${value} digits. We support 6, 7 and 8. Nothing was added.`,
      period: "Use a whole number of seconds, from 1.",
      other: (value: string) =>
        `This link has a setting we don't support (${value}). Nothing was added.`,
      name: "Enter a site or an account name.",
    },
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
