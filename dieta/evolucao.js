// Evolução da dieta: junta os totais de vários dias em série, médias e frases. Só contas, sem tela nem rede.
import { br } from "../lib/md.js";

export const MACROS = {
  kcal: { nome: "calorias", u: "kcal" }, p: { nome: "proteína", u: "g" },
  c: { nome: "carboidrato", u: "g" }, g: { nome: "gordura", u: "g" },
};
const NUTS = Object.keys(MACROS);
export const PERIODOS = [7, 30, 90];

export function somaDias(data, n) {
  const d = new Date(data + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
/** Os n dias que terminam em `fim`, do mais antigo para o mais novo. */
export const diasAte = (fim, n) => Array.from({ length: n }, (_, i) => somaDias(fim, i - n + 1));

/** Mínimo de cada macro. O que não estiver em metas.md fica null (sem linha e sem contagem). */
export const minimos = (m) => ({ kcal: m.kcal_min ?? null, p: m.piso_proteina ?? null, c: m.carbo_min ?? null, g: m.gordura_min ?? null });

const media = (dias, k) => (dias.length ? dias.reduce((t, d) => t + d.total[k], 0) / dias.length : null);

/** Junta dias em barras. 90 dias não cabem no celular: viram médias de 7 dias, contadas do fim para o começo. */
function barras(dias, porSemana) {
  const grupos = [];
  if (porSemana) for (let fim = dias.length; fim > 0; fim -= 7) grupos.unshift(dias.slice(Math.max(0, fim - 7), fim));
  else dias.forEach((d) => grupos.push([d]));
  return grupos.map((g) => {
    const com = g.filter((d) => d.total);
    return { ini: g[0].data, fim: g.at(-1).data, registrados: com.length,
      total: com.length ? Object.fromEntries(NUTS.map((k) => [k, media(com, k)])) : null };
  });
}

/**
 * dias: 2n dias seguidos, [{ data, total: { kcal, p, c, g } | null }]; null = sem registro (nunca conta como zero).
 * A segunda metade é o período mostrado; a primeira só serve de comparação.
 */
export function evolucao(dias, metas, n) {
  const atual = dias.slice(-n), com = atual.filter((d) => d.total), antes = dias.slice(0, -n).filter((d) => d.total);
  const min = minimos(metas);
  const macros = Object.fromEntries(NUTS.map((k) => [k, {
    min: min[k], media: media(com, k), antes: antes.length >= 3 ? media(antes, k) : null,
    bateu: min[k] == null ? null : com.filter((d) => d.total[k] >= min[k]).length,
  }]));
  const r = { n, porSemana: n > 31, registrados: com.length, macros, barras: barras(atual, n > 31) };
  r.frases = Object.fromEntries(NUTS.map((k) => [k, frase(r, k)]));
  r.falta = maisFalta(r);
  return r;
}

const dias = (x) => `${x} dia${x === 1 ? "" : "s"}`;

/** Responde "estou batendo o mínimo?" e "está subindo ou caindo?". */
export function frase(r, k) {
  const { nome, u } = MACROS[k], m = r.macros[k], N = r.registrados;
  if (!N) return `Nenhum dia registrado nos últimos ${r.n} dias.`;
  let t = "";
  if (m.bateu != null) t = N === 1 ? `Você ${m.bateu ? "bateu" : "não bateu"} o mínimo de ${nome} no único dia registrado. `
    : `Você bateu o mínimo de ${nome} em ${m.bateu} de ${dias(N)} registrados. `;
  t += `Média de ${br(m.media, 0)} ${u} por dia`;
  if (N < 3 || m.antes == null || !(m.antes > 0)) return t + ".";
  const dif = (m.media - m.antes) / m.antes;
  const rumo = Math.abs(dif) < 0.03 ? "estável" : dif > 0 ? "subindo" : "caindo";
  return `${t}, ${rumo}: nos ${r.n} dias anteriores era ${br(m.antes, 0)} ${u}.`;
}

/** Macro que mais vezes ficou abaixo do mínimo. */
function maisFalta(r) {
  if (r.registrados < 3) return "";
  const lista = NUTS.filter((k) => r.macros[k].bateu != null).map((k) => [k, r.registrados - r.macros[k].bateu]);
  if (!lista.length) return "";
  const pior = Math.max(...lista.map(([, f]) => f));
  if (!pior) return "Todos os mínimos foram batidos em todos os dias registrados.";
  const nomes = lista.filter(([, f]) => f === pior).map(([k]) => MACROS[k].nome);
  const juntos = nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0];
  return `O que mais falta: ${juntos}, abaixo do mínimo em ${dias(pior)}.`;
}
