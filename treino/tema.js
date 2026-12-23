// Tema claro/escuro. Carregado no <head>, sem type="module", para a cor certa valer antes da primeira pintura.
// Sem escolha guardada, segue o aparelho. O CSS só olha para <html data-tema>.
(() => {
  const CHAVE = "treino.tema", FUNDO = { claro: "#F2F4F7", escuro: "#0F141C" }; // FUNDO = --bg do app.css
  const sistema = matchMedia("(prefers-color-scheme: dark)");
  let escolha = "auto";
  try { escolha = localStorage.getItem(CHAVE) || "auto"; } catch { /* sem armazenamento: segue o aparelho */ }
  if (!FUNDO[escolha]) escolha = "auto";

  const emUso = () => escolha === "auto" ? (sistema.matches ? "escuro" : "claro") : escolha;
  const aplicar = () => {
    const tema = emUso();
    document.documentElement.dataset.tema = tema;
    document.querySelector('meta[name="theme-color"]').content = FUNDO[tema]; // barra de status do celular
    document.querySelectorAll("[data-tema-opcao]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.temaOpcao === escolha)));
    document.querySelector("#temaBtn")?.setAttribute("aria-label", tema === "escuro" ? "Usar tema claro" : "Usar tema escuro");
  };
  const escolher = (nova) => {
    escolha = nova;
    try { localStorage.setItem(CHAVE, nova); } catch { /* vale só nesta visita */ }
    aplicar();
  };
  aplicar();
  sistema.addEventListener("change", aplicar);
  document.addEventListener("DOMContentLoaded", () => {
    aplicar();
    document.querySelectorAll("[data-tema-opcao]").forEach((b) => {
      b.onclick = () => escolher(b.dataset.temaOpcao);
    });
    document.querySelector("#temaBtn").onclick = () => escolher(emUso() === "escuro" ? "claro" : "escuro");
  });
})();
