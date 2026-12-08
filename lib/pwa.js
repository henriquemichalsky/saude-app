// Registro do service worker (sw.js na raiz do site) e pré-cache dos arquivos do app,
// para abrir sem conexão. Os dados nunca passam pelo cache do service worker.

export async function registrarSW(swUrl, arquivos = []) {
  if (!("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register(swUrl);
    const pronto = await navigator.serviceWorker.ready;
    const urls = arquivos.map((a) => new URL(a, location.href).href);
    pronto.active?.postMessage({ tipo: "precache", urls });
    return reg;
  } catch {
    return null; // sem service worker o app funciona, só não abre offline
  }
}
