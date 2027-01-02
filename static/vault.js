// One atomic replacement of the old array, after verifying the new ciphertext.
(() => {
  const slot = "bhavana4";
  const encoder = new TextEncoder();
  const random = n => crypto.getRandomValues(new Uint8Array(n));
  const encode = bytes => {
    let chars = "";
    for (let i = 0; i < bytes.length; i += 8192)
      chars += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return btoa(chars);
  };
  const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));

  async function derive(password, salt) {
    const material = await crypto.subtle.importKey(
      "raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
      material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  }

  async function decrypt(box, key) {
    if (box.v !== 1) throw Error();
    const bytes = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decode(box.iv) }, key, decode(box.data));
    return new TextDecoder().decode(bytes);
  }

  let session, timer, reading = false;
  function expire() {
    clearTimeout(timer);
    if (session || reading) timer = setTimeout(lockVault, 120000);
  }
  function lockVault() {
    if (hist.open) hist.close();
    closeSession();
    if (reading) {
      reading = false;
      reset();
      location.reload();
    }
  }
  function closeSession() {
    session = null;
    tracker.replaceChildren();
    vaultForm.reset();
    items.replaceChildren();
    expire();
  }
  lockReading.onclick = lockVault;
  hist.onclose = closeSession;
  window.addEventListener("storage", e => {
    if (e.key === slot || e.key === null) lockVault();
  });
  window.addEventListener("reflection-reset", () => { reading = false; lockReading.hidden = true; expire(); });
  window.addEventListener("pagehide", () => {
    if (hist.open) hist.close();
    closeSession();
    if (reading) reset();
  });
  for (const event of ["pointerdown", "keydown", "scroll"])
    window.addEventListener(event, expire, {passive:true});

  async function replace(s, value) {
    const commit = () => {
      if (s !== session || !hist.open || localStorage.getItem(slot) !== s.raw)
        throw Error();
      if (value === null) localStorage.removeItem(slot);
      else localStorage.setItem(slot, value);
      s.raw = value;
    };
    if (navigator.locks) await navigator.locks.request(slot, commit);
    else commit();
  }

  async function write(s, rows) {
    const iv = random(12);
    const json = JSON.stringify(rows);
    const bytes = await crypto.subtle.encrypt(
      {name:"AES-GCM", iv}, s.key, encoder.encode(json));
    const box = {v:1, salt:encode(s.salt), iv:encode(iv), data:encode(new Uint8Array(bytes))};
    if (await decrypt(box, s.key) !== json) throw Error();
    await replace(s, JSON.stringify(box));
    s.rows = rows;
  }

  function openVault(pending, tracking = false) {
    if (busy || listening || hist.open) return;
    closeSession();
    hist.className = tracking ? "tracking" : "";
    say(vaultTitle, tracking ? "Mood tracker" : "Saved reflections");
    hist.showModal();
    vaultForm.hidden = eraseVault.hidden = true;
    say(vaultStatus, "");
    try {
      const raw = localStorage.getItem(slot);
      const box = raw === null ? [] : JSON.parse(raw);
      const setup = Array.isArray(box);
      const legacy = setup && box.length > 0;
      session = {raw, box, setup, pending, tracking};
      expire();
      eraseVault.hidden = raw === null;
      eraseVault.disabled = false;
      if (!tracking && !pending && setup && !legacy)
        return say(vaultInfo, "Nothing saved yet. Choose Save securely after reflecting to create your vault.");
      if (!crypto.subtle) throw Error();
      if (tracking && setup && !legacy) {
        session.rows = [];
        return showTracker(session);
      }
      say(vaultInfo, (legacy ? "Older reflections are unencrypted. Close older tabs first. Protect all existing entries" +
        (pending ? " and save this one" : "") + ". " : "") +
        (setup ? "Choose a unique passphrase of at least 12 characters. There is no recovery if you forget it." :
        "Enter your passphrase to " + (pending ? "save this reflection." : tracking ? "see your mood graph." : "open your history.")) +
        (pending ? " Saves text, results, feedback and available voice metrics, excluding audio." : ""));
      vaultForm.hidden = false;
      repeatLabel.hidden = repeatPhrase.disabled = !setup;
      vaultAction.disabled = false;
      say(vaultAction, setup ? (legacy ? "Protect history" : "Create vault & save") :
        (pending ? "Unlock & save" : "Unlock"));
      phrase.focus();
    } catch {
      say(vaultInfo, "Cannot open browser storage securely. Existing data has been left untouched.");
    }
  }

  function showTracker(s) {
    vaultForm.hidden = true;
    say(vaultInfo, "One rating and optional note per day, encrypted in this browser. Save before changing dates. Revisit past months with the arrows. Blank days have no rating.");
    Mood.show(tracker, s.rows, async (day, score, position, details) => {
      if (session !== s || s.working) return false;
      const rows = Mood.update(s.rows, day, score, details);
      if (!s.key) {
        s.firstMood = rows;
        s.position = position;
        tracker.replaceChildren();
        say(vaultInfo, "Protect your first check-in. Choose a unique passphrase of at least 12 characters. This also protects saved reflections. There is no recovery if you forget it.");
        vaultForm.hidden = repeatLabel.hidden = repeatPhrase.disabled = vaultAction.disabled = false;
        say(vaultAction, "Create vault & save mood");
        phrase.focus();
        return false;
      }
      s.working = true;
      say(vaultStatus, "");
      try {
        await write(s, rows);
        return session === s;
      } finally { s.working = false; }
    }, s.position);
  }

  function list(s) {
    vaultForm.hidden = true;
    items.replaceChildren();
    say(vaultInfo, "Select a reflection to read it. History locks after two minutes of inactivity.");
    if (!s.rows.some(r => !Mood.valid(r))) say(vaultInfo, "No saved reflections.");
    s.rows.forEach((row, index) => {
      if (Mood.valid(row)) return;
      const line = document.createElement("div");
      line.append(btn(row.date + " · " + row.text.slice(0,42), () => {
        hist.close();
        reset();
        reading = true;
        lockReading.hidden = false;
        expire();
        render(row);
      }), btn("Delete", async () => {
        if (s.working || !confirm("Permanently delete this reflection?")) return;
        s.working = true;
        try {
          await write(s, s.rows.filter((_, i) => i !== index));
          if (session === s) list(s);
        } catch {
          say(vaultStatus, "Could not delete. Reopen History and try again.");
        } finally { s.working = false; }
      }));
      items.append(line);
    });
  }

  vaultForm.onsubmit = async event => {
    event.preventDefault();
    const s = session;
    if (!s || s.working) return;
    if (s.setup && (phrase.value.trim().length < 12 || phrase.value !== repeatPhrase.value))
      return say(vaultStatus, "Use 12 or more characters and match both passphrases.");
    s.working = true;
    vaultAction.disabled = eraseVault.disabled = true;
    say(vaultStatus, "Opening securely…");
    let writing = false;
    try {
      s.salt = s.setup ? random(16) : decode(s.box.salt);
      const job = derive(phrase.value, s.salt);
      vaultForm.reset();
      s.key = await job;
      const rows = s.setup ? s.box : JSON.parse(await decrypt(s.box, s.key));
      if (!Array.isArray(rows) || !rows.every(r => Mood.valid(r) || (typeof r?.text === "string" && r.r))) throw Error();
      if (session !== s) return;
      s.rows = rows;
      if (s.pending || s.setup) {
        writing = true;
        await write(s, s.firstMood || (s.pending ? [s.pending, ...rows] : rows));
      }
      if (session !== s) return;
      say(vaultStatus, "");
      if (s.pending) {
        hist.close();
        say(note, "Encrypted and saved in this browser.");
      } else if (s.tracking) {
        showTracker(s);
        if (s.firstMood) say(vaultStatus, "Your first mood is saved.");
      } else list(s);
    } catch {
      if (session === s) say(vaultStatus, writing ?
        "Could not save. Check available browser space and reopen History." :
        "Cannot open history. Check the passphrase or stored data.");
    } finally {
      if (session === s) s.working = vaultAction.disabled = eraseVault.disabled = false;
    }
  };

  eraseVault.onclick = async () => {
    const s = session;
    if (!s || s.working || !confirm("Permanently erase ALL saved reflections and mood check-ins from this browser? This cannot be undone.")) return;
    try { await replace(s, null); lockVault(); }
    catch { say(vaultStatus, "Cannot erase. Reopen History and try again."); }
  };
  window.moodView = () => openVault(null, true);
  window.historyView = () => openVault(null);
  window.saveEntry = () => { if (entry) openVault(entry); };
  try {
    if (localStorage.getItem(slot)?.startsWith("["))
      say(note, "Older history is unencrypted. Open History to protect it.");
  } catch { /* Storage may be disabled. Analysis still works. */ }
})();

