// Tema claro ou escuro. Roda antes do CSS, para a tela não piscar clara ao abrir.
// Escolha guardada só neste aparelho: "auto" (segue o sistema), "claro" ou "escuro".
(() => {
  const CHAVE = "dieta-tema", sistema = matchMedia("(prefers-color-scheme: dark)");
  let escolha = "auto";
  try { escolha = localStorage.getItem(CHAVE) || "auto"; } catch { /* sem armazenamento: segue o sistema */ }
  function aplicar() {
    const escuro = escolha === "escuro" || (escolha === "auto" && sistema.matches);
    document.documentElement.dataset.tema = escuro ? "escuro" : "claro";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", escuro ? "#101411" : "#F3F4EF");
  }
  sistema.addEventListener("change", aplicar);
  window.temaDieta = {
    ler: () => escolha,
    escolher(t) {
      escolha = ["claro", "escuro"].includes(t) ? t : "auto";
      try { localStorage.setItem(CHAVE, escolha); } catch { /* vale até fechar */ }
      aplicar();
    },
  };
  aplicar();
})();
