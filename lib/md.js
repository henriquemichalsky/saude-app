// Utilidades genéricas para registros em markdown (dieta, treino e o que vier).
// Sem dependências; funciona no navegador e no Node (ES modules).

export class RegraErro extends Error {
  constructor(msg) { super(msg); this.name = "RegraErro"; }
}

/** Minúsculas, sem acento, sem espaços nas pontas (equivale ao norm do dieta.py). */
export function norm(s) {
  return String(s ?? "").normalize("NFKD").replace(/\p{Mn}/gu, "").toLowerCase().trim();
}

/** Lê número no formato brasileiro (1,5). Vazio, "n/d", "-" e "?" viram null. */
export function num(s) {
  const t = String(s ?? "").replace(/≈/g, "").trim();
  if (["", "n/d", "-", "?"].includes(t.toLowerCase())) return null;
  const v = t.replace(/,/g, ".");
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v)) throw new RegraErro(`número inválido: '${t}'`);
  return parseFloat(v);
}

/** Arredonda como o Python (meio para o par). */
export function pyRound(x) {
  const r = Math.round(x);
  if (Math.abs(x % 1) === 0.5) return 2 * Math.round(x / 2);
  return r;
}

/**
 * Igual ao f"{x:.{casas}f}" do Python: usa o valor binário exato e, só no empate
 * exato, arredonda para o dígito par (o toFixed do JS arredonda o empate para cima).
 */
export function fixo(x, casas) {
  const neg = x < 0 || Object.is(x, -0);
  const ax = Math.abs(x);
  const exato = ax.toFixed(Math.min(100, casas + 60));
  const [i, d] = exato.split(".");
  const resto = d.slice(casas);
  let s = ax.toFixed(casas);
  if (/^50*$/.test(resto)) {
    // empate exato: toFixed escolheu o maior; o Python escolhe o par
    const truncado = casas ? `${i}.${d.slice(0, casas)}` : i;
    const ultimo = Number(truncado.replace(".", "").slice(-1));
    if (ultimo % 2 === 0) s = truncado;
  }
  return { s, neg };
}

/** Formata no padrão brasileiro (1.234,5). milhar=false omite o ponto de milhar. */
export function br(x, casas = 1, milhar = true) {
  if (x === null || x === undefined) return "?";
  const { s, neg } = fixo(x, casas);
  let [int, dec] = s.split(".");
  if (milhar) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (neg ? "-" : "") + int + (dec ? "," + dec : "");
}

export const kc = (x) => br(x, 0);

/** Como o str.splitlines() do Python: aceita \n, \r\n e \r; sem linha vazia no fim. */
export function linhas(text) {
  const l = String(text).split(/\r\n|\r|\n/);
  if (l.length && l[l.length - 1] === "") l.pop();
  return l;
}

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function checkDate(d) {
  if (!DATE_RE.test(d || "")) throw new RegraErro(`data inválida: '${d}' (use AAAA-MM-DD)`);
  const [y, m, dd] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, dd));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== dd) {
    throw new RegraErro(`data inválida: '${d}' (use AAAA-MM-DD)`);
  }
  return d;
}

/** Data local de hoje em AAAA-MM-DD. */
/** Dia da dieta: antes da hora de virada (06:00) ainda conta como o dia anterior. */
export const VIRADA_DIA = 6;
export function diaDaDieta(agora = new Date(), virada = VIRADA_DIA) {
  return hojeISO(new Date(new Date(agora).getTime() - virada * 3600e3));
}

export function hojeISO(agora = new Date()) {
  const x = new Date(agora);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
}

/** Dias entre duas datas AAAA-MM-DD (b - a). */
export function diasEntre(a, b) {
  const t = (d) => { const [y, m, dd] = d.split("-").map(Number); return Date.UTC(y, m - 1, dd); };
  return Math.round((t(b) - t(a)) / 864e5);
}

export function splitFrontMatter(text) {
  if (!text.startsWith("---")) return [{}, text];
  const parts = text.split("\n");
  const fm = {};
  for (let i = 1; i < parts.length; i++) {
    const line = parts[i];
    if (line.trim() === "---") return [fm, parts.slice(i + 1).join("\n")];
    const k = line.indexOf(":");
    if (k >= 0) fm[line.slice(0, k).trim()] = line.slice(k + 1).trim();
  }
  throw new RegraErro("cabeçalho '---' sem fechamento");
}

export function joinFrontMatter(fm) {
  const keys = Object.keys(fm);
  if (!keys.length) return "";
  return "---\n" + keys.map((k) => `${k}: ${fm[k]}\n`).join("") + "---\n";
}

/** Troca valores do cabeçalho sem mexer no resto do arquivo. */
export function setFrontMatter(text, updates) {
  const [fm, body] = splitFrontMatter(text);
  Object.assign(fm, updates);
  return joinFrontMatter(fm) + body;
}

const SEP_RE = /^\s*\|[\s:|-]+\|\s*$/;

/** Devolve [linha, objeto] para cada linha de cada tabela markdown do texto. */
export function parseTables(text) {
  const lines = linhas(text);
  const out = [];
  let i = 0;
  const cellsOf = (l) => l.trim().replace(/^\|+|\|+$/g, "").split("|");
  while (i < lines.length) {
    if (lines[i].trimStart().startsWith("|") && i + 1 < lines.length && SEP_RE.test(lines[i + 1])) {
      const header = cellsOf(lines[i]).map(norm);
      i += 2;
      while (i < lines.length && lines[i].trimStart().startsWith("|")) {
        const cells = cellsOf(lines[i]).map((c) => c.trim());
        while (cells.length < header.length) cells.push("");
        const row = {};
        header.forEach((h, j) => { row[h] = cells[j]; });
        out.push([i + 1, row]);
        i++;
      }
    } else i++;
  }
  return out;
}

/** Idade em anos completos numa data. */
export function idade(nascimento, hoje) {
  if (!nascimento) return null;
  const [ny, nm, nd] = nascimento.split("-").map(Number);
  const [hy, hm, hd] = hoje.split("-").map(Number);
  return hy - ny - ((hm < nm || (hm === nm && hd < nd)) ? 1 : 0);
}
