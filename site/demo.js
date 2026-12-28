/**
 * The demo at the top of the page. It imitates the popup with an invented account. Its codes are
 * real ones, made from an invented secret, so that they change when real ones do.
 */
const PERIOD = 30;
const SECRET = new TextEncoder().encode("invented demo secret");
const REAL = "https://bank.example";
/** With a Cyrillic letter in place of the first "a". */
const FAKE = "https://b\u0430nk.example";
const HINT = "Click the code to copy it instead.";

const get = (id) => document.getElementById(id);
const boxes = [...get("boxes").children];
let code = "636325";
let isFilled = false;

async function codeAt(step) {
  const key = await crypto.subtle.importKey("raw", SECRET, { name: "HMAC", hash: "SHA-1" }, false, [
    "sign",
  ]);
  const counter = new DataView(new ArrayBuffer(8));
  counter.setBigUint64(0, BigInt(step));
  const hash = new DataView(await crypto.subtle.sign("HMAC", key, counter));
  const number = hash.getUint32(hash.getUint8(19) & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

let shownStep = 0;
async function tick() {
  const now = Date.now() / 1000;
  const step = Math.floor(now / PERIOD);
  const left = PERIOD - (now % PERIOD);
  get("left").textContent = String(Math.ceil(left));
  get("arc").style.strokeDasharray = `${left / PERIOD} 1`;
  if (step === shownStep) return;
  shownStep = step;
  code = await codeAt(step);
  get("copy").textContent = `${code.slice(0, 3)} ${code.slice(3)}`;
  get("copied").textContent = HINT;
}

/** The popup shows one view at a time. `null` closes it. */
function show(view) {
  get("popup").hidden = view === null;
  for (const each of get("popup").children) each.hidden = each.dataset.view !== view;
}

function empty() {
  isFilled = false;
  for (const box of boxes) box.textContent = "";
  get("told").textContent = "";
  get("again").hidden = true;
}

function visit(page) {
  for (const tab of document.querySelectorAll("[data-page]")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.page === page));
  }
  get("address").textContent = page === "fake" ? FAKE : REAL;
  empty();
  show(page === "fake" ? "fake" : "code");
}

async function fill() {
  isFilled = true;
  const digits = [...code];
  show(null);
  const pause = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 60;
  for (const [index, box] of boxes.entries()) {
    if (!isFilled) return;
    box.textContent = digits[index];
    await new Promise((done) => setTimeout(done, pause));
  }
  if (!isFilled) return;
  get("told").textContent = "Filled. Pressing “Log in” is left to you.";
  get("again").hidden = false;
  get("again").focus({ preventScroll: true });
}

async function copy() {
  try {
    await navigator.clipboard.writeText(code);
    get("copied").textContent = "Copied";
  } catch {
    get("copied").textContent = "Your browser did not allow copying.";
  }
}

function on(id, act, focusOn) {
  get(id).addEventListener("click", async () => {
    await act();
    if (focusOn) get(focusOn).focus({ preventScroll: true });
  });
}

for (const tab of document.querySelectorAll("[data-page]")) {
  tab.addEventListener("click", () => visit(tab.dataset.page));
}
on("fill", fill);
on("copy", copy);
on("lock", () => show("locked"), "unlock");
on("unlock", () => show("code"), "fill");
on("close", () => visit("bank"), "fill");
on("again", () => visit("bank"), "fill");

tick();
setInterval(tick, 250);
