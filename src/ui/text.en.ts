import type { CaseName, Outcome } from "../core/code-tests";

const unlocked =
  "While it is unlocked, anyone at this computer can see and copy your codes, also if you have a password. Harmful software could read them too. Lock it when you leave.";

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
        unlocked,
      ],
      pointsPasskey: [
        "While the vault is locked, a copy of it is useless without your passkey or your recovery key.",
        unlocked,
      ],
      passkeyOnly:
        "You have no password. If your passkey and your recovery key are both lost, nobody can recover your codes. Keep another way into each account.",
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
      early:
        "This is an early version. Make a backup, and keep another way into each account, such as the site's own recovery codes.",
      open: "It has no lock. You can add a password at any time in Settings.",
      restore: "Do you have a backup file from another computer?",
      history:
        "Do you want a list of when and on which site you use your codes? It is off unless you turn it on, now or later in Settings.",
    },
    exists: "2FA Chest is already set up. Open it from the toolbar.",
  },
  inClipboard:
    "Other programs can read what you copied. Once you have stored it, copy something else to replace it.",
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
    without: "Continue without a password",
  },
  noPassword: {
    title: "Without a password",
    passkeyTitle: (name: string) => `Safer: use ${name}`,
    passkeyText: (name: string) =>
      `You need no password, and your codes are still locked. ${name} opens them, and a recovery key is your way back if it stops working.`,
    usePasskey: (name: string) => `Use ${name}`,
    noneTitle: "No lock at all",
    danger: "This is dangerous.",
    dangerText: " Your codes are then stored on this computer without protection.",
    points: [
      "Anyone who uses this computer can open 2FA Chest and see your codes.",
      "Harmful software, or anyone with a copy of your Chrome data, can take them all and make your codes from then on, without you noticing.",
      "2FA Chest never locks, also not when your screen locks or Chrome closes.",
    ],
    losesKey: "Your recovery key stops working, because there is nothing left to unlock.",
    understood: "I understand that anyone who gets into this computer can take my codes.",
    confirm: "Use it without a lock",
  },
  recoveryKey: {
    title: "Your recovery key",
    intro:
      "If you forget your password, this key lets you choose a new one. Print it or write it down.",
    introPasskey: (name: string) =>
      `You have no password, so this key is the only way back if ${name} stops working or the passkey is deleted. Print it or write it down.`,
    keepAway: "Keep it away from this computer.",
    warning: " Anyone who has this key and a copy of your data can open your codes.",
    copy: "Copy",
    copied: "Copied",
    print: "Print",
    stored: "I have printed it or written it down.",
    next: "Continue",
    skip: "Continue without a recovery key",
    back: "Back",
    printed: "This key opens your 2FA Chest vault if nothing else does. Keep it safe.",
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
    lost: "I don't have this key",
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
    noPasskey: "Does it not work? Use your recovery key",
    wait: (seconds: number) =>
      seconds === 1 ? "Try again in 1 second" : `Try again in ${seconds} seconds`,
  },
  code: {
    copyTitle: "Copy this code",
    copied: "Copied",
    left: (seconds: number) => (seconds === 1 ? "1 second left" : `${seconds} seconds left`),
  },
  list: {
    settings: "Settings",
    lock: "Lock",
    empty: "No accounts yet.",
    emptySpace: "No accounts in this space yet.",
    space: "Space",
    allSpaces: "All spaces",
    add: "Add account",
    search: "Search accounts",
    nothingFound: (query: string) => `Nothing found for “${query}”.`,
    newCode: "New code",
    newCodeLabel: (account: string) => `New code for ${account}`,
    copyCode: "Copy code",
    edit: "Edit",
    editLabel: (account: string) => `Edit ${account}`,
    copyLabel: (account: string) => `Copy the code for ${account}`,
    copyCodeLabel: (account: string) => `Copy code for ${account}`,
    thenNext: (next: string) => `then ${next}`,
  },
  add: {
    title: "Add account",
    back: "Back",
    where: "Open the site's page for setting up 2FA, so that its QR code is visible.",
    scan: "Scan the QR code on this page",
    scanning: "Looking for a QR code…",
    or: "Or copy one of these from the page and paste it here: the picture of the QR code, the secret, or a setup link. The secret is a row of letters and digits, often under “Can't scan it?”.",
    choose: "Choose an account",
    several: "There is more than one QR code. Which one do you want to add?",
    noName: "No name",
    suggested: "Suggested from the open page.",
    pasteField: "Secret or setup link",
    manual: "Enter by hand",
    pictures: "Use picture files, or import from another app",
    next: "Continue",
    issuer: "Site or company",
    space: "Space",
    name: "Account name",
    secret: "Secret",
    advanced: "Advanced",
    hash: "Hash",
    digits: "Digits",
    period: "Seconds per code",
    type: "The code changes",
    types: { totp: "With time", hotp: "When I ask for a new one" },
    counter: "Counter to start with",
    previewTitle: "Check before saving",
    codeNow: "Code now",
    settings: (hash: string, digits: number, seconds: number) =>
      `${hash}, ${digits} digits, ${seconds} s`,
    settingsCounted: (hash: string, digits: number, counter: number) =>
      `${hash}, ${digits} digits, counter ${counter}`,
    counted: "Each code works once",
    checkCounted:
      "After saving, press “New code” and check that the site accepts it before you close its setup page.",
    check: "Check that the site accepts this code before you close its setup page.",
    save: "Save",
    saveAnyway: "Add it anyway",
    openExisting: "Open it",
    duplicate: (account: string, space: string) =>
      `This secret is already in your vault: ${account}, in ${space}.`,
    problems: {
      "web-address":
        "This is the address of a web page. Paste the secret that the page shows, the row of letters and digits near the QR code.",
      export:
        "This export from Google Authenticator can't be read. Part of it may be missing. Nothing was added.",
      "no-page":
        "We can't see this page. Chrome keeps some pages closed to extensions. Copy the QR code or the secret from it instead.",
      "no-code":
        "No QR code found. Make it fully visible or larger, and try again. You can also paste the secret below.",
      "no-code-pasted": "No QR code found in this picture.",
      "not-for-codes": "This QR code is for something else, not for 2FA. Nothing was added.",
      unknown:
        "This is not a secret or a setup link. A secret has only letters and the digits 2 to 7. A setup link starts with otpauth://.",
      type: (value: string) =>
        `This link asks for a type of code we don't support (${value}). Nothing was added.`,
      secret: "The secret has a wrong character, or part of it is missing.",
      hash: (value: string) =>
        `This link asks for a hash we don't support (${value}). Nothing was added.`,
      digits: (value: string) =>
        `This link asks for codes with ${value} digits. We support 6, 7 and 8. Nothing was added.`,
      period: "Use a whole number of seconds, from 1.",
      counter: "Use a whole number for the counter, from 0.",
      other: (value: string) =>
        `This link has a setting we don't support (${value}). Nothing was added.`,
      name: "Enter a site or an account name.",
    },
  },
  fill: {
    fill: "Fill",
    fillCode: "Fill code",
    label: (account: string) => `Fill the code for ${account}`,
    next: (seconds: number) => `Fill next code in ${seconds} s`,
    waiting: (seconds: number) => `Filling in ${seconds} s…`,
    problems: {
      "no-field":
        "No field for a code found. Click into it on the page, then open 2FA Chest again. Or copy the code.",
      "not-kept": "The page changed what was filled in. Check it, or copy the code instead.",
      moved: "The page changed, so nothing was filled. Check its address and try again.",
      closed: "Chrome does not let extensions fill anything on this page. Copy the code instead.",
      "other-frame": (site: string) =>
        `The field seems to be in a part of the page that comes from ${site}. We don't fill there. Copy the code if you trust it.`,
    },
  },
  sites: {
    title: "Allowed sites",
    about: "Codes are filled only on these addresses, and there this account comes first.",
    address: "Address",
    example: "https://shop.example",
    add: "Add",
    addAnyway: "Add anyway",
    remove: "Remove",
    removeLabel: (site: string) => `Remove ${site}`,
    subdomains: "Also on its subdomains",
    unprotected:
      "This address is not encrypted (http). Others on the network could read the code or change the page.",
    invalid: "This is not the address of a website. Copy it from the address bar.",
    tooMany: "This account has as many sites as it can have. Remove one first.",
    resembles: (saved: string) =>
      `Careful, this looks like ${saved}, which you allowed before. Add it only if you are sure that it is a site of its own.`,
    on: (site: string) => `On ${site}`,
    alsoOn: (site: string) => `Also on ${site}`,
    otherAccounts: "Other accounts",
    unknown: (site: string) => `No account for ${site}.`,
    related: (saved: string) => `You allowed ${saved}, which is another address.`,
    imitates: (saved: string) =>
      `This is not ${saved}. Don't type a code here. If it is a different site that you trust, add its address with the pencil of an account.`,
    allowHere: "Allow one here",
    allowNew: (site: string) => `Allow this account on ${site}`,
    allow: {
      title: "Allow on this site",
      which: "Which account belongs to this address?",
      confirm: (account: string) => `Allow ${account} on this address?`,
      trust: "Only allow this if you typed the address yourself or trust the link.",
      allow: "Allow",
    },
    warning: {
      title: (saved: string) => `This is not ${saved}`,
      open: "You are on",
      saved: "You allowed",
      letter: (letter: string, alphabet: string) =>
        `The “${letter}” comes from the ${alphabet} alphabet.`,
      coded: (host: string) => `Its technical name is ${host}.`,
      dontType: "Don't type a code or a password here.",
      close: "Close this page",
      show: "Show my accounts",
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
      keep: "Keep it",
      delete: "Delete",
    },
    deleted: (account: string) => `${account} was deleted.`,
    gone: "This account is no longer in your vault.",
  },
  /** Before some actions, although the vault is open. */
  ask: {
    withPasskey: (name: string) => `Confirm with ${name} that it's you.`,
    field: "Your password now",
    next: "Continue",
    back: "Back",
  },
  rejected: {
    show: "Why was my code rejected?",
    title: (account: string) => `Codes of ${account}`,
    about:
      "Get a code that the site accepts, for example from the app on your phone, and type it here. We compare it with your account. It is not sent or saved.",
    first: "A code that works right now",
    second: "The next code",
    invalid: "A code has 6, 7 or 8 digits.",
    same: "This is the same code. Wait until your other app shows the next one.",
    check: "Check",
    checking: "Trying other settings…",
    right:
      "This code is correct, and your account shows the same one. The site may have refused it because it was used before, or because it came too late. Wait for the next code and try again.",
    nothing:
      "No setting that we know gives this code. The secret is probably different. Set up 2FA again on the site and scan its new QR code. If you mistyped the code, try the next one.",
    disagree:
      "The two codes don't fit together. One may have been mistyped. Start again with a new code.",
    late: "Too much time has passed since the first code. Start again.",
    hash: (site: string, own: string) => `This site uses ${site}. Your account is set to ${own}.`,
    digits: (site: number, own: number) =>
      `This site uses ${site} digits. Your account is set to ${own}.`,
    period: (site: number, own: number) =>
      `This site changes its code every ${site} seconds. Your account is set to ${own}.`,
    text: "This site uses the letters of the secret as they are, instead of decoding them. That is unusual, and a mistake in the site.",
    behind: (time: string) =>
      `This computer's clock is about ${time} behind. Set it to the right time in your system settings, under date and time.`,
    ahead: (time: string) =>
      `This computer's clock is about ${time} ahead. Set it to the right time in your system settings, under date and time.`,
    time: (seconds: number) =>
      seconds < 120 ? `${seconds} seconds` : `${Math.round(seconds / 60)} minutes`,
    unsure: "It looks like this:",
    again: "One code can fit by chance. To be sure, wait for the next one and type it too.",
    fix: "Fix it",
    fixed: "Fixed. Your account now gives the same codes as your other app.",
    restart: "Start again",
    back: "Back to the account",
  },
  secret: {
    show: "Show secret or QR code",
    explanation: "Anyone who sees them can make codes for this account.",
    confirm: "Show",
    title: (account: string) => `Secret of ${account}`,
    scan: "Scan this with another authenticator app, or type the secret there.",
    counted:
      "Use only one of the apps after that. Each code works once, and the apps don't know about each other.",
    picture: "QR code with the secret of this account",
    secret: "Secret",
    copy: "Copy secret",
    copied: "Copied",
    hides: (seconds: number) => `Hidden again in ${seconds} s`,
    hide: "Hide now",
  },
  spaces: {
    title: "Spaces",
    about:
      "Spaces keep accounts apart, such as personal and work. With two or more, you switch between them at the top of the popup. One password opens them all. You can also change the order of the accounts in a space.",
    count: (accounts: number) => (accounts === 1 ? "1 account" : `${accounts} accounts`),
    add: "New space",
    create: "Create space",
    created: (name: string) => `${name} was created.`,
    suggestions: ["Personal", "Work", "Project"],
    name: "Name",
    colour: "Colour",
    /** In the order of the colours in core/spaces.ts. */
    colours: ["Green", "Blue", "Violet", "Pink", "Red", "Orange", "Olive", "Grey"],
    edit: "Edit",
    editLabel: (name: string) => `Edit ${name}`,
    editTitle: "Edit space",
    up: (name: string) => `Move ${name} up`,
    down: (name: string) => `Move ${name} down`,
    order: {
      title: "Order of accounts",
      about: "The popup lists the accounts in this order.",
      pinned: "Pinned accounts always come first.",
      isPinned: "Pinned",
      place: (account: string, place: number, all: number) =>
        `${account} is now ${place} of ${all}`,
      change: "Change the order",
      save: "Save the order",
      saved: "The order was saved.",
      changed: "The accounts changed in another tab. Open this page again to see them.",
    },
    moveTitle: "Move accounts",
    moveTo: "Move to",
    move: "Move",
    moved: (accounts: number, space: string) =>
      accounts === 1
        ? `1 account was moved to ${space}.`
        : `${accounts} accounts were moved to ${space}.`,
    last: "This is your only space, so it can't be deleted.",
    delete: "Delete space",
    confirm: (name: string) => `Delete ${name}?`,
    isEmpty: "It has no accounts.",
    has: (accounts: number) =>
      accounts === 1
        ? "It has 1 account. What should happen to it?"
        : `It has ${accounts} accounts. What should happen to them?`,
    keepAccounts: "Move to this space:",
    dropAccounts: (accounts: number) => (accounts === 1 ? "Delete it too" : "Delete them too"),
    dropWarning: "The sites may still ask for these codes, so first turn off 2FA there.",
    deleted: (name: string) => `${name} was deleted.`,
    problems: {
      empty: "Enter a name.",
      taken: "You already have a space with this name.",
      none: "Tick the accounts that you want to move.",
    },
  },
  backup: {
    title: "Back up your accounts",
    step: (step: number) => `Step ${step} of 3`,
    intro:
      "This saves your accounts to an encrypted file. If this computer breaks or 2FA Chest is removed, that file is the only copy of your codes.",
    space: "What to back up",
    withKey: "My recovery key opens this file too",
    oldKey:
      "Your recovery key was made before there were backups, so it can't open this file. To change that, first make a new key in Settings.",
    empty: "You have no accounts yet, so there is nothing to back up.",
    next: "Continue",
    toSettings: "Go to Settings",
    quantum: {
      title: "Quantum-resistant encryption",
      text: "The file is locked with AES-256 and your passphrase. Quantum computers mainly threaten another kind of encryption, which this file doesn't use. How safe the file is depends on a passphrase that nobody can guess.",
    },
    passphrase: {
      title: "Choose a passphrase for the file",
      intro: "It opens the backup on any computer. Don't use the password of your vault.",
      copy: "Copy",
      useOwn: "Use my own passphrase",
      own: "Your passphrase",
      repeat: "The same passphrase again",
      show: "Show passphrase",
      tooEasy: "This passphrase would be too easy to guess. Add a few unusual words.",
      different: "The two passphrases are not the same.",
    },
    save: {
      title: "Save the file",
      opens:
        "Only this passphrase opens the file. We can't show it again, and nobody can reset it.",
      opensWithKey:
        "Only this passphrase or your recovery key opens the file. We can't show the passphrase again, and nobody can reset it.",
      apart: "Write the passphrase down, and keep it away from the file.",
      stored: "I have stored the passphrase somewhere safe.",
      save: "Save the file",
    },
    check: {
      title: "Check the file",
      unchecked: "Not checked yet",
      intro:
        "Choose the file that you just saved, and enter its passphrase as you stored it. This shows that both will work when you need them.",
      introOld: "Choose a backup file and enter its passphrase. We compare it with your vault.",
      check: "Check",
      later: "Check later",
    },
    file: {
      file: "Backup file",
      passphrase: "Passphrase of the file",
      show: "Show passphrase",
      useKey: "Use my recovery key instead",
      usePassphrase: "Use the passphrase instead",
      opening: "Opening the file…",
      noFile: "Choose the file first.",
      noPassphrase: "Enter the passphrase.",
      problems: {
        "not-a-backup": "This is not a 2FA Chest backup, or it is badly damaged.",
        "newer-backup": "This file was made by a newer version of 2FA Chest.",
        "backup-not-opened":
          "This file could not be opened. Check the passphrase. If it is right, the file is damaged. Your vault was not changed.",
        "wrong-key":
          "This key doesn't open the file. It must be the key that you had when you made the backup. The passphrase may still work. Your vault was not changed.",
      },
    },
    result: {
      good: "Backup checked",
      different: "This backup differs from your vault",
      count: (matching: number, total: number) =>
        total === 1
          ? matching === 1
            ? "Your account matches."
            : "Your account doesn't match."
          : `${matching} of ${total} accounts match.`,
      goodText:
        "Now copy the file to a place outside this computer, such as a USB stick. Keep the passphrase somewhere else.",
      differentText:
        "The file opens, but accounts were added, changed or deleted since. Make a new backup, so that nothing is missing.",
      again: "Make a new backup",
    },
    missing: (accounts: number) =>
      accounts === 1
        ? "1 account is not in a checked backup."
        : `${accounts} accounts are not in a checked backup.`,
    settings: {
      title: "Backup",
      never:
        "You have no checked backup. If this computer breaks or 2FA Chest is removed, your codes are gone.",
      checked: (when: string) => `You last checked a backup on ${when}.`,
      make: "Back up",
      check: "Check a file",
      restore: "Restore",
    },
    reminder: { make: "Back up", hide: "Hide this reminder" },
  },
  restore: {
    title: "Restore from a backup",
    intro:
      "Choose a backup file and enter its passphrase. Nothing changes before you have seen what is in it.",
    open: "Open the file",
    again: "Your vault changed or was locked, so nothing was restored. Open the file again.",
    preview: {
      title: "What is in this backup",
      madeOn: (when: string) => `Made on ${when}.`,
      space: (name: string) => `It has only the space ${name}. Your other spaces stay as they are.`,
      added: (accounts: number) => `New: ${accounts}`,
      addedText: "These are not in your vault. They will be added.",
      changed: (accounts: number) => `Changed: ${accounts}`,
      changedText: "These differ from your vault. Choose which version to keep.",
      same: (accounts: number) => `The same: ${accounts}`,
      sameText: "These are in your vault already and stay as they are.",
      mine: "In your vault",
      saved: "In the backup",
      otherSecret: "a different secret",
      settings: (hash: string, digits: number, seconds: number | undefined) =>
        `${hash}, ${digits} digits${seconds === undefined ? "" : `, ${seconds} s`}`,
      noName: "No name",
      merge: "Merge",
      restore: "Restore",
      cancel: "Cancel",
      replace: "Replace everything",
      replaceSpace: "Replace this space",
    },
    confirm: {
      title: "Replace what is in your vault?",
      titleSpace: (name: string) => `Replace the space ${name}?`,
      text: "Your vault will be just as it was in the backup. Changes made since then are lost.",
      textSpace:
        "The space will be just as it was in the backup. Changes made since then are lost.",
      lost: (accounts: number) =>
        accounts === 1
          ? "This account will be deleted:"
          : `These ${accounts} accounts will be deleted:`,
      keep: "Keep my vault",
      confirm: "Replace",
    },
    done: {
      title: "Restored",
      merged: (added: number, changed: number) =>
        [
          added === 0 ? "" : added === 1 ? "1 account was added." : `${added} accounts were added.`,
          changed === 0
            ? ""
            : changed === 1
              ? "1 account was taken from the backup."
              : `${changed} accounts were taken from the backup.`,
        ]
          .filter(Boolean)
          .join(" ") || "Your vault had everything already.",
      replaced: "Your accounts are now as they were in the backup.",
      counted:
        "If a site rejects a code that you ask for with “New code”, ask for another one. Codes may have been used since the backup was made.",
      keep: "Keep the file and its passphrase. You can use them again.",
    },
  },
  import: {
    title: "Import accounts",
    about: "Choose pictures of QR codes. You can choose several at once, and add more after that.",
    google: {
      title: "From Google Authenticator",
      text: "In its menu, choose “Transfer accounts” and then “Export accounts”. It shows one or more QR codes. Take a picture of each one, and bring the pictures to this computer. If the app forbids screenshots, use the camera of another device.",
    },
    danger: "Delete the pictures afterwards.",
    dangerText:
      " Anyone who has them can make your codes. Also look in your photo app's trash and in online copies of your photos.",
    choose: "Choose pictures",
    paste: "Or paste a picture or a link here",
    read: "Add",
    reading: "Reading the pictures…",
    found: (accounts: number) =>
      accounts === 1 ? "1 account found" : `${accounts} accounts found`,
    parts: (have: number, size: number) => `${have} of ${size} QR codes of this export read.`,
    missing: (numbers: number[]) =>
      numbers.length === 1
        ? `Number ${numbers[0]} is missing.`
        : `Numbers ${numbers.slice(0, -1).join(", ")} and ${numbers.at(-1)} are missing.`,
    duplicate: (account: string) => `Already in your vault: ${account}`,
    refused: "These can't be imported:",
    /** By kind of problem. Any other gets the text of the "Add account" form. */
    reasons: {
      hash: (value: string) => `its codes use ${value}, which we don't support.`,
      type: () => "its type of code is not known to us.",
      digits: () => "the length of its codes is not known to us.",
      secret: () => "it has no secret that we can read.",
    } as Partial<Record<string, (value: string) => string>>,
    counted: "one code at a time",
    space: "Put them in",
    save: (accounts: number) =>
      accounts === 1 ? "Import 1 account" : `Import ${accounts} accounts`,
    noCode: (file: string) => `No QR code found in ${file}. Try a sharper or larger picture.`,
    unreadable: (file: string) => `${file} is not a picture that we can read.`,
    notForCodes: (file: string) => `The QR code in ${file} is for something else, not for 2FA.`,
    pasted: "the pasted picture",
    done: {
      title: "Imported",
      added: (accounts: number) =>
        accounts === 1 ? "1 account was added." : `${accounts} accounts were added.`,
      check:
        "Compare a few codes with your old app before you delete anything there. Both should show the same code at the same time.",
      more: "Import more",
    },
  },
  workbench: {
    title: "Workbench",
    text: "Tools for testing 2FA logins. You can give each account an environment, such as staging, and a role, such as buyer, and filter the list by them. The flask beside an account opens tests of how its login handles old, early and reused codes.",
    on: "Use Workbench",
    turnedOn: "Workbench is on. Open an account with the pencil to give it labels.",
    turnedOff: "Workbench is off. Your labels are kept, and return when you turn it on again.",
    labels: "Labels",
    environment: "Environment",
    role: "Role",
    suggested: {
      environment: ["Production", "Staging", "Test", "Development"],
      role: ["Admin", "User", "Buyer", "Guest"],
    },
    all: { environment: "Any environment", role: "Any role" },
    nothing: "No account here has these labels.",
  },
  history: {
    title: "Usage history",
    settings: "A list of when and on which site you used your codes, if you want one.",
    open: "Open the usage history",
    off: "2FA Chest can keep a list of when and on which site you filled or copied a code. The list is encrypted with your vault and stays on this computer. It never contains a code. Nothing is recorded in Incognito windows.",
    on: (days: number, most: number) =>
      `Entries are kept for ${days} days, and at most the last ${most}. They say that a code was filled or copied, not that you logged in, because 2FA Chest can't see that. You can note it yourself.`,
    none: "Nothing yet. Fill or copy a code, and it appears here.",
    turnOn: "Turn it on",
    turnedOn: "The usage history is on.",
    turnOff: "Turn it off",
    turnedOff: "The usage history is off. What was recorded stays until you clear it.",
    clear: "Clear the history",
    cleared: "The history was cleared.",
    clearing: {
      title: "Clear the usage history?",
      text: "All entries go at once. This can't be undone.",
      keep: "Keep it",
    },
    export: "Export as CSV",
    exporting: {
      title: (count: number) => (count === 1 ? "Export 1 entry?" : `Export ${count} entries?`),
      text: "Anyone can read this file, and it names your accounts and sites. It contains no codes.",
      cancel: "Cancel",
      save: "Save the file",
    },
    space: "Space",
    allSpaces: "All spaces",
    account: "Account",
    allAccounts: "All accounts",
    site: "Site",
    allSites: "All sites",
    since: "Time",
    anyTime: "Any time",
    lastDay: "Last 24 hours",
    lastDays: (days: number) => `Last ${days} days`,
    count: (shown: number, all: number) =>
      shown === all ? `Entries: ${all}` : `Entries: ${shown} of ${all}`,
    filled: (site: string) => `Filled on ${site}`,
    copied: (site: string) => `Copied while on ${site}`,
    test: (title: string) => `Test: ${title}`,
    nowhere: "Copied",
    outcomeLabel: (account: string, time: string) => `What happened with ${account} at ${time}`,
    outcomes: { none: "Not noted", "signed-in": "Signed in", rejected: "Rejected" },
  },
  report: {
    title: "Test report",
    none: "There are no results yet, or they were forgotten when 2FA Chest locked. Open the code tests from the flask beside an account in Workbench.",
    of: (account: string) =>
      `Results for ${account}. They are gone when 2FA Chest locks, so save the report first.`,
    observed: "As observed by the tester. 2FA Chest can't see what a server does.",
    columns: { test: "Test", time: "Time", expected: "Expected", observed: "Observed" },
    answers: {
      accepted: "Accepted",
      rejected: "Rejected",
      skipped: "Skipped",
      inconclusive: "Inconclusive",
      "not tested": "Not tested",
    },
    noted: (note: string) => `Note: ${note}`,
    withNotes: "Include my notes",
    notesWarning:
      "Read your notes above before you send the report. They go into the file as you wrote them, with any names, addresses or codes in them.",
    leftOut:
      "Apart from your notes, the file never contains the secret, a code, the name of the account or space, or the site's address. Times are in UTC.",
    asText: "Save as text",
    asJson: "Save as JSON",
  },
  tests: {
    title: "Code tests",
    test: "Test this login",
    testLabel: (account: string) => `Test the login of ${account}`,
    about:
      "Use these codes only on a login that you are allowed to test, with a test account. Go from top to bottom, because many servers refuse older codes after a newer one. The results are gone when 2FA Chest locks.",
    notRun: "Not tested yet",
    report: "Report",
    restart: "Start all over",
    reusable: (seconds: number) => `Possible for ${seconds} s`,
    reuseNeeds: "Needs a code that was accepted just now",
    noReuse:
      "The accepted code has expired, so using it again would prove nothing. Do the test “Current” again, and then this one right after it.",
    testCode: "Test code",
    age: {
      current: (seconds: number) => `Current for ${seconds} s more`,
      last: (seconds: number) => `Changes in ${seconds} s`,
      early: (seconds: number) => `Becomes current in ${seconds} s`,
      expired: (seconds: number) => `Expired ${seconds} s ago`,
    },
    comesIn: (seconds: number) =>
      seconds < 100
        ? `The right moment comes in ${seconds} s`
        : `The right moment comes in ${Math.ceil(seconds / 60)} minutes`,
    fill: "Fill test code",
    copy: "Copy",
    renew: "New test code",
    over: "This code no longer fits the test.",
    noSite: "To fill the code, open the login page and allow it for this account.",
    whatDid: "What did the server do?",
    answers: { accepted: "Accepted", rejected: "Rejected", skipped: "Skip" },
    sentBefore: (time: string) => `Did you send the form before ${time}?`,
    yes: "Yes",
    no: "No, or not sure",
    note: "Note",
    next: (title: string) => `Next: ${title}`,
    all: "All tests",
    outcome: ({ observed, verdict }: Outcome) => {
      const names = {
        accepted: "Accepted",
        rejected: "Rejected",
        inconclusive: "Inconclusive",
        skipped: "Skipped",
      };
      const verdicts = { expected: ", as expected", look: ", worth a closer look" };
      return names[observed] + (verdicts[verdict as "expected"] ?? "");
    },
    explained: ({ observed, verdict, because }: Outcome): string => {
      if (because === "late")
        return "Inconclusive: when you sent it, the code was no longer the right one for this test.";
      if (because === "later-code")
        return "Inconclusive: the server had accepted a later code, and may refuse this one only for that reason.";
      if (observed === "skipped") return "Skipped.";
      if (verdict === "expected") return "As expected.";
      if (verdict === "policy") return "Noted. Servers may differ here.";
      return "Not what the standard asks for. Servers differ, so look closer before you call it a mistake.";
    },
    cases: {
      "just-expired": {
        title: "Just expired",
        expected: "Either is fine. The standard recommends accepting at most one step of delay.",
      },
      expired: {
        title: "Expired",
        expected: "Should be rejected. The code is two steps old, or older.",
      },
      early: {
        title: "Early",
        expected: "Depends on how much clock difference the server allows.",
      },
      "far-future": {
        title: "Far future",
        expected: "Should be rejected. No clock is that wrong.",
      },
      current: { title: "Current", expected: "Should be accepted." },
      reused: {
        title: "Reused",
        expected: "Should be rejected, because each code may work only once.",
        how: "Log out, and log in with it again.",
      },
      "leading-zero": {
        title: "Leading zero",
        expected: "Should be accepted. Some servers lose a zero at the start.",
      },
      "last-second": {
        title: "Last second",
        expected: "Should be accepted, thanks to the one step of delay.",
        how: "Keep 2FA Chest open until it fills the code, then send the form at once.",
      },
    } satisfies Record<CaseName, { title: string; expected: string; how?: string }>,
  },
  undo: {
    title: "Earlier versions",
    about:
      "2FA Chest keeps your last ten changes. You can go back to how your vault was before one of them. All later changes are undone too, and going back can itself be undone.",
    none: "There is nothing to undo.",
    actions: {
      create: () => "Vault created",
      "add-account": (subject: string) => `Added ${subject}`,
      "edit-account": (subject: string) => `Changed ${subject}`,
      "delete-account": (subject: string) => `Deleted ${subject}`,
      "move-accounts": (subject: string) => `Moved accounts to ${subject}`,
      "order-accounts": (subject: string) => `Changed the order of accounts in ${subject}`,
      "add-space": (subject: string) => `Created the space ${subject}`,
      "edit-space": (subject: string) => `Changed the space ${subject}`,
      "order-space": (subject: string) => `Moved the space ${subject}`,
      "delete-space": (subject: string) => `Deleted the space ${subject}`,
      restore: () => "Restored a backup",
      import: (subject: string) =>
        subject === "1" ? "Imported 1 account" : `Imported ${subject} accounts`,
      undo: (subject: string) => `Went back to ${subject}`,
    },
    back: "Go back to before this",
    backLabel: (change: string) => `Go back to before this: ${change}`,
    done: "Your vault is as it was before.",
    changed: "Your vault was changed since. Look at the list again.",
    deletedTitle: "Deleted accounts",
    deletedText:
      "These are still in earlier versions, so you can get them back. They go after ten more changes, or when you remove them for good.",
    remove: "Remove for good",
    removeLabel: (account: string) => `Remove ${account} for good`,
    confirm: {
      title: (account: string) => `Remove ${account} for good?`,
      text: "It is removed from all earlier versions, and going back won't bring it back. Only its name may stay in the list of changes for a while. Your backup files are not changed.",
      keep: "Keep it",
    },
    removed: (account: string) => `${account} was removed for good.`,
    now: "Undo",
    undone: "Undone. Your vault is as it was before.",
    see: "See earlier versions",
  },
  settings: {
    title: "Settings",
    spaces: "Manage spaces",
    import: "Bring in accounts from Google Authenticator, or from pictures of QR codes.",
    locking: "Locking",
    autoLock: "Lock after this time without use",
    minutes: (minutes: number) => (minutes === 1 ? "1 minute" : `${minutes} minutes`),
    always: "Always locks when your screen locks, and when you close the last Chrome window.",
    danger:
      "While 2FA Chest is unlocked, anyone at this computer can see and copy your codes, also if you have a password. Choose a short time, and lock it when you leave.",
    open: {
      title: "No lock",
      text: "2FA Chest has no lock, so anyone who gets into this computer can take your codes. Add a password or turn on a passkey to protect them.",
    },
    saved: "Saved.",
    look: {
      title: "Look",
      field: "Light or dark",
      choices: { system: "Same as the computer", light: "Light", dark: "Dark" },
    },
    about: {
      title: "About 2FA Chest",
      version: (version: string) => `Version ${version}`,
      source: "Source code",
      licence: "Licence (MIT)",
      notices: "Included code and its licences",
      security: "Report a security problem",
      contact: "Write to us",
      securityText:
        "Found a security problem? Please report it privately, and never send real codes, secrets or vault files.",
    },
    clipboard: {
      title: "Copied codes",
      on: "Clear the clipboard 30 seconds after I copy a code",
      text: "This also removes anything else that you copied in the meantime. A program that keeps a clipboard history may still have the code. Chrome asks for a permission first.",
      turnedOn: "The clipboard is cleared 30 seconds after you copy a code.",
      turnedOff: "Copied codes stay in the clipboard.",
      refused: "Without the permission, the clipboard can't be cleared.",
    },
    later: {
      title: "Lock later",
      text: "With more time, someone else at your computer is more likely to find your vault open.",
      confirm: (time: string) => `Lock after ${time}`,
    },
    password: {
      title: "Password",
      text: "It opens your vault on this computer.",
      change: "Change password",
      final: "Save your new password",
      effect: "From now on, only the new password works. Your accounts stay as they are.",
      keepsKey: "Your recovery key stays the same.",
      confirm: "Change password",
      done: "Your password was changed.",
      none: "You have no password.",
      noneWithPasskey: (name: string) =>
        `You have no password. You unlock with ${name}, or with your recovery key if that stops working.`,
      add: "Add a password",
      addConfirm: "Add this password",
      addEffect: "From now on, this password opens your vault. Your accounts stay as they are.",
      added: "Your vault now has a password.",
      remove: "Remove password",
      removeText: (name: string) =>
        `From then on, only ${name} opens your vault, or your recovery key if ${name} stops working. If you lose both, nobody can recover your codes.`,
      removed: "Your password was removed.",
      opened: "2FA Chest has no lock now.",
    },
    key: {
      title: "Recovery key",
      hasOnlyPasskey:
        "You have a recovery key. It is the only way back if your passkey stops working, so it can't be turned off.",
      has: "You have a recovery key. It lets you choose a new password if you forget yours.",
      none: "You have no recovery key. If you forget your password, nobody can recover your codes.",
      make: "Make a recovery key",
      replace: "Make a new key",
      replaces: "Your old recovery key stops working when you save this one.",
      save: "Save this key",
      made: "Your new recovery key works from now on. If you had an old one, destroy it.",
      off: "Turn it off",
      offTitle: "Turn off the recovery key",
      offText:
        "Your key stops working. If you then forget your password, nobody can recover your codes.",
      offDone: "Your recovery key was turned off.",
    },
    interrupted:
      "2FA Chest was locked before you finished, so nothing was changed. If you wrote down a new recovery key, destroy it, because it doesn't work.",
  },
  passkey: {
    touchId: "Touch ID",
    windowsHello: "Windows Hello",
    other: "your passkey",
    /** The name of the passkey in the system's list of passwords. */
    accountName: "2FA Chest vault",
    pageTitle: "Unlock 2FA Chest",
    unlockWith: (name: string) => `Unlock with ${name}`,
    waiting: "Waiting for your computer…",
    notDone: "That didn't unlock it. You can try again or use your password.",
    notDoneAlone: "That didn't unlock it. You can try again.",
    notConfirmed: "That wasn't confirmed, so nothing was changed. You can try again.",
    due: "Please use your password this time. We ask every two weeks, so you don't forget it.",
    unlockedTitle: "Unlocked",
    unlocked: "2FA Chest opens now.",
    beta: "Beta: we have not tested this on Windows. Please report problems.",
    about: (name: string) =>
      `Unlock with ${name} instead of typing your password. Your password always keeps working.`,
    aboutAlone: (name: string) => `Lock your codes and open them with ${name}.`,
    isOnAlone: (name: string) => `You unlock with ${name}.`,
    isOn: (name: string) => `You can unlock with ${name}. Your password works too.`,
    turnOn: (name: string) => `Turn on ${name}`,
    turnOff: "Turn it off",
    make: {
      title: "Make a passkey",
      steps:
        "Your computer now asks two or three times: first to save a passkey for 2FA Chest, and then to use it, so that we know it works.",
      synced:
        "The passkey may be copied to your other devices through your Apple, Google or Microsoft account. Someone who gets into that account and also has a copy of your vault could open it.",
      start: "Make the passkey",
      again: "Try again",
    },
    problems: {
      "not-done": "No passkey was made or used. Nothing was changed.",
      "no-secret":
        "This passkey can't open your vault. Try again and save it in another place, such as iCloud Keychain or Google Password Manager. You can delete the one you just made in your passwords.",
    },
    on: (name: string) => `You can now unlock with ${name}.`,
    offTitle: (name: string) => `Turn off ${name}`,
    offText:
      "From then on, only your password opens the vault. The passkey itself stays on your computer. You can delete it where your passwords are saved, under “2FA Chest”.",
    offDone: "Only your password unlocks 2FA Chest now.",
  },
  damaged: {
    title: "Your vault could not be read",
    text: "Nothing was changed or deleted. Don't remove 2FA Chest from Chrome, because that would delete the stored data.",
    options: "See what you can do",
    earlier: {
      title: "Go back to an earlier version",
      text: "2FA Chest keeps your last ten changes. It looks for the newest version that can still be read. What you changed after that is lost.",
      go: "Go back",
      looking: "Looking…",
      none: "No version of your vault can be read.",
      done: "Your vault is open again",
      doneText:
        "It is an earlier version, so your last change or changes may be missing. Look through your accounts, and then make a new backup.",
      notNeeded: "Your vault can be read after all. Nothing was changed.",
    },
  },
  startAgain: {
    title: "Start again",
    offer:
      "You can delete this vault and start with a new one. If you have a backup file, you can restore your accounts right after that.",
    next: "Start again…",
    warning: "This deletes the vault on this computer for good.",
    text: "All accounts, earlier versions and the usage history go with it. This can't be undone, not even by us.",
    backup:
      "Do you have a backup file? Find the file and its passphrase or recovery key first. You can restore it at the end of setup.",
    noBackup:
      "Without a backup, you need another way into each site, such as its recovery codes, and have to set up 2FA there again.",
    word: "DELETE",
    field: (word: string) => `Type ${word} to confirm`,
    mistyped: (word: string) => `Type the word ${word} in capital letters.`,
    confirm: "Delete the vault",
    back: "Back",
    open: "Your vault is open, so nothing was deleted.",
  },
  errors: {
    "not-saved": "Not saved. Your computer may have no space left.",
    other: "Something went wrong. Nothing was changed.",
  },
};
