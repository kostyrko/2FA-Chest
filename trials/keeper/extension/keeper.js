// Holds one key in memory only and proves on request that it still opens the same sample.
const pageId = crypto.randomUUID();
const openedAt = Date.now();
const iv = crypto.getRandomValues(new Uint8Array(12));
const sample = crypto.getRandomValues(new Uint8Array(32));

const ready = (async () => {
  const worker = new Worker("argon2-worker.js", { type: "module" });
  const { bytes, milliseconds } = await new Promise((resolve, reject) => {
    worker.onmessage = (message) => resolve(message.data);
    worker.onerror = (error) => reject(new Error(error.message));
    worker.postMessage("trial password");
  });
  worker.terminate();
  const key = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt", "decrypt"]);
  bytes.fill(0);
  const locked = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, sample);
  return { key, locked, milliseconds };
})();

async function check() {
  const { key, locked, milliseconds } = await ready;
  const opened = new Uint8Array(
    await crypto.subtle
      .decrypt({ name: "AES-GCM", iv }, key, locked)
      .catch(() => new ArrayBuffer(0)),
  );
  const exported = await crypto.subtle.exportKey("raw", key).then(
    () => true,
    () => false,
  );
  return {
    pageId,
    ageMinutes: Math.round((Date.now() - openedAt) / 6000) / 10,
    opensSample: opened.length === 32 && opened.every((byte, i) => byte === sample[i]),
    keyCanBeExported: exported,
    argon2Milliseconds: milliseconds,
  };
}

chrome.runtime.onMessage.addListener((_message, _sender, respond) => {
  check().then(respond, (error) => respond({ error: String(error) }));
  return true;
});
