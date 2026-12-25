// Gráfico de linha em SVG, sem bibliotecas. Tocar ou arrastar mostra o valor do ponto numa linha fixa
// acima do gráfico (o dedo não cobre o número). Os valores também ficam numa tabela, para leitor de tela.

const NS = "http://www.w3.org/2000/svg";
const el = (tag, attrs, pai) => { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); pai?.appendChild(e); return e; };
const html = (tag, cls, texto = "") => { const e = document.createElement(tag); e.className = cls; e.textContent = texto; return e; };

/** Marcas "redondas" do eixo (1, 2, 2,5 ou 5 vezes uma potência de 10), cobrindo min e max. */
export function escala(min, max, { zero = false } = {}) {
  const lo = zero ? 0 : min, faixa = max - lo || Math.max(Math.abs(max) * 0.2, 1);
  const base = 10 ** Math.floor(Math.log10(faixa / 3));
  const passo = [1, 2, 2.5, 5, 10].map((f) => f * base).find((p) => faixa / p <= 3.0001);
  const de = Math.max(0, Math.floor(lo / passo) * passo);
  let ate = Math.ceil(max / passo) * passo;
  if (ate <= de) ate = de + passo;
  const marcas = [];
  for (let i = 0; de + i * passo <= ate + passo / 1e6; i++) marcas.push(Number((de + i * passo).toFixed(6)));
  return { de, ate, marcas };
}

/**
 * pontos: [{ x (número), valor, eixo (texto curto), nome (texto longo), texto (valor escrito), parcial? }], em ordem de x.
 * opções: titulo, eixoY(v) formata a marca, zero = eixo começa em 0.
 */
export function graficoLinha(alvo, pontos, { titulo, eixoY = String, zero = false }) {
  // mesmos dados (a tela só foi relida): mantém o gráfico, o ponto escolhido e a tabela aberta
  const chave = JSON.stringify([titulo, pontos]);
  if (alvo._chave === chave) return;
  alvo._chave = chave;
  alvo._observador?.disconnect();
  alvo._visto?.disconnect();
  alvo.replaceChildren();
  const leitura = html("div", "g-leitura num"), area = html("div", "g-area");
  leitura.append(html("b", ""), html("span", "mute"));
  alvo.append(leitura, area);
  let atual = pontos.length - 1, largura = 0, posX = [], marcador = null, posY = [];

  const mostrar = (i) => {
    atual = i;
    leitura.children[0].textContent = pontos[i].texto;
    leitura.children[1].textContent = pontos[i].nome;
    if (marcador) { marcador.guia.setAttribute("x1", posX[i]); marcador.guia.setAttribute("x2", posX[i]); marcador.bola.setAttribute("cx", posX[i]); marcador.bola.setAttribute("cy", posY[i]); }
  };

  const desenhar = () => {
    const W = largura, H = 180, m = { t: 12, r: 14, b: 26, l: 46 };
    const vals = pontos.map((p) => p.valor), { de, ate, marcas } = escala(Math.min(...vals), Math.max(...vals), { zero });
    const x0 = pontos[0].x, dx = pontos.at(-1).x - x0;
    posX = pontos.map((p) => dx ? m.l + 6 + ((p.x - x0) / dx) * (W - m.l - m.r - 6) : (m.l + W - m.r) / 2);
    const y = (v) => m.t + (1 - (v - de) / (ate - de)) * (H - m.t - m.b);
    posY = vals.map(y);
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: "img", "aria-label": titulo,
      class: "g-svg " + (marcador ? "parado" : "espera") + (dx ? "" : " unico") }); // redesenho por mudança de largura não anima de novo
    const t = (i) => dx ? (pontos[i].x - x0) / dx : 0;
    for (const v of marcas) {
      el("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: "g-grade" }, svg);
      el("text", { x: m.l - 8, y: y(v) + 4, "text-anchor": "end", class: "g-txt" }, svg).textContent = eixoY(v);
    }
    // rótulos do eixo X: do último para o primeiro, pulando os que ficariam colados
    let livre = Infinity;
    for (let i = pontos.length - 1; i >= 0; i--) {
      if (livre - posX[i] < 48) continue;
      livre = posX[i];
      el("text", { x: Math.min(posX[i], W - 18), y: H - 6, "text-anchor": "middle", class: "g-txt" }, svg).textContent = pontos[i].eixo;
    }
    const guia = el("line", { y1: m.t, y2: H - m.b, class: "g-guia" }, svg);
    for (let i = 1; i < pontos.length; i++)
      el("path", { d: `M${posX[i - 1]},${posY[i - 1]}L${posX[i]},${posY[i]}`, pathLength: pontos[i].parcial ? null : 1,
        class: "g-linha" + (pontos[i].parcial ? " parcial" : ""), style: `--t:${t(i - 1)};--d:${t(i) - t(i - 1)}` }, svg);
    pontos.forEach((_, i) => el("circle", { cx: posX[i], cy: posY[i], r: 3.5, class: "g-ponto", style: `--t:${t(i)}` }, svg));
    marcador = { guia, bola: el("circle", { r: 6.5, class: "g-atual" }, svg) };
    area.replaceChildren(svg);
    mostrar(atual);
  };

  const perto = (ev) => {
    const px = ev.clientX - area.getBoundingClientRect().left;
    mostrar(posX.reduce((m, x, i) => Math.abs(x - px) < Math.abs(posX[m] - px) ? i : m, 0));
  };
  area.addEventListener("pointerdown", perto);
  area.addEventListener("pointermove", perto);

  const det = html("details", "g-tabela"), tab = html("table", "num");
  det.append(html("summary", "mute", "Ver em tabela"), tab);
  for (const p of [...pontos].reverse()) { const tr = tab.insertRow(); tr.insertCell().textContent = p.nome; tr.insertCell().textContent = p.texto; }
  alvo.append(det);

  alvo._observador = new ResizeObserver(() => { const w = Math.round(area.clientWidth); if (w && w !== largura) { largura = w; desenhar(); } });
  alvo._observador.observe(area);
  // a animação espera o gráfico aparecer acima do menu; ao trocar de tela e voltar, o CSS recomeça e espera de novo
  alvo._visto = new IntersectionObserver(([e]) => area.firstChild?.classList.toggle("espera", !e.isIntersecting), { threshold: 0.7, rootMargin: "0px 0px -100px" });
  alvo._visto.observe(area);
}
