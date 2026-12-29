/* ARSTINLA — ปุ่ม "แสดงความคิดเห็น" ทุกหน้า → ARSTINLA Community (/community/)
   ส่งที่อยู่หน้าและชื่อหน้าไปด้วย เพื่อให้กระดานแสดงว่าความคิดเห็นมาจากบทความหรือหัวข้อไหน */
(function () {
  if (window.__arstBoardLink) return;
  window.__arstBoardLink = 1;
  var p = location.pathname;
  if (/^\/(community|board|admin)(\/|$)/.test(p)) return;

  function pageTitle() {
    var t = (document.title || "").replace(/\s*[|—–-]\s*ARSTINLA.*$/i, "").trim();
    var h = document.querySelector("h1");
    if ((!t || /^ARSTINLA$/i.test(t)) && h) t = h.textContent.trim();
    return (t || "หน้าแรก ARSTINLA").slice(0, 140);
  }
  function href() {
    return "/community/?from=" + encodeURIComponent(location.pathname + location.search) + "&t=" + encodeURIComponent(pageTitle());
  }

  var compact = /^\/(apps|tools|gacha|village|stories\/[^/]+\/games)\//.test(p);
  var css =
    ".arst-board-fab{position:fixed;left:14px;bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:2147483000;display:inline-flex;align-items:center;gap:8px;" +
    "padding:10px 15px 10px 12px;border-radius:999px;background:#171816;color:#f3f0e8;text-decoration:none;font:500 13px/1 'IBM Plex Sans Thai',system-ui,sans-serif;" +
    "box-shadow:0 6px 20px rgba(0,0,0,.22);opacity:.92;transition:opacity .2s,transform .2s}" +
    ".arst-board-fab:hover{opacity:1;transform:translateY(-2px)}" +
    ".arst-board-fab svg{width:18px;height:18px;flex:none}" +
    ".arst-board-fab.compact{padding:10px;opacity:.7;bottom:calc(96px + env(safe-area-inset-bottom,0px))}.arst-board-fab.compact span{display:none}" +
    "@media (max-width:600px){.arst-board-fab{padding:10px}.arst-board-fab span{display:none}}" +
    "@media print{.arst-board-fab{display:none}}" +
    "body.menu-open .arst-board-fab{display:none}";

  function mount() {
    if (document.querySelector(".arst-board-fab")) return;
    var st = document.createElement("style");
    st.textContent = css;
    document.head.appendChild(st);
    var a = document.createElement("a");
    a.className = "arst-board-fab" + (compact ? " compact" : "");
    a.href = href();
    a.title = "แสดงความคิดเห็นเกี่ยวกับหน้านี้";
    a.setAttribute("aria-label", "แสดงความคิดเห็นเกี่ยวกับหน้านี้ — ไปที่ ARSTINLA Community");
    a.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14.5h4.5"/></svg><span>แสดงความคิดเห็น</span>';
    // Title may change after load (single-page tools): refresh the link on click.
    a.addEventListener("click", function () { a.href = href(); });
    document.body.appendChild(a);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
