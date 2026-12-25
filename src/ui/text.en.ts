/** Every text the user can see, in one file per language. */
export const text = {
  appName: "2FA Chest",
  setup: {
    title: "Set up 2FA Chest",
    headline: "Your 2FA codes, locked in this browser.",
    untested: "2FA Chest is not yet tested on this system.",
    step: (step: number, of: number) => `Step ${step} of ${of}`,
    know: {
      title: "Good to know",
      points: [
        "While the vault is locked, a copy of it is useless without your password or your recovery key.",
        "While it is unlocked, harmful software on this computer could still read your codes. Lock it when you leave.",
      ],
      withKey:
        "If you lose both your password and your recovery key, nobody can recover your codes. Keep another way into each account.",
      withoutKey:
        "You chose no recovery key. If you forget your password, nobody can recover your codes. Keep another way into each account.",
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
  password: {
    title: "Choose a password",
    intro: "It locks every code. Only you have it, so nobody can send you a new one.",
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
  recoveryKey: {
    title: "Your recovery key",
    intro:
      "If you forget your password, this key lets you choose a new one. Print it or write it down.",
    warning:
      "Keep it away from this computer. Anyone who has this key and a copy of your data can open your codes.",
    copy: "Copy",
    copied: "Copied",
    print: "Print",
    stored: "I have printed it or written it down.",
    next: "Continue",
    skip: "Continue without a recovery key",
    back: "Back",
    printed: "This key opens your 2FA Chest vault if you forget the password. Keep it safe.",
  },
  recover: {
    title: "Use your recovery key",
    intro: "Enter the key that you printed or wrote down when you set up 2FA Chest.",
    field: "Recovery key",
    next: "Continue",
    mistyped: "Something is mistyped. The key has nine groups of four characters.",
    wrong: "This key is not for this vault, or it was replaced by a newer one.",
    newKey: "Your old recovery key stops working when you finish. This is the new one.",
    finish: "Save and unlock",
    done: {
      title: "You're back in",
      text: "Use your new password and your new recovery key from now on. Destroy the old key.",
    },
    none: {
      title: "This vault has no recovery key",
      text: "Without a recovery key, only the password opens it. Nobody can reset it, including us.",
    },
  },
  unlock: {
    title: "2FA Chest is locked",
    password: "Password",
    show: "Show",
    hide: "Hide",
    unlock: "Unlock",
    unlocking: "Unlocking…",
    wrong: "That password didn't work.",
    forgot: "Forgot your password?",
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
    edit: "Edit",
    editLabel: (account: string) => `Edit ${account}`,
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
  account: {
    title: "Edit account",
    pinned: "Keep at the top of the list",
    codeSettings: "Code settings",
    settingsHint: "The site decides these. With other settings, it rejects the codes.",
    settingsChanged:
      "You changed the code settings. Check that the site accepts this code before you save.",
    save: "Save changes",
    saved: "Saved.",
    delete: "Delete account",
    confirm: {
      title: (account: string) => `Delete ${account}?`,
      text: "The site may still ask for this code when you log in. First turn off 2FA there, or make sure that you have another way in.",
      noUndo: "You can't undo this yet.",
      keep: "Keep it",
      delete: "Delete",
    },
    deleted: (account: string) => `${account} was deleted.`,
    gone: "This account is no longer in your vault.",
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
