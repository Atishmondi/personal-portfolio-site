// Decrypts assets/cv/cv.enc (made by tools/encrypt-cv.mjs) with the password typed into #cv-lock.
const ITERATIONS = 2_000_000; // must match tools/encrypt-cv.mjs
const form = document.getElementById("cv-lock");
const input = form.querySelector("input");
const button = form.querySelector("button");
const error = form.querySelector(".cv-lock-error");
const file = fetch(new URL("cv/cv.enc", import.meta.url)).then((r) => {
  if (!r.ok) throw new Error(r.status);
  return r.arrayBuffer();
});

async function decrypt(password) {
  const bytes = new Uint8Array(await file);
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: bytes.slice(0, 16), iterations: ITERATIONS, hash: "SHA-256" },
    base, { name: "AES-GCM", length: 256 }, false, ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(16, 28) }, key, bytes.slice(28));
  return JSON.parse(new TextDecoder().decode(plain));
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  button.disabled = true;
  error.textContent = "Unlocking…";
  let cv;
  try {
    cv = await decrypt(input.value);
  } catch {
    error.textContent = "That password is not right.";
    button.disabled = false;
    input.select();
    return;
  }
  const svg = URL.createObjectURL(new Blob([cv.svg], { type: "image/svg+xml" }));
  const pdf = URL.createObjectURL(new Blob([Uint8Array.from(atob(cv.pdf), (c) => c.charCodeAt(0))], { type: "application/pdf" }));
  const holder = document.createElement("div");
  holder.innerHTML = cv.html.replaceAll("{{SVG}}", svg).replaceAll("{{PDF}}", pdf);
  holder.querySelector("a[download]")?.setAttribute("download", "atish-mondi-cv.pdf");
  form.replaceWith(...holder.childNodes);
});
