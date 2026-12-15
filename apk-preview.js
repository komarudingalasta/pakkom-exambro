(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const form = byId("preview");
  const status = byId("status");
  const mode = () => form.elements.mode.value;
  function refresh() {
    for (const key of ["code", "link", "web"]) {
      byId(key + "Panel").hidden = mode() !== key;
    }
    status.textContent = "";
  }
  function report(ok, message) {
    status.dataset.ok = String(ok);
    status.textContent = message;
  }
  form.addEventListener("input", refresh);
  form.addEventListener("change", event => {
    if (event.target.name === "mode") refresh();
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (mode() === "web") return report(true, "Simulasi berhasil. Portal siap untuk login.");
    if (mode() === "link") {
      const link = byId("link").value.trim();
      const ok = /^https:\/\//i.test(link) && !!PakKomApkAccess.validateUrl(link);
      return report(ok, ok ? "Format HTTPS valid. Tujuan belum diuji." : "Gunakan alamat HTTPS tanpa kredensial.");
    }
    const input = byId("code");
    const code = PakKomApkAccess.normalize(input.value);
    input.value = code;
    if (!PakKomApkAccess.validCode(code)) return report(false, "Masukkan enam huruf atau angka.");
    const messages = {
      MTK926: "Simulasi berhasil. Kode aktif.",
      EXP123: "Kode sudah kedaluwarsa.",
      OFF123: "Kode dinonaktifkan admin.",
      FUT123: "Ujian belum dimulai."
    };
    report(code === "MTK926", messages[code] || "Kode tidak ditemukan.");
  });
  byId("reset").onclick = () => {
    HTMLFormElement.prototype.reset.call(form);
    refresh();
    byId("code").focus();
  };
  window.addEventListener("pageshow", refresh);
  refresh();
})();
