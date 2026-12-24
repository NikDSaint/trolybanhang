// ==UserScript==
// @name         Zappy — Điền bài Facebook
// @namespace    zappy
// @version      2.5.1
// @description  Nhận nội dung và ảnh từ Zappy rồi điền sẵn vào khung đăng bài Facebook. Không bao giờ tự bấm Đăng.
// @author       Zappy
// @match        https://trolybanhang.vercel.app/*
// @match        https://*.facebook.com/*
// @match        https://*.claudeusercontent.com/*
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_deleteValue
// @grant        GM_openInTab
// @grant        GM_xmlhttpRequest
// @grant        GM.setValue
// @grant        GM.getValue
// @grant        GM.deleteValue
// @grant        GM.openInTab
// @grant        GM.xmlHttpRequest
// @connect      *
// @downloadURL  https://trolybanhang.vercel.app/zappy.user.js
// @updateURL    https://trolybanhang.vercel.app/zappy.user.js
// @run-at       document-start
// @noframes
// ==/UserScript==

/* Bản userscript, dùng cho Firefox trên Android (Tampermonkey / Violentmonkey).
   Cùng một tệp chạy ở hai nơi:
     · trang Zappy  — nhận lệnh đăng, tải ảnh, cất gói bài, mở tab Facebook
     · trang Facebook — lấy gói bài ra và điền vào khung soạn bài
   Hai nơi nói chuyện với nhau qua kho chung của trình quản lý script. */

(function () {
  "use strict";

  /* ---------- lớp bọc GM: Tampermonkey và Violentmonkey đặt tên khác nhau ---------- */
  const GM_ = {
    set: (k, v) => (typeof GM_setValue === "function"
      ? Promise.resolve(GM_setValue(k, JSON.stringify(v)))
      : GM.setValue(k, JSON.stringify(v))),
    get: async k => {
      const raw = typeof GM_getValue === "function" ? GM_getValue(k, "") : await GM.getValue(k, "");
      try { return raw ? JSON.parse(raw) : null } catch (e) { return null }
    },
    del: k => (typeof GM_deleteValue === "function"
      ? Promise.resolve(GM_deleteValue(k)) : GM.deleteValue(k)),
    tab: u => (typeof GM_openInTab === "function"
      ? GM_openInTab(u, { active: true, insert: true })
      : (GM.openInTab ? GM.openInTab(u, { active: true }) : window.open(u, "_blank"))),
    xhr: o => (typeof GM_xmlhttpRequest === "function" ? GM_xmlhttpRequest(o) : GM.xmlHttpRequest(o))
  };

  const KEY = "salex_job";
  const SONG = 5 * 60 * 1000;                 // gói bài sống 5 phút
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ================================================================
     PHẦN 1 — trên trang Zappy
     ================================================================ */
  if (/trolybanhang\.vercel\.app|claudeusercontent\.com/.test(location.hostname)) {
    const mark = () => document.documentElement &&
      document.documentElement.setAttribute("data-salex-ext", "1");
    mark();
    document.addEventListener("DOMContentLoaded", mark);
    /* đánh dấu nhiều nhịp: app có thể dựng lại thẻ html sau khi nạp */
    let n = 0; const iv = setInterval(() => { mark(); if (++n > 20) clearInterval(iv) }, 500);

    /* báo cho người dùng biết addon đang sống — hiện 4 giây rồi tự tắt */
    const hello = () => {
      if (!document.body || document.getElementById("zappy-hello")) return;
      const d = document.createElement("div");
      d.id = "zappy-hello";
      d.textContent = "Zappy addon đang chạy ✓";
      d.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:18px;z-index:2147483647;" +
        "background:#14325a;color:#fff;padding:9px 16px;border-radius:99px;font:700 13px/1 sans-serif;" +
        "box-shadow:0 8px 24px rgba(0,0,0,.25)";
      document.body.appendChild(d);
      setTimeout(() => d.remove(), 4000);
    };
    if (document.body) hello();
    else document.addEventListener("DOMContentLoaded", hello);

    /* đổi tab: trên điện thoại KHÔNG dùng cửa sổ mới.
       Sau vài giây tải ảnh, trình duyệt coi như không còn thao tác của người
       dùng nên chặn cửa sổ bật lên — bấm xong không có gì xảy ra. Đi thẳng
       trong cùng một tab thì không bị chặn, và bấm Quay lại là về app. */
    const onPhone = () => matchMedia("(max-width: 820px)").matches ||
      /Android|iPhone|iPad/i.test(navigator.userAgent);

    const goTo = url => {
      if (onPhone()) { location.href = url; return }
      const w = window.open(url, "_blank");
      if (!w) GM_.tab(url);                       // cửa sổ bị chặn thì nhờ trình quản lý mở
    };

    /* dải báo tiến độ: tải ảnh mất vài giây, không có gì hiện ra thì tưởng hỏng */
    const bar = (() => {
      let el = null;
      return t => {
        if (t === null) { el && el.remove(); el = null; return }
        if (!el) {
          el = document.createElement("div");
          el.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:18px;" +
            "z-index:2147483647;background:#14325a;color:#fff;padding:10px 18px;border-radius:99px;" +
            "font:700 13px/1 sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.3)";
          (document.body || document.documentElement).appendChild(el);
        }
        el.textContent = t;
      };
    })();

    const toData = (url, ms = 20000) => new Promise(res => {
      if (url.startsWith("data:")) return res(url);
      let done = false;
      const fin = v => { if (!done) { done = true; res(v) } };
      setTimeout(() => fin(null), ms);            // ảnh hỏng thì bỏ qua, không treo
      GM_.xhr({
        method: "GET", url, responseType: "blob", timeout: ms,
        onload: r => {
          if (r.status < 200 || r.status >= 300) return fin(null);
          const fr = new FileReader();
          fr.onload = () => fin(fr.result);
          fr.onerror = () => fin(null);
          fr.readAsDataURL(r.response);
        },
        onerror: () => fin(null), ontimeout: () => fin(null)
      });
    });

    window.addEventListener("message", async ev => {
      if (ev.source !== window) return;
      const d = ev.data;
      if (!d || d.__salex !== "post") return;
      /* Báo nhận NGAY, trước khi tải ảnh: tải 5 ảnh bằng mạng điện thoại có thể
         quá 8 giây, app chờ không thấy trả lời sẽ tưởng script chết rồi tự đi
         đường dự phòng, thành ra hai bên tranh nhau chuyển trang. */
      window.postMessage({ __salex: "ack", ok: true }, "*");
      try {
        const list = (d.imgs || []).slice(0, 10);
        const imgs = [];
        for (let i = 0; i < list.length; i++) {
          bar(`Đang tải ảnh ${i + 1}/${list.length}…`);
          const b = await toData(list[i]);
          if (b) imgs.push(b);
        }
        bar("Đang mở Facebook…");
        await GM_.set(KEY, { text: d.text || "", imgs, mkt: d.mkt || null, at: Date.now() });
        setTimeout(() => { bar(null); goTo(d.url || "https://www.facebook.com/") }, 150);
      } catch (e) {
        bar("Lỗi: " + String(e && e.message || e));
        setTimeout(() => bar(null), 5000);
      }
    });
    return;
  }

  /* ================================================================
     PHẦN 2 — trên trang Facebook
     ================================================================ */
  let JOB = null;

  const vis = el => { if (!el) return false;
    const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 };
  const txt = el => ((el && el.innerText) || "").replace(/\s+/g, " ").trim();

  async function until(find, ms = 15000, step = 250) {
    const end = Date.now() + ms;
    for (;;) {
      let v = null;
      try { v = find() } catch (e) {}
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(step);
    }
  }

  function tap(el) {
    if (!el) return;
    try { el.scrollIntoView({ block: "center" }) } catch (e) {}
    const o = { bubbles: true, cancelable: true, view: window };
    for (const k of ["pointerdown", "mousedown", "mouseup", "click"]) {
      try { el.dispatchEvent(k.startsWith("pointer") ? new PointerEvent(k, o) : new MouseEvent(k, o)) } catch (e) {}
    }
    /* trên điện thoại nhiều nút chỉ nghe chạm */
    for (const k of ["touchstart", "touchend"]) {
      try { el.dispatchEvent(new TouchEvent(k, { bubbles: true, cancelable: true })) } catch (e) {}
    }
  }

  /* nhớ ô người dùng vừa chạm, để nút trong bảng không cướp tiêu điểm */
  let lastField = null;
  const editable = el => !!el && (el.isContentEditable || el.tagName === "TEXTAREA" ||
    (el.tagName === "INPUT" && /^(text|search|number|)$/i.test(el.type || "")));
  document.addEventListener("focusin", e => { if (editable(e.target)) lastField = e.target }, true);

  /* ---------- bảng trạng thái ---------- */
  const CSS = `
#salex-panel{position:fixed;right:10px;bottom:10px;z-index:2147483647;width:min(290px,calc(100vw - 20px));
 padding:13px 15px 12px;background:#fff;color:#1d1d1d;border:1px solid #e6e8ec;border-radius:16px;
 box-shadow:0 14px 40px rgba(16,20,28,.18);font:13px/1.5 -apple-system,"Segoe UI",Roboto,sans-serif}
#salex-panel .sx-h{font-weight:800;font-size:13.5px;margin-bottom:8px;display:flex;
 align-items:center;justify-content:space-between;color:#f0790b}
#salex-panel .sx-x{cursor:pointer;color:#9aa2b1;padding:0 4px}
#salex-panel .sx-l{padding:3px 0 3px 17px;position:relative;color:#55606f}
#salex-panel .sx-l.ok::before{content:"✓";position:absolute;left:0;color:#23c376;font-weight:800}
#salex-panel .sx-l.bad::before{content:"!";position:absolute;left:3px;color:#e5484d;font-weight:800}
#salex-panel .sx-b{display:flex;gap:7px;margin-top:8px}
#salex-panel .sx-b button{flex:1;min-height:36px;border-radius:9px;border:1px solid #e6e8ec;
 background:#f7f8fa;font:700 12px/1.2 inherit;color:#1d1d1d;cursor:pointer}
#salex-panel .sx-n{margin-top:9px;font-size:11.5px;color:#8b94a3}
@media (prefers-color-scheme:dark){#salex-panel{background:#282d36;color:#eceef3;border-color:#363c47}
 #salex-panel .sx-l{color:#a7afbd}
 #salex-panel .sx-b button{background:#2f3540;border-color:#363c47;color:#eceef3}}`;

  const P = {
    el: null,
    show(html) {
      if (!P.el) {
        const st = document.createElement("style"); st.textContent = CSS;
        document.documentElement.appendChild(st);
        P.el = document.createElement("div"); P.el.id = "salex-panel";
        document.documentElement.appendChild(P.el);
      }
      P.el.innerHTML = html;
      P.el.querySelectorAll("button").forEach(b =>
        b.addEventListener("mousedown", e => e.preventDefault()));
      const x = P.el.querySelector("#sxX"); if (x) x.onclick = () => P.el && P.el.remove();
    },
    note(t) { const n = document.getElementById("sxNote"); if (n) n.textContent = t },
    busy(t) { P.show(`<div class="sx-h">Zappy</div><div class="sx-l">${t}</div>`) },
    line: (t, c = "") => `<div class="sx-l ${c}">${t}</div>`,
    head: `<div class="sx-h">Zappy<span class="sx-x" id="sxX">✕</span></div>`
  };

  /* ---------- ảnh ---------- */
  function toFile(dataUrl, name) {
    const [head, b64] = dataUrl.split(",");
    const mime = (head.match(/:(.*?);/) || [, "image/jpeg"])[1];
    const bin = atob(b64); const buf = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
    const ext = mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
    return new File([buf], `${name}.${ext}`, { type: mime });
  }

  function findInput() {
    const cands = [...document.querySelectorAll('input[type="file"]')]
      .filter(i => (i.accept || "").includes("image"));
    const near = i => { let p = i.parentElement, n = 0;
      while (p && n++ < 7) { if (/thêm ảnh|kéo và thả|add photos|ảnh\/video|photo\/video/i.test(txt(p))) return true;
        p = p.parentElement } return false };
    return cands.find(i => i.closest('div[role="dialog"]')) || cands.find(near) || cands[0] || null;
  }

  async function putImgs(datas) {
    if (!datas || !datas.length) return true;
    const inp = await until(findInput, 6000);
    if (!inp) return false;
    const dt = new DataTransfer();
    datas.forEach((d, i) => { try { dt.items.add(toFile(d, "salex_" + (i + 1))) } catch (e) {} });
    if (!dt.files.length) return false;
    inp.files = dt.files;
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(1800);
    return true;
  }

  /* ---------- bài thường ---------- */
  const OPENERS = [/bạn viết gì/i, /viết gì đó/i, /bạn đang nghĩ gì/i, /viết bài/i,
                   /write something/i, /what's on your mind/i, /tạo bài viết/i, /create post/i];
  const NOBOX  = /bình luận|comment|trả lời|reply|viết cho|write to|nhắn tin|message|tìm kiếm|search/i;
  const YESBOX = /nghĩ gì|viết gì|bạn viết|on your mind|write something|tạo bài viết|create post/i;

  /* Mỗi bài trong bảng tin đều có ô bình luận giống hệt khung đăng bài.
     Vớ nhầm là bài biến thành comment dạo, nên lọc rất chặt. */
  function findBox() {
    const all = [...document.querySelectorAll('[contenteditable="true"]')].filter(vis)
      .filter(e => !NOBOX.test(e.getAttribute("aria-label") || ""));
    const inDlg = all.filter(e => e.closest('div[role="dialog"]'));
    if (inDlg.length) return inDlg.find(e => e.getAttribute("role") === "textbox") || inDlg[0];
    const named = all.find(e => YESBOX.test(e.getAttribute("aria-label") || ""));
    if (named) return named;
    /* bản Facebook cho điện thoại mở hẳn một trang soạn bài, không có hộp thoại:
       chấp nhận ô nhập rộng gần hết màn hình khi chỉ có đúng một ô như vậy */
    const wide = all.filter(e => e.getBoundingClientRect().width > innerWidth * 0.6);
    return wide.length === 1 ? wide[0] : null;
  }

  async function openComposer() {
    if (findBox()) return true;
    const btn = await until(() => [...document.querySelectorAll(
      'div[role="button"],span[role="button"],a[role="button"],div[tabindex]')]
      .find(b => vis(b) && OPENERS.some(re => re.test(txt(b)))), 12000);
    if (!btn) return false;
    tap(btn);
    return !!(await until(findBox, 15000));
  }

  async function putText(box, text) {
    box.focus();
    try {
      const dt = new DataTransfer(); dt.setData("text/plain", text);
      box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (e) {}
    await sleep(700);
    if (txt(box).length > 3) return true;
    box.focus();
    try { document.execCommand("insertText", false, text) } catch (e) {}
    await sleep(500);
    return txt(box).length > 3;
  }

  /* ---------- Marketplace ---------- */
  const isMkt = () => /\/marketplace\/create/.test(location.pathname);

  function setVal(el, v) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function fieldBy(re) {
    return [...document.querySelectorAll('input[type="text"], input:not([type]), textarea')].find(el => {
      if (!vis(el)) return false;
      const lab = el.closest("label");
      return re.test([el.getAttribute("aria-label"), el.getAttribute("placeholder"), lab && txt(lab)]
        .filter(Boolean).join(" "));
    }) || null;
  }

  const comboBy = re => [...document.querySelectorAll('[role="combobox"]')].find(e => vis(e) && re.test(txt(e)));

  async function pickCombo(labRe, optRe) {
    const lo = new RegExp(optRe.source.replace(/[\^$]/g, ""), "i");
    const shut = async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      try { document.body.click() } catch (e) {}
      await sleep(700);
    };
    const got = () => { const c = comboBy(labRe); return !!(c && lo.test(txt(c))) };
    if (got()) return true;
    for (let round = 0; round < 2; round++) {
      const c = comboBy(labRe);
      if (!c) return false;
      tap(c);
      const opt = await until(() => [...document.querySelectorAll('div,span,[role="option"],[role="menuitem"]')]
        .filter(e => vis(e) && optRe.test(txt(e))).pop(), 4000);
      if (opt) { tap(opt); await sleep(600); await shut(); if (got()) return true }
      await shut();
    }
    return got();
  }

  async function runMkt() {
    const m = JOB.mkt || {};
    P.busy("Đang thả ảnh…");
    let okI = await putImgs(JOB.imgs);

    P.busy("Đang điền tiêu đề và giá…");
    const fTitle = await until(() => fieldBy(/tiêu đề|title/i), 8000);
    const fPrice = fieldBy(/^(?!.*(thương lượng|negotiab|offer))(?=.*(giá|price))/i);
    if (fTitle && m.title) setVal(fTitle, m.title);
    if (fPrice && m.price != null) setVal(fPrice, String(m.price));

    P.busy("Đang chọn hạng mục…");
    const okCat = await pickCombo(/^(hạng mục|danh mục|category)/i, /^điện thoại di động$|^mobile phones$/i);
    P.busy("Đang chọn tình trạng…");
    const okCond = await pickCombo(/^(tình trạng|condition)/i,
      /^đã qua sử dụng\s*[-–—]\s*như mới$|^used\s*[-–—]\s*like new$/i);

    P.busy("Đang điền mô tả…");
    const fDesc = await until(() => fieldBy(/mô tả|description/i), 8000);
    if (fDesc && m.desc) setVal(fDesc, m.desc);
    if (!okI && JOB.imgs.length) okI = await putImgs(JOB.imgs);

    const okT = !!(fTitle && m.title);
    if (okT) GM_.del(KEY);

    P.show(P.head +
      P.line(okT ? "Đã điền tiêu đề" : "Chưa điền được tiêu đề", okT ? "ok" : "bad") +
      P.line(fPrice ? "Đã điền giá" : "Chưa điền được giá", fPrice ? "ok" : "bad") +
      P.line(okCat ? "Hạng mục: Điện thoại di động" : "Chưa chọn được hạng mục", okCat ? "ok" : "bad") +
      P.line(okCond ? "Tình trạng: Đã qua sử dụng - Như mới" : "Chưa chọn được tình trạng", okCond ? "ok" : "bad") +
      P.line(fDesc && m.desc ? "Đã điền mô tả" : "Chưa điền được mô tả", fDesc && m.desc ? "ok" : "bad") +
      P.line(!JOB.imgs.length ? "Máy này không có ảnh" : okI ? `Đã thả ${JOB.imgs.length} ảnh` : "Chưa thả được ảnh",
             !JOB.imgs.length ? "" : okI ? "ok" : "bad") +
      `<div class="sx-n">Ô nào thiếu: chạm vào ô đó rồi bấm nút dưới.</div>
       <div class="sx-b"><button id="sxFT">Tiêu đề</button><button id="sxFP">Giá</button><button id="sxFD">Mô tả</button></div>
       <div class="sx-b"><button id="sxAgain">Làm lại</button><button id="sxDump">Chép lỗi</button></div>
       <div class="sx-n" id="sxNote">Xem lại rồi bấm Tiếp. Script không bấm hộ.</div>`);
    const bf = (id, w) => { const b = document.getElementById(id);
      if (b) b.onclick = () => fillFocused(w).then(ok => ok && P.note("Đã điền vào ô vừa chạm.")) };
    bf("sxFT", "title"); bf("sxFP", "price"); bf("sxFD", "desc");
    const ag = document.getElementById("sxAgain"); if (ag) ag.onclick = () => runMkt();
    const bd = document.getElementById("sxDump"); if (bd) bd.onclick = dump;
  }

  /* ---------- điền tay vào ô vừa chạm ---------- */
  async function fillFocused(what) {
    const el = lastField && document.contains(lastField) ? lastField : null;
    if (!el) { P.note("Chạm vào ô cần điền trước, rồi bấm lại nút này."); return false }
    const m = JOB.mkt || {};
    const val = what === "title" ? m.title : what === "price" ? String(m.price ?? "")
              : what === "desc" ? (m.desc || JOB.text) : JOB.text;
    if (!val) return false;
    el.focus();
    if (el.isContentEditable) return await putText(el, val);
    setVal(el, val); return true;
  }

  function dump() {
    const brief = el => ({ tag: el.tagName.toLowerCase(), role: el.getAttribute("role") || "",
      aria: (el.getAttribute("aria-label") || "").slice(0, 50), txt: txt(el).slice(0, 50),
      w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) });
    const take = (s, n) => [...document.querySelectorAll(s)].filter(vis).slice(0, n).map(brief);
    const o = { url: location.pathname, w: innerWidth,
      edit: take('[contenteditable="true"]', 8),
      fields: take('input:not([type=hidden]),textarea', 20),
      combo: take('[role="combobox"]', 10),
      btns: [...document.querySelectorAll('[role="button"]')].filter(vis).map(txt)
              .filter(t => t && t.length < 32).slice(0, 25),
      files: [...document.querySelectorAll('input[type=file]')].map(f => (f.accept || "").slice(0, 30)) };
    const s = JSON.stringify(o, null, 1);
    (navigator.clipboard ? navigator.clipboard.writeText(s) : Promise.reject()).then(
      () => P.note("Đã chép thông tin trang. Dán vào chat cho Claude."),
      () => { P.show(P.head + `<textarea style="width:100%;height:150px;font-size:10px">${s}</textarea>
        <div class="sx-n">Chép đoạn này gửi Claude.</div>`) });
  }

  /* ---------- chạy ---------- */
  async function run(doText, doImg) {
    if (!JOB) return;
    if (isMkt()) return runMkt();

    P.busy("Đang mở khung soạn bài…");
    let box = findBox();
    if (!box) { await openComposer(); box = findBox() }
    if (!box) { await sleep(2000); await openComposer(); box = findBox() }
    if (!box) {
      P.show(P.head + P.line("Không tìm thấy khung soạn bài", "bad") +
        `<div class="sx-n">Chạm vào khung soạn bài rồi bấm nút dưới.</div>
         <div class="sx-b"><button id="sxTxt">Điền chữ</button><button id="sxImg">Thả ảnh</button></div>
         <div class="sx-b"><button id="sxDump">Chép lỗi</button></div>
         <div class="sx-n" id="sxNote"></div>`);
      wire(); return;
    }

    let okT = !doText, okI = !doImg;
    if (doText) { P.busy("Đang điền nội dung…"); okT = await putText(box, JOB.text) }
    if (doImg)  { P.busy("Đang thả ảnh…");       okI = await putImgs(JOB.imgs) }
    if (okT) GM_.del(KEY);

    P.show(P.head +
      P.line(okT ? "Đã điền nội dung" : "Chưa điền được nội dung", okT ? "ok" : "bad") +
      P.line(!JOB.imgs.length ? "Máy này không có ảnh" : okI ? `Đã thả ${JOB.imgs.length} ảnh` : "Chưa thả được ảnh",
             !JOB.imgs.length ? "" : okI ? "ok" : "bad") +
      `<div class="sx-b"><button id="sxTxt">Điền lại chữ</button><button id="sxImg">Thả lại ảnh</button></div>
       <div class="sx-b"><button id="sxDump">Chép lỗi</button></div>
       <div class="sx-n" id="sxNote">Xem lại rồi tự bấm Đăng. Script không bấm hộ.</div>`);
    wire();
  }

  function wire() {
    const bt = document.getElementById("sxTxt");
    if (bt) bt.onclick = () => { const b = findBox();
      if (b) putText(b, JOB.text).then(ok => P.note(ok ? "Đã điền." : "Chưa được — chạm vào ô rồi thử lại."));
      else fillFocused("text").then(ok => ok && P.note("Đã điền vào ô vừa chạm.")) };
    const bi = document.getElementById("sxImg");
    if (bi) bi.onclick = () => putImgs(JOB.imgs).then(ok => P.note(ok ? "Đã thả ảnh." : "Chưa thả được ảnh."));
    const bd = document.getElementById("sxDump"); if (bd) bd.onclick = dump;
  }

  (async () => {
    /* trang Facebook nạp chậm trên điện thoại: thử lấy gói bài vài nhịp */
    let job = null;
    for (let i = 0; i < 5 && !job; i++) { job = await GM_.get(KEY); if (!job) await sleep(800) }
    if (!job) return;                                   // tab Facebook bình thường
    if (Date.now() - (job.at || 0) > SONG) { GM_.del(KEY); return }
    JOB = job;
    if (document.readyState === "loading")
      await new Promise(r => document.addEventListener("DOMContentLoaded", r, { once: true }));
    run(true, true);
  })();
})();
