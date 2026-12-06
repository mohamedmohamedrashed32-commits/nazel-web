/* نزّل — Nazel web. Static page, no backend. */
(function () {
  "use strict";

  var input = document.getElementById("url");
  var goBtn = document.getElementById("go");
  var pasteBtn = document.getElementById("paste");
  var chip = document.getElementById("chip");
  var chipText = document.getElementById("chipText");
  var statusEl = document.getElementById("status");
  var demoBtn = document.getElementById("demo");
  var historyEl = document.getElementById("history");
  var historyWrap = document.getElementById("historyWrap");

  var MAX_BYTES = 300 * 1024 * 1024; // above this we don't hold it in memory
  var busy = false;

  var BLOCKED = [
    { hosts: ["youtube.com", "youtu.be", "youtube-nocookie.com"], name: "يوتيوب" },
    { hosts: ["tiktok.com"], name: "تيك توك" },
    { hosts: ["instagram.com", "instagr.am"], name: "إنستجرام" },
    { hosts: ["facebook.com", "fb.watch", "fb.com"], name: "فيسبوك" },
    { hosts: ["x.com", "twitter.com", "t.co"], name: "تويتر" },
    { hosts: ["vimeo.com"], name: "فيميو" },
    { hosts: ["soundcloud.com"], name: "ساوند كلاود" },
    { hosts: ["snapchat.com"], name: "سناب شات" },
    { hosts: ["netflix.com", "shahid.net", "spotify.com"], name: "منصات المشاهدة" }
  ];

  var KINDS = [
    { exts: ["mp4", "m4v", "mov", "webm", "mkv", "avi"], label: "فيديو", ok: true },
    { exts: ["mp3", "m4a", "aac", "ogg", "opus", "wav", "flac"], label: "صوت", ok: true },
    { exts: ["jpg", "jpeg", "png", "webp", "gif", "bmp", "svg", "heic"], label: "صورة", ok: true },
    { exts: ["pdf"], label: "PDF", ok: true },
    { exts: ["zip", "rar", "7z", "tar", "gz", "apk"], label: "ملف مضغوط", ok: true },
    { exts: ["doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "epub"], label: "مستند", ok: true }
  ];

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function humanSize(bytes) {
    if (!bytes || bytes < 0) return "";
    var u = ["B", "KB", "MB", "GB"], i = 0, n = bytes;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i === 0 ? n : n.toFixed(n >= 10 ? 0 : 1)) + " " + u[i];
  }

  function parseUrl(raw) {
    var s = String(raw || "").trim();
    if (!s) return null;
    if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
      if (/^[^\s/]+\.[^\s/]{2,}/.test(s)) s = "https://" + s;
      else return null;
    }
    try { return new URL(s); } catch (e) { return null; }
  }

  function hostOf(u) {
    return (u.hostname || "").toLowerCase().replace(/^www\./, "");
  }

  function blockedFor(u) {
    var h = hostOf(u);
    for (var i = 0; i < BLOCKED.length; i++) {
      var b = BLOCKED[i];
      for (var j = 0; j < b.hosts.length; j++) {
        if (h === b.hosts[j] || h.slice(-(b.hosts[j].length + 1)) === "." + b.hosts[j]) return b;
      }
    }
    return null;
  }

  function extOf(u) {
    var p = u.pathname || "";
    var last = p.split("/").filter(Boolean).pop() || "";
    var m = /\.([a-z0-9]{1,6})$/i.exec(last);
    return m ? m[1].toLowerCase() : "";
  }

  function kindOf(u) {
    var e = extOf(u);
    for (var i = 0; i < KINDS.length; i++) {
      if (KINDS[i].exts.indexOf(e) !== -1) return KINDS[i];
    }
    return null;
  }

  function setChip(state, text) {
    if (!text) { chip.hidden = true; return; }
    chip.hidden = false;
    chip.className = "chip" + (state ? " " + state : "");
    chipText.textContent = text;
  }

  function describe(u) {
    var b = blockedFor(u);
    if (b) return setChip("bad", b.name + " — المتصفح مش مسموح له ينزّل منه");
    var k = kindOf(u);
    if (k) return setChip("ok", "شكله " + k.label + " — المفروض ينزل على طول");
    return setChip("warn", "لينك عادي — هنجرّب، لو السيرفر رافض هنقولك");
  }

  /* ---------- status rendering ---------- */

  function clearStatus() {
    statusEl.hidden = true;
    statusEl.className = "status";
    statusEl.innerHTML = "";
  }

  function showBox(kind, title, text) {
    clearStatus();
    statusEl.hidden = false;
    statusEl.className = "status" + (kind ? " " + kind : "");
    statusEl.appendChild(el("h3", null, title));
    if (text) statusEl.appendChild(el("p", null, text));
    return statusEl;
  }

  function addProgress() {
    var bar = el("div", "bar indet");
    bar.appendChild(el("i"));
    statusEl.appendChild(bar);
    var meta = el("div", "meta", "");
    statusEl.appendChild(meta);
    return { bar: bar, fill: bar.firstChild, meta: meta };
  }

  function addActions(nodes) {
    var box = el("div", "actions");
    nodes.forEach(function (n) { box.appendChild(n); });
    statusEl.appendChild(box);
  }

  /* ---------- saving ---------- */

  function triggerSave(blob, name) {
    var href = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = href;
    a.download = name;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return href;
  }

  function filenameFor(url, disposition, type, fallbackExt) {
    var name = "";
    if (disposition) {
      var m = /filename\*=(?:UTF-8'')?([^;]+)/i.exec(disposition);
      if (m) { try { name = decodeURIComponent(m[1].trim().replace(/^"|"$/g, "")); } catch (e) {} }
      if (!name) {
        m = /filename="?([^";]+)"?/i.exec(disposition);
        if (m) name = m[1].trim();
      }
    }
    if (!name) {
      var last = (url.pathname || "").split("/").filter(Boolean).pop() || "";
      try { last = decodeURIComponent(last); } catch (e) {}
      if (last && /\.[a-z0-9]{1,6}$/i.test(last)) name = last;
    }
    if (!name) {
      var ext = extFromType(type) || (fallbackExt ? "." + fallbackExt : "");
      name = "nazel-" + Date.now() + ext;
    }
    name = name.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 120);
    return name;
  }

  function extFromType(type) {
    if (!type) return "";
    var t = type.split(";")[0].trim().toLowerCase();
    var map = {
      "video/mp4": ".mp4", "video/webm": ".webm", "video/quicktime": ".mov",
      "audio/mpeg": ".mp3", "audio/mp4": ".m4a", "audio/aac": ".aac", "audio/ogg": ".ogg",
      "audio/wav": ".wav", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp",
      "image/gif": ".gif", "application/pdf": ".pdf", "application/zip": ".zip",
      "text/plain": ".txt"
    };
    return map[t] || "";
  }

  function saveHistory(name, size) {
    try {
      var list = JSON.parse(localStorage.getItem("nazel.history") || "[]");
      list.unshift({ n: name, s: size || 0, t: Date.now() });
      localStorage.setItem("nazel.history", JSON.stringify(list.slice(0, 8)));
      renderHistory();
    } catch (e) {}
  }

  function renderHistory() {
    var list = [];
    try { list = JSON.parse(localStorage.getItem("nazel.history") || "[]"); } catch (e) {}
    if (!list.length) { historyWrap.hidden = true; return; }
    historyWrap.hidden = false;
    historyEl.innerHTML = "";
    list.forEach(function (item) {
      var li = el("li");
      li.appendChild(el("span", "n", item.n));
      li.appendChild(el("span", "s", humanSize(item.s)));
      historyEl.appendChild(li);
    });
  }

  /* ---------- the download ---------- */

  function blockedMessage(b) {
    var box = showBox("mid", b.name + " مش هيشتغل من هنا",
      "المتصفح مش مسموح له يقرا الفيديو من " + b.name + "، وأي طريقة تلف الحماية دي محتاجة سيرفر — والصفحة دي مالهاش سيرفر. استخدم تطبيق نزّل.");
    var open = el("a", "btn-b", "افتح اللينك في تاب");
    open.href = input.value.trim();
    open.target = "_blank";
    open.rel = "noopener";
    addActions([open]);
  }

  function fallbackOpen(url, reason) {
    var box = showBox("mid", "المتصفح مش قادر يقرأ من الموقع ده",
      reason + " ممكن تجرّب تفتحه في تاب وتنزّله من هناك: لو المتصفح فتح الفيديو بدل ما ينزّله، دوس مطوّل عليه واختار «تنزيل».");
    var open = el("a", "btn-a", "افتح اللينك");
    open.href = url.href;
    open.target = "_blank";
    open.rel = "noopener";
    addActions([open]);
  }

  async function download(url) {
    if (busy) return;
    busy = true;
    goBtn.disabled = true;
    goBtn.textContent = "بينزّل...";

    var k = kindOf(url);
    var box = showBox(null, "بنجهّز الملف...", "بنقرا الملف من السيرفر.");
    var p = addProgress();
    p.meta.textContent = url.hostname;

    try {
      var res = await fetch(url.href, { mode: "cors", credentials: "omit", redirect: "follow" });
      if (!res.ok) throw { code: "http", status: res.status };

      var len = Number(res.headers.get("content-length") || 0);
      var type = res.headers.get("content-type") || "";
      var disp = res.headers.get("content-disposition") || "";

      if (/^text\/html/i.test(type)) {
        showBox("mid", "اللينك ده صفحة ويب مش ملف",
          "السيرفر رجّع صفحة HTML، يعني ده لينك صفحة مش لينك ملف. الصفحة دي بتنزّل ملفات مباشرة بس.");
        return;
      }

      if (len && len > MAX_BYTES) {
        showBox("mid", "الملف كبير (" + humanSize(len) + ")",
          "الملف أكبر من اللي ينفع نحمّله في الذاكرة من المتصفح. افتحه في تاب ونزّله من هناك.");
        var openBig = el("a", "btn-a", "افتح اللينك");
        openBig.href = url.href;
        openBig.target = "_blank";
        openBig.rel = "noopener";
        addActions([openBig]);
        return;
      }

      var chunks = [];
      var got = 0;
      if (res.body && res.body.getReader) {
        var reader = res.body.getReader();
        for (;;) {
          var step = await reader.read();
          if (step.done) break;
          chunks.push(step.value);
          got += step.value.length;
          if (len) {
            var pct = Math.min(100, Math.round((got / len) * 100));
            p.fill.style.width = pct + "%";
            p.bar.classList.remove("indet");
            p.meta.textContent = humanSize(got) + " من " + humanSize(len) + " · " + pct + "%";
          } else {
            p.meta.textContent = humanSize(got);
          }
        }
      } else {
        var blobDirect = await res.blob();
        chunks.push(blobDirect);
        got = blobDirect.size;
      }

      var blob = new Blob(chunks, { type: type || "application/octet-stream" });
      var name = filenameFor(url, disp, type, k ? k.exts[0] : "");

      if (!blob.size) {
        showBox("err", "الملف فاضي", "السيرفر رجّع صفر بايت. اتأكد من اللينك وجرّب تاني.");
        return;
      }

      var href = triggerSave(blob, name);
      saveHistory(name, blob.size);

      var ok = showBox("ok", "تم التنزيل",
        "الملف نزل على موبايلك باسم: " + name + " (" + humanSize(blob.size) + "). هتلاقيه في مجلد Downloads، وفي Files.");
      var okMeta = el("div", "meta", name);
      ok.appendChild(okMeta);

      var actions = [];
      var openBtn = el("a", "btn-a", "افتح الملف");
      openBtn.href = href;
      openBtn.target = "_blank";
      openBtn.rel = "noopener";
      actions.push(openBtn);

      try {
        var file = new File([blob], name, { type: blob.type });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          var shareBtn = el("button", "btn-b", "شارك الملف");
          shareBtn.type = "button";
          shareBtn.addEventListener("click", function () {
            navigator.share({ files: [file], title: name }).catch(function () {});
          });
          actions.push(shareBtn);
        }
      } catch (e) {}

      addActions(actions);
      setTimeout(function () { URL.revokeObjectURL(href); }, 10 * 60 * 1000);
    } catch (err) {
      if (err && err.code === "http") {
        var code = err.status;
        var why = code === 403 || code === 401
          ? "الموقع رافض يسمح للمتصفح يقرا الملف (خطأ " + code + ")."
          : code === 404
            ? "الملف مش موجود على السيرفر (404). اتأكد من اللينك."
            : "السيرفر رد بخطأ " + code + ".";
        showBox("err", "مش قادر ينزّل", why);
        return;
      }
      fallbackOpen(url, "غالبًا الموقع مش بيسمح للمتصفح يقرا منه (حماية CORS)، أو مفيش نت.");
    } finally {
      busy = false;
      goBtn.disabled = false;
      goBtn.textContent = "نزّل";
    }
  }

  function start(raw) {
    clearStatus();
    var url = parseUrl(raw);
    if (!url) {
      showBox("err", "اللينك مش صح", "الصق لينك كامل بيبدأ بـ https://");
      return;
    }
    var b = blockedFor(url);
    if (b) { blockedMessage(b); return; }
    download(url);
  }

  /* ---------- events ---------- */

  goBtn.addEventListener("click", function () { start(input.value); });

  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); start(input.value); }
  });

  var lastDescribed = "";
  input.addEventListener("input", function () {
    var v = input.value.trim();
    if (v === lastDescribed) return;
    lastDescribed = v;
    if (!v) { setChip(null, null); return; }
    var u = parseUrl(v);
    if (!u) { setChip("warn", "لسه مش لينك كامل"); return; }
    describe(u);
  });

  pasteBtn.addEventListener("click", async function () {
    try {
      var text = await navigator.clipboard.readText();
      if (text) {
        input.value = text.trim();
        input.dispatchEvent(new Event("input"));
        input.focus();
      }
    } catch (e) {
      input.focus();
      showBox("mid", "الصق بإيدك", "المتصفح مش سامح للصفحة تقرا الكليب بورد. دوس مطوّل في الخانة واختار «لصق».");
    }
  });

  demoBtn.addEventListener("click", function () {
    var base = location.href.replace(/[^/]*$/, "");
    var demoUrl = base + "demo/nazel-demo.mp4";
    input.value = demoUrl;
    input.dispatchEvent(new Event("input"));
    start(demoUrl);
  });

  renderHistory();
})();
