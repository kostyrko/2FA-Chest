/**
 * A small login page with 2FA for trying out 2FA Chest. It runs only on this computer, keeps
 * everything in memory, and its mistakes can be switched on one by one.
 *
 * It calculates codes on its own instead of using the extension's code, so that a mistake there
 * is noticed.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { encodeQR } from "qr";

const HASHES = ["SHA-1", "SHA-256", "SHA-512"];
const LENGTHS = [6, 7, 8];
const PERIODS = [15, 30, 60, 90];

/** Each mistake with its name on the page. A correct server has none of them. */
export const FAULTS = {
  reuse: "Accepts the same code twice",
  old: "Accepts codes that are up to 5 minutes old",
  early: "Accepts codes up to 5 minutes before their time",
  zero: "Rejects codes that start with 0",
  hash: "The QR code says SHA-1, but the server uses SHA-256",
  text: "Uses the letters of the secret without decoding them",
  slow: "The server's clock is 2 minutes behind",
};

const CORRECT = { hash: "SHA-1", digits: 6, periodSeconds: 30, boxes: false, faults: [] };

function encodeBase32(bytes) {
  const bits = [...bytes].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return (bits.match(/.{1,5}/g) ?? [])
    .map((five) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"[Number.parseInt(five.padEnd(5, "0"), 2)])
    .join("");
}

function codeAt(key, hash, digits, step) {
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(step));
  const mac = createHmac(hash.replace("-", ""), key).update(message).digest();
  const number = mac.readUInt32BE(mac[mac.length - 1] & 15) & 0x7fffffff;
  return String(number % 10 ** digits).padStart(digits, "0");
}

/** The login without its pages. */
export class TestLogin {
  #now;
  #secret = randomBytes(20);
  #lastStep = Number.NEGATIVE_INFINITY;
  options = structuredClone(CORRECT);
  /** What happened so far, newest first. */
  attempts = [];

  constructor(now = Date.now) {
    this.#now = now;
  }

  get secret() {
    return encodeBase32(this.#secret);
  }

  /** What the QR code holds. With a mistake switched on, it may not be what the server does. */
  get link() {
    const { hash, digits, periodSeconds } = this.options;
    const said = this.#has("hash") ? "SHA-1" : hash;
    const settings = [
      `secret=${this.secret}`,
      "issuer=Test%20login",
      `algorithm=${said.replace("-", "")}`,
      `digits=${digits}`,
      `period=${periodSeconds}`,
    ];
    return `otpauth://totp/Test%20login:tester?${settings.join("&")}`;
  }

  #has(fault) {
    return this.options.faults.includes(fault);
  }

  renewSecret() {
    this.#secret = randomBytes(20);
    this.#lastStep = Number.NEGATIVE_INFINITY;
    this.attempts = [];
  }

  /** Takes over only what makes sense. Anything else stays correct. */
  setOptions({ hash, digits, periodSeconds, boxes, faults = [] }) {
    const known = (values, value, usual) => (values.includes(value) ? value : usual);
    this.options = {
      hash: known(HASHES, hash, CORRECT.hash),
      digits: known(LENGTHS, digits, CORRECT.digits),
      periodSeconds: known(PERIODS, periodSeconds, CORRECT.periodSeconds),
      boxes: boxes === true,
      faults: Object.keys(FAULTS).filter((fault) => faults.includes(fault)),
    };
    // Steps of another length can't be compared with this one.
    this.#lastStep = Number.NEGATIVE_INFINITY;
  }

  /** How the server works out a code, with the mistakes that are switched on. */
  #settings() {
    const { digits, periodSeconds } = this.options;
    const hash = this.#has("hash") ? "SHA-256" : this.options.hash;
    const key = this.#has("text") ? Buffer.from(this.secret) : this.#secret;
    const seconds = this.#now() / 1000 - (this.#has("slow") ? 120 : 0);
    return { digits, periodSeconds, hash, key, now: Math.floor(seconds / periodSeconds) };
  }

  /** What another app would show that gets everything right. */
  get workingCode() {
    const { key, hash, digits, now } = this.#settings();
    return codeAt(key, hash, digits, now);
  }

  /** Checks a code and says why, which a real site would not do. */
  check(typed) {
    const result = this.#judge(typed);
    const at = new Date(this.#now());
    this.attempts = [{ at, code: typed.slice(0, 20), ...result }, ...this.attempts].slice(0, 10);
    return result;
  }

  #judge(typed) {
    const { digits, periodSeconds, hash, key, now } = this.#settings();
    const refused = (reason) => ({ accepted: false, reason });
    if (!/^[0-9]+$/.test(typed)) return refused("A code has only digits.");
    if (typed.length !== digits) return refused(`A code has ${digits} digits here.`);
    if (this.#has("zero") && typed.startsWith("0")) {
      return refused("Mistake switched on: codes that start with 0 are rejected.");
    }
    // RFC 6238 recommends to accept at most one step of delay.
    const back = this.#has("old") ? Math.ceil(300 / periodSeconds) : 1;
    const ahead = this.#has("early") ? Math.ceil(300 / periodSeconds) : 0;
    // The usual ones first, then those further away, to name the reason that fits best.
    const furthest = Math.ceil(900 / periodSeconds);
    const offsets = Array.from({ length: 2 * furthest + 1 }, (_, index) => index - furthest);
    offsets.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    const offset = offsets.find((each) =>
      timingSafeEqual(Buffer.from(codeAt(key, hash, digits, now + each)), Buffer.from(typed)),
    );
    if (offset === undefined) return refused("This is not a code for this secret and time.");
    const age = Math.abs(offset) === 1 ? "one step" : `${Math.abs(offset)} steps`;
    if (offset < -back) return refused(`This code is ${age} too old.`);
    if (offset > ahead) return refused(`This code comes ${age} too early.`);
    const step = now + offset;
    if (!this.#has("reuse") && step <= this.#lastStep) {
      return refused("This code, or a later one, was used already.");
    }
    this.#lastStep = Math.max(this.#lastStep, step);
    const when = offset === 0 ? "of now" : offset < 0 ? `${age} old` : `${age} early`;
    return { accepted: true, reason: `The code is ${when}.` };
  }
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

const STYLE = `
  :root { color-scheme: light dark; font: 16px/1.5 system-ui, sans-serif; }
  body { max-width: 960px; margin: 32px auto; padding: 0 20px; }
  main { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 40px; }
  label { display: block; margin: 8px 0; }
  input, select, button { font: inherit; padding: 6px 10px; }
  input[type="checkbox"] { margin-right: 8px; }
  #code { width: 12ch; font-size: 24px; }
  .box { width: 2.2ch; padding: 6px 4px; font-size: 24px; text-align: center; }
  svg { display: block; width: 220px; background: #fff; }
  code { overflow-wrap: anywhere; }
  .yes { color: light-dark(#14684a, #74d3ab); } .no { color: light-dark(#b3261e, #ff8a80); }
`;

/** Moves on to the next box, and spreads a pasted code over all of them. */
const BOXES = `
  const boxes = [...document.querySelectorAll(".box")];
  for (const [at, box] of boxes.entries()) {
    box.addEventListener("input", () => { if (box.value) boxes[at + 1]?.focus(); });
    box.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && !box.value) boxes[at - 1]?.focus();
    });
    box.addEventListener("paste", (event) => {
      event.preventDefault();
      const digits = event.clipboardData.getData("text").replace(/\\D/g, "");
      boxes.forEach((each, index) => { each.value = digits[index] ?? ""; });
    });
  }
`;

function page(login) {
  const { options, attempts } = login;
  const choices = (name, values, unit = "") =>
    `<select name="${name}">${values
      .map((value) => {
        const selected = options[name] === value ? " selected" : "";
        return `<option value="${value}"${selected}>${value}${unit}</option>`;
      })
      .join("")}</select>`;
  const boxes = Array.from(
    { length: options.digits },
    (_, index) =>
      `<input class="box" name="code" inputmode="numeric" maxlength="1" aria-label="Digit ${index + 1}"${index === 0 ? ' autocomplete="one-time-code" autofocus' : ' autocomplete="off"'}>`,
  ).join(" ");
  const single =
    '<label for="code">Verification code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" autofocus>';
  const [last] = attempts;
  const said = (attempt) =>
    `<strong class="${attempt.accepted ? "yes" : "no"}">${attempt.accepted ? "Accepted" : "Rejected"}</strong>`;
  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>Test login</title>
<style>${STYLE}</style>
<h1>Test login</h1>
<p>A login page for trying out 2FA Chest. It runs only on this computer and forgets everything when you stop it.</p>
<main>
<section>
<h2>1. Set up 2FA</h2>
${encodeQR(login.link, "svg", { border: 4 })}
<p>Or enter this secret by hand:<br><code id="secret">${login.secret}</code></p>
<form method="post" action="/secret"><button>Make a new secret</button></form>
</section>
<section>
<h2>2. Log in</h2>
<form method="post" action="/login" autocomplete="off">
${options.boxes ? `<p>Verification code</p><p>${boxes}</p>` : single}
<button>Log in</button>
</form>
<details><summary>Show a code that works right now</summary>
<p><code>${login.workingCode}</code> when this page was loaded. Use it to try “Why was my code rejected?” in 2FA Chest.</p>
</details>
<div role="status">${last ? `<p id="result">${said(last)}. ${escapeHtml(last.reason)}</p>` : ""}</div>
${
  attempts.length > 1
    ? `<h3>Before that</h3><ul>${attempts
        .slice(1)
        .map(
          (each) =>
            `<li>${each.at.toLocaleTimeString("en-GB")} <code>${escapeHtml(each.code)}</code> ${said(each)}. ${escapeHtml(each.reason)}</li>`,
        )
        .join("")}</ul>`
    : ""
}
</section>
<section>
<h2>What the server does</h2>
<form method="post" action="/options">
<label>Hash ${choices("hash", HASHES)}</label>
<label>Digits ${choices("digits", LENGTHS)}</label>
<label>New code every ${choices("periodSeconds", PERIODS, " seconds")}</label>
<label><input type="checkbox" name="boxes"${options.boxes ? " checked" : ""}>One box for each digit</label>
<h3>Mistakes</h3>
${Object.entries(FAULTS)
  .map(
    ([fault, name]) =>
      `<label><input type="checkbox" name="faults" value="${fault}"${options.faults.includes(fault) ? " checked" : ""}>${name}</label>`,
  )
  .join("\n")}
<button>Use these</button>
</form>
<p>After a change of the hash, digits or time, scan the QR code again.</p>
</section>
</main>
${options.boxes ? `<script>${BOXES}</script>` : ""}
</html>`;
}

async function readForm(request) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10_000) throw new Error("Too long");
  }
  return new URLSearchParams(body);
}

/** Serves the pages of one login. */
export function serveTestLogin(login = new TestLogin()) {
  return createServer(async (request, response) => {
    const headers = {
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'",
      "cache-control": "no-store",
    };
    const answer = (status, body, more = {}) =>
      response.writeHead(status, { ...headers, ...more }).end(body);
    try {
      if (request.method === "GET" && request.url === "/") {
        return answer(200, page(login), { "content-type": "text/html; charset=utf-8" });
      }
      // Other sites that are open in the browser must not be able to change anything here.
      const site = request.headers["sec-fetch-site"];
      if (request.method !== "POST" || (site && site !== "same-origin")) return answer(404, "");
      const form = await readForm(request);
      if (request.url === "/login") login.check(form.getAll("code").join("").replace(/\s/g, ""));
      else if (request.url === "/secret") login.renewSecret();
      else if (request.url === "/options") {
        login.setOptions({
          hash: form.get("hash"),
          digits: Number(form.get("digits")),
          periodSeconds: Number(form.get("periodSeconds")),
          boxes: form.has("boxes"),
          faults: form.getAll("faults"),
        });
      } else return answer(404, "");
      return answer(303, "", { location: "/" });
    } catch {
      return answer(400, "");
    }
  });
}
