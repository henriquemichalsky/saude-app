// Motor da dieta: lê os textos markdown, soma, sugere e reescreve o bloco automático.
// Porte fiel do dieta.py. Funções puras sobre texto; quem lê e grava arquivos é o servico.js.
import {
  RegraErro, norm, num, br, kc, fixo, pyRound, linhas, checkDate, diasEntre,
  splitFrontMatter, joinFrontMatter, parseTables, idade,
} from "../lib/md.js";

export { RegraErro };
export const NUTS = ["kcal", "p", "c", "g"];
export const BASES = { "100g": ["g", 100], "100ml": ["ml", 100], un: ["un", 1] };
export const ORIGEM_VALOR = new Set(["rótulo", "tabela", "estimado", "calculado"]);
export const ORIGEM_QTD = new Set(["pesado", "estimado", "unidade"]);
const STATUS = new Set(["ok", "marca", "pendente"]);
export const AUTO_START = "<!-- auto:inicio (gerado por dieta.py; não editar à mão) -->";
export const AUTO_END = "<!-- auto:fim -->";

const semZero = (s) => (s.endsWith(",0") ? s.slice(0, -2) : s);
const unicos = (lst) => [...new Set(lst)];

// ---------------------------------------------------------------- alimentos

export const FOOD_FILES = ["alimentos.md", "catalogo-locais.md"];

/** arquivos: lista de [nome, texto|null], na ordem de FOOD_FILES. */
export function loadFoods(arquivos) {
  const foods = new Map();
  for (const [fname, text] of arquivos) {
    if (text == null) continue;
    for (const [lineno, row] of parseTables(text)) {
      if (!("id" in row) || !("kcal" in row)) continue;
      const where = `${fname}:${lineno}`;
      const fid = row.id.trim();
      if (!fid) continue;
      if (foods.has(fid)) throw new RegraErro(`${where}: id repetido '${fid}' (já em ${foods.get(fid).arquivo})`);
      const base = (row.base ?? "").trim();
      if (!(base in BASES)) throw new RegraErro(`${where}: base '${base}' inválida (use 100g, 100ml ou un)`);
      const origem = norm(row.origem ?? "").replace("rotulo", "rótulo");
      if (!ORIGEM_VALOR.has(origem)) throw new RegraErro(`${where}: origem '${row.origem}' inválida`);
      const status = norm(row.status ?? "ok") || "ok";
      if (!STATUS.has(status)) throw new RegraErro(`${where}: status '${status}' inválido`);
      const fonte = (row.fonte ?? "").trim();
      if (status !== "pendente" && !fonte) throw new RegraErro(`${where}: '${fid}' sem fonte; marque como pendente ou cite a fonte`);
      const vals = Object.fromEntries(NUTS.map((k) => [k, num(row[k])]));
      if (status !== "pendente" && vals.kcal === null) throw new RegraErro(`${where}: '${fid}' sem kcal; marque como pendente`);
      foods.set(fid, { id: fid, nome: row.nome ?? fid, base, ...vals, origem, status, fonte, arquivo: where });
    }
  }
  return foods;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export function searchFoods(foods, term, limit = 20) {
  const tokens = norm(term).replaceAll("-", " ").split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const scored = [];
  for (const f of foods.values()) {
    const hay = norm(`${f.nome} ${f.id.replaceAll("-", " ")}`);
    if (!tokens.every((t) => hay.includes(t))) continue;
    const words = hay.split(/\s+/).filter(Boolean);
    let score = tokens.reduce((s, t) => s + (words.some((w) => w.startsWith(t)) ? 2 : 1), 0);
    score += norm(f.nome).startsWith(tokens[0]) ? 3 : 0;
    score -= f.status === "pendente" ? 2 : 0;
    scored.push([-score, [...f.nome].length, f.nome, f]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || cmp(a[2], b[2]));
  return scored.slice(0, limit).map((s) => s[3]);
}

export const SECAO_NOVOS = "## Cadastrados pelo app";

/** id a partir do nome: minúsculas, sem acento, hífens. */
export function slug(nome) {
  return norm(nome).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "alimento";
}

/**
 * Acrescenta um alimento novo ao alimentos.md, numa seção própria no fim do arquivo.
 * Regra: número sem origem não entra (fonte obrigatória, kcal obrigatória).
 * f = { nome, base, kcal, p, c, g, origem, fonte }; foods = catálogo atual (para não repetir id).
 */
export function addFoodText(texto, f, foods) {
  const limpa = (s) => String(s ?? "").replace(/[|\r\n]/g, "/").trim();
  const nome = limpa(f.nome);
  if (!nome) throw new RegraErro("dê um nome ao alimento");
  if (!(f.base in BASES)) throw new RegraErro("base inválida (use 100g, 100ml ou un)");
  const origem = norm(f.origem).replace("rotulo", "rótulo");
  if (!ORIGEM_VALOR.has(origem)) throw new RegraErro("origem inválida");
  const fonte = limpa(f.fonte);
  if (!fonte) throw new RegraErro("alimento sem fonte não entra: cite a TBCA (código), o rótulo ou outra tabela");
  const vals = NUTS.map((k) => {
    const v = f[k] === "" || f[k] === null || f[k] === undefined ? null : typeof f[k] === "number" ? f[k] : num(f[k]);
    if (v !== null && (!Number.isFinite(v) || v < 0)) throw new RegraErro(`valor inválido em ${k.toUpperCase()}`);
    return v;
  });
  if (vals[0] === null) throw new RegraErro("falta a kcal");
  for (const x of foods.values()) if (norm(x.nome) === norm(nome)) throw new RegraErro(`'${nome}' já existe (id ${x.id})`);
  let id = slug(f.id || nome), n = 2;
  while (foods.has(id)) id = `${slug(f.id || nome)}-${n++}`;
  const celula = (v) => (v === null ? "" : semZero(br(v, 2, false).replace(/0$/, "")));
  const linha = `| ${id} | ${nome} | ${f.base} | ${NUTS.map((_, i) => celula(vals[i])).join(" | ")} | ${origem} | ok | ${fonte} |`;
  let t = (texto ?? "# Alimentos\n").replace(/\n+$/, "");
  if (!t.includes(SECAO_NOVOS)) {
    t += `\n\n${SECAO_NOVOS}\n\n| id | nome | base | kcal | P | C | G | origem | status | fonte |\n|---|---|---|---|---|---|---|---|---|---|`;
  } else if (!t.slice(t.lastIndexOf(SECAO_NOVOS)).split("\n").at(-1).startsWith("|")) {
    throw new RegraErro(`a seção "${SECAO_NOVOS}" precisa ser a última do alimentos.md`);
  }
  return { texto: `${t}\n${linha}\n`, id };
}

export const foodsOrdenados =(foods) => [...foods.values()].sort((a, b) => cmp(a.nome, b.nome));

// ---------------------------------------------------------------- itens e dias

export function itemToLine(item) {
  if (item.erro && item.raw) return `- ${item.raw}`;
  // milhar=false: no dieta.py, 1000 g virava "1.000 g" e era relido como 1 g.
  const q = semZero(br(item.qtd, 1, false));
  const parts = [item.inline ? `@${item.inline.nome}` : item.ref, `${q} ${item.unidade}`, item.origem_qtd];
  if (item.inline) {
    const vals = NUTS.map((k) => (item.inline[k] !== null ? semZero(br(item.inline[k], 1, false)) : "")).join(";");
    parts.push(`${item.inline.base === "100g" ? "por100g" : "porun"}=${vals}`);
    parts.push(`origem=${item.inline.origem}`);
    parts.push(`fonte=${item.inline.fonte}`);
  }
  if (item.nota) parts.push(item.nota);
  return "- " + parts.join(" | ");
}

export function parseQty(s) {
  const m = /^\s*([\d.,]+)\s*(g|ml|un)?\s*$/.exec(s ?? "");
  if (!m) throw new RegraErro(`quantidade inválida: '${s}' (ex.: 120 g, 300 ml, 1 un)`);
  return [num(m[1]), m[2] || "un"];
}

export function parseItem(text) {
  const raw = text.trim();
  const parts = raw.split("|").map((p) => p.trim());
  try {
    if (parts.length < 2) throw new RegraErro("faltou a quantidade (formato: id | 100 g)");
    const ref = parts[0];
    const [qtd, unidade] = parseQty(parts[1]);
    let origem_qtd = unidade === "un" ? "unidade" : "pesado";
    const nota = [];
    const kv = {};
    let inline = null;
    for (const p of parts.slice(2)) {
      const k = p.includes("=") ? p.split("=")[0].trim() : null;
      if (ORIGEM_QTD.has(norm(p))) origem_qtd = norm(p);
      else if (k && ["por100g", "porun", "origem", "fonte"].includes(k)) kv[k] = p.slice(p.indexOf("=") + 1).trim();
      else if (p) nota.push(p);
    }
    if (ref.startsWith("@")) {
      const per = "por100g" in kv ? "por100g" : "porun" in kv ? "porun" : null;
      if (!per) throw new RegraErro("item avulso precisa de por100g=kcal;P;C;G ou porun=kcal;P;C;G");
      const vals = kv[per].split(";");
      if (vals.length !== 4) throw new RegraErro(`${per} precisa de 4 valores: kcal;P;C;G`);
      if (!kv.fonte) throw new RegraErro("item avulso sem fonte=... (regra: número sem origem não entra)");
      const origem = norm(kv.origem ?? "estimado").replace("rotulo", "rótulo");
      if (!ORIGEM_VALOR.has(origem)) throw new RegraErro(`origem '${origem}' inválida`);
      inline = { nome: ref.slice(1).trim(), base: per === "por100g" ? "100g" : "un" };
      NUTS.forEach((k, i) => { inline[k] = num(vals[i]); });
      Object.assign(inline, { origem, fonte: kv.fonte });
      if (inline.kcal === null) throw new RegraErro("item avulso sem kcal");
    }
    return { ref, qtd, unidade, origem_qtd, nota: nota.join(" | "), inline, erro: "", raw };
  } catch (e) {
    if (!(e instanceof RegraErro)) throw e;
    return { ref: parts[0] ?? "", qtd: 0, unidade: "", origem_qtd: "", nota: "", inline: null, erro: e.message, raw };
  }
}

export function mealFromHeading(h) {
  h = h.trim();
  let plano = false;
  if (norm(h).startsWith("plano:")) { plano = true; h = h.slice(h.indexOf(":") + 1).trim(); }
  const m = /^(\d{1,2}:\d{2})\s+(.*)$/.exec(h);
  if (m) return { nome: m[2].trim(), hora: m[1], plano, items: [], notas: [] };
  return { nome: h, hora: "", plano, items: [], notas: [] };
}

export function mealHeading(m) {
  const h = `${m.hora} ${m.nome}`.trim();
  return m.plano ? `## Plano: ${h}` : `## ${h}`;
}

export function dayToText(day, resumo = "") {
  const out = Object.keys(day.fm).length ? [joinFrontMatter(day.fm).replace(/\n+$/, "")] : [];
  out.push(`# ${day.titulo}`, "", ...day.pre);
  for (const m of day.meals) {
    out.push(mealHeading(m), ...m.items.map(itemToLine), ...m.notas, "");
  }
  if (resumo) out.push(AUTO_START, resumo.replace(/\s+$/, ""), AUTO_END, "");
  return out.join("\n");
}

export function findMeal(day, x) {
  if (typeof x === "number") {
    const m = day.meals.at(x);
    if (!m || x >= day.meals.length || x < -day.meals.length) throw new RegraErro("list index out of range");
    return m;
  }
  const alvo = norm(x);
  let hits = day.meals.filter((m) => norm(m.nome) === alvo);
  if (!hits.length) hits = day.meals.filter((m) => norm(m.nome).startsWith(alvo));
  if (hits.length !== 1) throw new RegraErro(`refeição '${x}' ${hits.length ? "ambígua" : "não encontrada"}`);
  return hits[0];
}

export function parseMeals(body) {
  let titulo = "", cur = null, inAuto = false;
  const pre = [], meals = [];
  for (const line of linhas(body)) {
    const s = line.trim();
    if (s.startsWith("<!-- auto:inicio")) { inAuto = true; continue; }
    if (s === AUTO_END) { inAuto = false; continue; }
    if (inAuto) continue;
    if (line.startsWith("# ") && !titulo && !meals.length) { titulo = line.slice(2).trim(); continue; }
    if (line.startsWith("## ")) { cur = mealFromHeading(line.slice(3)); meals.push(cur); continue; }
    if (cur === null) { if (s || pre.length) pre.push(line); }
    else if (s.startsWith("- ")) cur.items.push(parseItem(s.slice(2)));
    else if (s) cur.notas.push(line);
  }
  while (pre.length && !pre[pre.length - 1].trim()) pre.pop();
  if (pre.length) pre.push("");
  return { titulo, pre, meals };
}

export function parseDay(text) {
  const [fm, body] = splitFrontMatter(text);
  const { titulo, pre, meals } = parseMeals(body);
  return { fm, titulo, pre, meals };
}

// ---------------------------------------------------------------- cálculo

const zero = () => ({ kcal: 0, p: 0, c: 0, g: 0 });
const somar = (a, b) => Object.fromEntries(NUTS.map((k) => [k, a[k] + (b[k] || 0)]));

export function computeItem(item, foods) {
  const r = { ref: item.ref, qtd: item.qtd, unidade: item.unidade, origem_qtd: item.origem_qtd,
    nota: item.nota, linha: itemToLine(item).slice(2), erro: item.erro, faltando: [], ...zero() };
  if (item.erro) { r.nome = item.raw; return r; }
  let f;
  if (item.inline) {
    f = { id: item.ref, ...item.inline, status: "ok", arquivo: "avulso" };
  } else {
    f = foods.get(item.ref);
    if (!f) { Object.assign(r, { nome: item.ref, erro: `'${item.ref}' não está em alimentos.md nem no catálogo` }); return r; }
  }
  Object.assign(r, { nome: f.nome, origem_valor: f.origem, status: f.status, fonte: f.fonte });
  if (item.inline) r.avulso = { base: item.inline.base, kcal: item.inline.kcal, p: item.inline.p, c: item.inline.c, g: item.inline.g, origem: item.inline.origem, fonte: item.inline.fonte };
  if (f.status === "pendente") { r.erro = `'${f.nome}' está pendente de fonte; mande o rótulo ou cite tabela online`; return r; }
  const [unitNeeded, div] = BASES[f.base];
  if (item.unidade !== unitNeeded) { r.erro = `'${f.nome}' é por ${f.base}; use a unidade ${unitNeeded}`; return r; }
  const fator = item.qtd / div;
  for (const k of NUTS) {
    if (f[k] === null || f[k] === undefined) { r.faltando.push(k); r[k] = 0; }
    else r[k] = f[k] * fator;
  }
  return r;
}

/**
 * Metas vêm de dieta/metas.md; altura e nascimento de perfil.md (comum à dieta e ao treino).
 * Se perfil.md não existir, usa os campos antigos de metas.md.
 */
export function loadMetas(metasText, perfilText = null) {
  const [fm] = splitFrontMatter(metasText);
  const [pf] = perfilText ? splitFrontMatter(perfilText) : [{}];
  const metas = {};
  for (const [k, v] of Object.entries(fm)) if (k !== "ajuste" && k !== "nascimento") metas[k] = num(v);
  metas.ajuste = (fm.ajuste ?? "").split(",").map((a) => a.trim()).filter(Boolean);
  metas.nascimento = fm.nascimento || null;
  if ("altura_m" in pf) metas.altura_m = num(pf.altura_m);
  if ("nascimento" in pf) metas.nascimento = pf.nascimento || null;
  if (pf.nome) metas.nome = String(pf.nome).trim();
  return metas;
}

/** Grava altura e nascimento no cabeçalho de perfil.md, sem mexer no resto. */
export function setPerfilText(perfilText, altura_m, nascimento, hoje) {
  if (!(altura_m >= 1.0 && altura_m <= 2.5)) throw new RegraErro("altura deve estar entre 1,00 e 2,50 m");
  if (checkDate(nascimento) >= hoje) throw new RegraErro("data de nascimento no futuro");
  const texto = perfilText ?? "---\n---\n\n# Perfil\n\nDados comuns aos apps de dieta e treino. Editados pelo app.\n";
  const [fm, body] = splitFrontMatter(texto);
  fm.altura_m = fixo(altura_m, 2).s;
  fm.nascimento = nascimento;
  return joinFrontMatter(fm) + body;
}

export const resumoTxt = (t) => `${kc(t.kcal)} kcal | ${br(t.p)} P | ${br(t.c)} C | ${br(t.g)} G`;

const get = (o, k, d) => (k in o ? o[k] : d);

export function analyze(day, foods, metas) {
  const meta = num(day.fm.meta_kcal) || metas.meta_kcal;
  const piso = num(day.fm.piso_proteina) || metas.piso_proteina;
  const mealsOut = [];
  let consumido = zero(), planejado = zero();
  const contagem = { pesado: 0, estimado: 0, unidade: 0 };
  const erros = [], faltando = [], marcas = [];
  day.meals.forEach((m, mi) => {
    const itens = m.items.map((i) => computeItem(i, foods));
    let tot = zero();
    itens.forEach((it, ii) => {
      if (it.erro) { erros.push(`${m.nome}, item ${ii + 1}: ${it.erro}`); return; }
      tot = somar(tot, it);
      if (it.faltando.length) faltando.push(`${it.nome} (${it.faltando.map((x) => x.toUpperCase()).join(", ")})`);
      if (it.status === "marca" && !m.plano) marcas.push(it.nome);
      if (!m.plano) contagem[it.origem_qtd] += 1;
    });
    if (m.plano) planejado = somar(planejado, tot);
    else consumido = somar(consumido, tot);
    mealsOut.push({ idx: mi, nome: m.nome, hora: m.hora, plano: m.plano, itens, total: tot, notas: m.notas });
  });
  const projetado = somar(consumido, planejado);
  const falta = { kcal: meta - consumido.kcal, p: piso - consumido.p };
  const gap = meta - projetado.kcal;
  const alertas = [];
  const temPlano = day.meals.some((m) => m.plano);
  const ref = temPlano ? projetado : consumido;
  if (temPlano && ref.p < piso) alertas.push(`Proteína projetada ${br(ref.p)} g abaixo do piso de ${kc(piso)} g.`);
  if (ref.p > get(metas, "teto_proteina_ref", 999)) alertas.push(`Proteína ${br(ref.p)} g acima da referência de ${kc(metas.teto_proteina_ref)} g (não é limite de segurança).`);
  if (temPlano && !(get(metas, "gordura_min", 0) <= projetado.g && projetado.g <= get(metas, "gordura_max", 999))) {
    alertas.push(`Gordura projetada ${br(projetado.g)} g fora de ${kc(metas.gordura_min)} a ${kc(metas.gordura_max)} g.`);
  }
  if (faltando.length) alertas.push("Macros não registrados (contados como 0): " + unicos(faltando).join("; ") + ".");
  if (marcas.length) alertas.push("Valor genérico ⚑ (marca não identificada): " + unicos(marcas).join(", ") + ".");
  return { meta_kcal: meta, piso_proteina: piso, refeicoes: mealsOut, consumido, planejado, projetado, falta, gap,
    contagem, erros, alertas, sugestao: suggest(mealsOut, gap, foods, metas, projetado, meta, piso), fechamento: fechamentoDiff(day, consumido) };
}

const round5 = (x) => 5 * pyRound(x / 5);

/** Sugestões opcionais para fechar as calorias mexendo só no que não foi comido. */
/** Sugere ajustes de porção no plano. Nunca derruba um macro abaixo do mínimo nem passa do máximo. */
export function suggest(mealsOut, gap, foods, metas, projetado = null, meta = null, piso = null) {
  const planos = mealsOut.filter((m) => m.plano);
  if (!planos.length) return [];
  const lo = metas.kcal_alvo_min ?? null, hi = metas.kcal_alvo_max ?? null;
  const temFaixa = lo !== null && hi !== null && meta !== null;
  const naFaixa = (resto) => Math.abs(resto) < 50 || (temFaixa && meta - resto >= lo && meta - resto <= hi);
  if (naFaixa(gap)) return [`Plano restante fecha a meta (diferença de ${kc(gap)} kcal). Nada a ajustar.`];
  const min = { p: piso ?? metas.piso_proteina ?? null, c: metas.carbo_min ?? null, g: metas.gordura_min ?? null };
  const max = { p: metas.teto_proteina_ref ?? null, c: null, g: metas.gordura_max ?? null };
  const atual = projetado && metas.carbo_min != null ? { p: projetado.p, c: projetado.c, g: projetado.g } : null; // sem carbo_min: regra antiga (dieta.py)
  const NOME = { p: "proteína", c: "carboidrato", g: "gordura" };
  const out = [], travas = new Set();
  let resto = gap;
  // Cada item de ajuste muda no máximo ±50 % da porção, para não zerar uma refeição.
  for (const fid of metas.ajuste ?? []) {
    const f = foods.get(fid);
    if (!f || !f.kcal) continue;
    for (const m of [...planos].reverse()) {
      for (const it of m.itens) {
        if (naFaixa(resto)) break;
        if (it.ref !== fid || it.erro || !it.qtd) continue;
        const div = BASES[f.base][1], kcalPorUn = f.kcal / div;
        const sobe = resto > 0;
        let lim = sobe ? it.qtd * 1.5 : it.qtd * 0.5;
        if (atual) {
          for (const k of ["p", "c", "g"]) {
            const porUn = (f[k] || 0) / div, teto = sobe ? max[k] : min[k];
            if (!porUn || teto === null) continue;
            const folga = Math.max(0, sobe ? teto - atual[k] : atual[k] - teto) / porUn;
            const l = sobe ? it.qtd + folga : it.qtd - folga;
            if (sobe ? l < lim : l > lim) { lim = l; if ((sobe ? it.qtd + resto / kcalPorUn > l : it.qtd + resto / kcalPorUn < l)) travas.add(k); }
          }
        }
        const alvo = it.qtd + resto / kcalPorUn;
        let n = round5(sobe ? Math.min(alvo, lim) : Math.max(alvo, lim));
        if (sobe && n > lim) n -= 5;
        if (!sobe && n < lim) n += 5;
        if (sobe ? n <= it.qtd : n >= it.qtd) continue;
        const delta = (n - it.qtd) * kcalPorUn;
        resto -= delta;
        if (atual) for (const k of ["p", "c", "g"]) atual[k] += (f[k] || 0) / div * (n - it.qtd);
        const sinal = delta >= 0 ? "+" : "";
        const carbo = metas.carbo_min != null ? `, ${sinal}${br((f.c || 0) * delta / f.kcal)} g C` : "";
        out.push(`Opcional: ${m.nome}, ${f.nome} ${br(it.qtd, 0)} → ${br(n, 0)} ${it.unidade} ` +
          `(${sinal}${kc(delta)} kcal, ${sinal}${br((f.p || 0) * delta / f.kcal)} g P${carbo}).`);
      }
    }
  }
  const porque = travas.size ? ` sem ${gap > 0 ? "passar do máximo" : "ficar abaixo do mínimo"} de ${[...travas].map((k) => NOME[k]).join(" e ")}` : "";
  if (!out.length) return [`${gap > 0 ? "Faltam" : "Sobram"} ${kc(Math.abs(gap))} kcal no plano e não há item de ajuste nas refeições planejadas${porque}.`];
  if (!naFaixa(resto)) out.push(`Mesmo com os ajustes, ${resto > 0 ? "faltam" : "sobram"} ${kc(Math.abs(resto))} kcal${porque}.`);
  return out;
}

export function fechamentoDiff(day, consumido) {
  const snap = day.fm.fechamento;
  if (!snap) return null;
  const m = /^\s*([\d.,]+)\s*kcal\s*\|\s*([\d.,]+)\s*P/.exec(snap.replaceAll(".", ""));
  if (!m) return { texto: snap, dkcal: null, dp: null };
  return { texto: snap, dkcal: consumido.kcal - num(m[1]), dp: consumido.p - num(m[2]) };
}

export function renderResumo(a) {
  const c = a.contagem;
  const lines = ["## Acumulado",
    `- Consumido: ${resumoTxt(a.consumido)}`,
    `- Falta para ${kc(a.meta_kcal)}: ${kc(a.falta.kcal)} kcal | ${br(Math.max(0, a.falta.p))} P (até o piso de ${kc(a.piso_proteina)})`];
  if (a.refeicoes.some((m) => m.plano)) {
    lines.push(`- Plano restante: ${resumoTxt(a.planejado)}`);
    lines.push(`- Projeção do dia: ${resumoTxt(a.projetado)} (diferença para a meta: ${kc(a.gap)} kcal)`);
  }
  lines.push(`- Origem das quantidades: ${c.pesado} pesado, ${c.estimado} estimado, ${c.unidade} por unidade`);
  const f = a.fechamento;
  if (f && f.dkcal !== null && Math.abs(f.dkcal) >= 1) {
    lines.push(`- Recalculado: ${f.dkcal >= 0 ? "+" : ""}${kc(f.dkcal)} kcal desde o fechamento (${f.texto})`);
  }
  lines.push(...a.sugestao.map((s) => `- Sugestão: ${s}`));
  lines.push(...a.alertas.map((s) => `- Alerta: ${s}`));
  lines.push(...a.erros.map((s) => `- ERRO: ${s}`));
  return lines.join("\n");
}

// ---------------------------------------------------------------- arquivos do dia

const DIAS_SEMANA = ["segunda", "terça", "quarta", "quinta", "sexta", "sábado", "domingo"];

export function tituloData(data) {
  checkDate(data);
  const [y, m, d] = data.split("-");
  const wd = (new Date(Date.UTC(+y, +m - 1, +d)).getUTCDay() + 6) % 7;
  return `${d}/${m}/${y} (${DIAS_SEMANA[wd]})`;
}

/** Texto final do dia com o bloco automático recalculado. */
export function salvarDia(day, foods, metas) {
  const analise = analyze(day, foods, metas);
  return { texto: dayToText(day, renderResumo(analise)), analise };
}

export function loadPadrao(text) {
  const k = text.indexOf("\n# Variantes");
  const baseTxt = k >= 0 ? text.slice(0, k) : text;
  const varTxt = k >= 0 ? text.slice(k + "\n# Variantes".length) : "";
  const { meals } = parseMeals(baseTxt);
  const variants = varTxt ? parseMeals("\n" + varTxt).meals : [];
  return { meals, variantes: new Map(variants.map((v) => [norm(v.nome), v])) };
}

/** ctx = { foods, metas, padrao (texto) }. Devolve o texto do dia novo. */
export function novoDia(data, ctx, variantes = [], vazio = false) {
  checkDate(data);
  let meals = [];
  if (!vazio) {
    const p = loadPadrao(ctx.padrao);
    meals = p.meals;
    for (const v of variantes ?? []) {
      const vr = p.variantes.get(norm(v));
      if (!vr) throw new RegraErro(`variante '${v}' não existe em padrao.md`);
      const alvo = meals.findIndex((m) => norm(vr.nome).startsWith(norm(m.nome)));
      if (alvo < 0) throw new RegraErro(`variante '${v}' não corresponde a nenhuma refeição`);
      meals[alvo] = { nome: vr.nome, hora: "", plano: false, items: [...vr.items], notas: [] };
    }
    for (const m of meals) m.plano = true;
  }
  const fm = { data, meta_kcal: kc(ctx.metas.meta_kcal).replaceAll(".", ""),
    piso_proteina: kc(ctx.metas.piso_proteina).replaceAll(".", "") };
  return salvarDia({ fm, titulo: tituloData(data), pre: [], meals }, ctx.foods, ctx.metas).texto;
}

/** Operações sobre o texto de um dia. Cada uma recebe o texto atual e devolve o novo. */
export function opItem(texto, a, ctx) {
  const day = parseDay(texto);
  const item = parseItem(a.linha);
  if (item.erro) throw new RegraErro(item.erro);
  const r = computeItem(item, ctx.foods);
  if (r.erro) throw new RegraErro(r.erro);
  let meal;
  try { meal = findMeal(day, a.refeicao); }
  catch (e) {
    if (typeof a.refeicao === "number") throw e;
    meal = { nome: String(a.refeicao).trim(), hora: a.hora, plano: !!a.plano, items: [], notas: [] };
    day.meals.push(meal);
  }
  meal.items.push(item);
  return salvarDia(day, ctx.foods, ctx.metas).texto;
}

/** Vários itens de uma vez na mesma refeição (um commit só). Se um falhar, nada entra. */
export function opItens(texto, a, ctx) {
  const linhas = Array.isArray(a.linhas) ? a.linhas : [];
  if (!linhas.length) throw new RegraErro("nenhum item para adicionar");
  let t = texto;
  linhas.forEach((linha, i) => {
    try { t = opItem(t, { refeicao: a.refeicao, linha, hora: a.hora, plano: a.plano }, ctx); }
    catch (e) { if (e instanceof RegraErro) throw new RegraErro(`item ${i + 1} (${linha.split("|")[0].trim()}): ${e.message}`); throw e; }
  });
  return t;
}

export function opComi(texto, a, ctx) {
  const day = parseDay(texto);
  const m = findMeal(day, a.idx);
  m.plano = false;
  m.hora = a.horaInformada || m.hora || a.hora;
  return salvarDia(day, ctx.foods, ctx.metas).texto;
}

/** Edita a refeição inteira: nome, hora, comida/plano, ou exclui. */
export function opRefeicao(texto, a, ctx) {
  const day = parseDay(texto);
  const m = findMeal(day, a.idx);
  if (a.acao === "excluir") day.meals.splice(day.meals.indexOf(m), 1);
  else {
    const nome = String(a.nome ?? m.nome).replace(/[\r\n#|]/g, " ").replace(/^\s*plano:\s*/i, "").trim();
    if (!nome) throw new RegraErro("dê um nome à refeição");
    const hora = String(a.hora ?? m.hora ?? "").trim();
    if (hora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(hora)) throw new RegraErro("hora inválida");
    m.nome = nome;
    m.plano = !!a.plano;
    m.hora = m.plano ? "" : hora;
  }
  return salvarDia(day, ctx.foods, ctx.metas).texto;
}

export function opItemEdit(texto, a, ctx) {
  const day = parseDay(texto);
  const meal = findMeal(day, a.idx);
  const it = a.item;
  if (!(it >= 0 && it < meal.items.length)) throw new RegraErro("item não existe mais nesta refeição");
  if (a.acao === "remover") {
    meal.items.splice(it, 1);
    if (!meal.items.length && a.apagar_vazia !== false) day.meals.splice(day.meals.indexOf(meal), 1);
  } else if (a.acao === "qtd") {
    const q = Number(a.qtd);
    if (!Number.isFinite(q) || q < 0) throw new RegraErro("quantidade inválida");
    meal.items[it].qtd = q;
  } else if (a.acao === "trocar") {
    // Troca o alimento do item (e opcionalmente a quantidade). Só alimentos cadastrados.
    const f = ctx.foods.get(a.ref);
    if (!f) throw new RegraErro(`'${a.ref}' não está em alimentos.md nem no catálogo`);
    if (f.status === "pendente") throw new RegraErro(`'${f.nome}' está pendente de fonte`);
    const velho = meal.items[it];
    const unidade = BASES[f.base][0];
    let qtd = a.qtd != null && a.qtd !== "" ? Number(a.qtd) : velho.unidade === unidade ? velho.qtd : NaN;
    if (!Number.isFinite(qtd) || qtd < 0) throw new RegraErro(`informe a quantidade em ${unidade}`);
    const origem_qtd = unidade === "un" ? "unidade" : velho.origem_qtd === "unidade" ? "estimado" : velho.origem_qtd || "estimado";
    meal.items[it] = { ref: f.id, qtd, unidade, origem_qtd, nota: velho.nota || "", inline: null, erro: "", raw: "" };
  } else if (a.acao === "valores") {
    // Corrige kcal/P/C/G de um item avulso. A fonte continua e ganha a data da edição.
    const inl = meal.items[it].inline;
    if (!inl) throw new RegraErro("só itens avulsos têm valores próprios; para os da tabela, troque o alimento");
    const v = a.valores || {};
    const novo = {};
    for (const k of NUTS) {
      const x = v[k] === "" || v[k] == null ? null : Number(v[k]);
      if (x !== null && (!Number.isFinite(x) || x < 0)) throw new RegraErro(`valor inválido em ${k.toUpperCase()}`);
      novo[k] = x;
    }
    if (novo.kcal === null) throw new RegraErro("kcal é obrigatório");
    const mudou = NUTS.some((k) => novo[k] !== inl[k]);
    if (mudou) {
      Object.assign(inl, novo);
      const marca = `valores editados no app em ${a.hoje}`;
      inl.fonte = (inl.fonte || "").replace(/; valores editados no app em [\d/-]+$/, "") + "; " + marca;
    }
  } else if (a.acao === "origem") {
    if (!ORIGEM_QTD.has(a.origem)) throw new RegraErro("origem inválida");
    meal.items[it].origem_qtd = a.origem;
  } else throw new RegraErro("ação desconhecida");
  return salvarDia(day, ctx.foods, ctx.metas).texto;
}

export function opFechar(texto, a, ctx) {
  const day = parseDay(texto);
  const an = analyze(day, ctx.foods, ctx.metas);
  if (an.erros.length) throw new RegraErro("corrija os erros antes de fechar: " + an.erros.join("; "));
  const c = an.consumido;
  day.fm.fechamento = `${pyRound(c.kcal)} kcal | ${br(c.p)} P | ${br(c.c)} C | ${br(c.g)} G (${a.hoje})`;
  return salvarDia(day, ctx.foods, ctx.metas).texto;
}

// ---------------------------------------------------------------- peso

export function loadPesos(text) {
  const rows = [];
  for (const [, r] of parseTables(text)) {
    if ("data" in r && "kg" in r && r.data) {
      rows.push({ data: checkDate(r.data), kg: num(r.kg), valida: ["sim", "s", "yes"].includes(norm(get(r, "valida", "sim"))), nota: r.nota ?? "" });
    }
  }
  return rows.sort((a, b) => cmp(a.data, b.data));
}

export function addPesoText(text, data, kg, valida = true, nota = "") {
  checkDate(data);
  if (!Number.isFinite(kg) || kg <= 0) throw new RegraErro("peso inválido");
  if (loadPesos(text).some((r) => r.data === data && br(r.kg, 1) === br(kg, 1))) throw new RegraErro("essa pesagem (mesma data e peso) já está salva");
  return text.replace(/\n+$/, "") + `\n| ${data} | ${br(kg, 1)} | ${valida ? "sim" : "não"} | ${String(nota).replaceAll("|", "/")} |\n`;
}

/** Edita ou exclui (novo = null) a pesagem i, na ordem de loadPesos. `antes` confirma que a linha é a mesma. */
export function editPesoText(text, i, antes, novo) {
  const linhas = text.split("\n");
  const idx = linhas.map((l, n) => [n, l.match(/^\|\s*(\d{4}-\d{2}-\d{2})\s*\|/)?.[1]]).filter(([, d]) => d).sort((a, b) => cmp(a[1], b[1])).map(([n]) => n);
  const r = loadPesos(text)[i];
  if (!r || idx.length <= i || r.data !== antes.data || br(r.kg, 1) !== br(antes.kg, 1)) throw new RegraErro("a pesagem mudou; atualize a tela e tente de novo");
  if (novo === null) linhas.splice(idx[i], 1);
  else {
    checkDate(novo.data);
    if (!Number.isFinite(novo.kg) || novo.kg <= 0) throw new RegraErro("peso inválido");
    linhas[idx[i]] = `| ${novo.data} | ${br(novo.kg, 1)} | ${novo.valida ? "sim" : "não"} | ${String(novo.nota || "").replace(/[\r\n]/g, " ").replaceAll("|", "/")} |`;
  }
  return linhas.join("\n");
}

export function analyzePesos(pesosText, metas, hoje) {
  const rows = loadPesos(pesosText);
  const validas = new Map();
  for (const r of rows) if (r.valida) validas.set(r.data, Math.min(r.kg, validas.get(r.data) ?? 999));
  const serie = [...validas.entries()].sort((a, b) => cmp(a[0], b[0]));
  const out = { pesagens: rows, validas: serie, imc: null, decisao: "", taxa_semana: null,
    meta_min: metas.peso_meta_min ?? null, meta_max: metas.peso_meta_max ?? null, dias_desde: null,
    altura_m: metas.altura_m ?? null, nascimento: metas.nascimento ?? null, idade: idade(metas.nascimento, hoje) };
  if (!serie.length) { out.decisao = "Sem pesagem válida. Pese em jejum, sem roupa."; return out; }
  const [dUlt, kgUlt] = serie[serie.length - 1];
  out.imc = metas.altura_m ? kgUlt / metas.altura_m ** 2 : null;
  const dias = diasEntre(dUlt, hoje);
  out.dias_desde = dias;
  const ult4 = serie.slice(-4);
  const span = ult4.length > 1 ? diasEntre(ult4[0][0], ult4[ult4.length - 1][0]) : 0;
  if (dias > 10) out.decisao = `Última pesagem válida há ${dias} dias (${dUlt}). Referência desatualizada: pese esta semana.`;
  else if (ult4.length < 4 || span < 18) out.decisao = `Ainda não há 4 pesagens semanais seguidas (${ult4.length} em ${span} dias). Manter as calorias; não ajustar por pesagem isolada.`;
  else {
    const taxa = (ult4[ult4.length - 1][1] - ult4[0][1]) / (span / 7);
    out.taxa_semana = taxa;
    if (taxa > 0.5) out.decisao = `Ganho de ${br(taxa, 2)} kg/semana (> 0,5). Reduzir ≈ 200 kcal na meta.`;
    else if (taxa < 0.2) out.decisao = `Ganho de ${br(taxa, 2)} kg/semana (< 0,2). Aumentar ≈ 150 a 200 kcal na meta.`;
    else out.decisao = `Ganho de ${br(taxa, 2)} kg/semana, dentro de 0,2 a 0,5. Manter.`;
  }
  return out;
}

// ---------------------------------------------------------------- validação

/** t = { alimentos, catalogo, metas, perfil, padrao, pesos, dias: [[nome, texto]] } */
export function checkAll(t) {
  const problemas = [];
  let foods, metas;
  try {
    foods = loadFoods([["alimentos.md", t.alimentos], ["catalogo-locais.md", t.catalogo]]);
    metas = loadMetas(t.metas, t.perfil);
  } catch (e) {
    if (e instanceof RegraErro) return [e.message];
    throw e;
  }
  const p = loadPadrao(t.padrao);
  for (const m of [...p.meals, ...p.variantes.values()]) {
    for (const i of m.items) {
      const r = computeItem(i, foods);
      if (r.erro) problemas.push(`padrao.md, ${m.nome}: ${r.erro}`);
    }
  }
  for (const [nome, texto] of [...t.dias].sort((a, b) => cmp(a[0], b[0]))) {
    const a = analyze(parseDay(texto), foods, metas);
    problemas.push(...a.erros.map((e) => `dias/${nome}: ${e}`));
  }
  try { loadPesos(t.pesos); } catch (e) {
    if (!(e instanceof RegraErro)) throw e;
    problemas.push(`pesos.md: ${e.message}`);
  }
  return problemas;
}

// ---------------------------------------------------------------- trocas

/** Foco da troca: proteína quando ela dá ao menos 30 % das kcal do alimento; senão, calorias. */
export function focoDe(f) {
  if (f.p != null && f.kcal > 0 && (f.p * 4) / f.kcal >= 0.3) return "p";
  return "kcal";
}

/**
 * Equivalências calculadas a partir do catálogo: quanto de cada alimento dá o mesmo foco
 * (proteína ou kcal) que `qtd` do alimento `ref`. Quantidades arredondadas para cima
 * (regra do piso: melhor comer a mais). Só entram alimentos do mesmo tipo:
 * foco proteína, fontes de proteína (P ≥ 25 % das kcal); foco kcal, fontes de carboidrato (C ≥ 50 % das kcal).
 */
export function trocas(foods, ref, qtd, foco = null) {
  const f = foods.get(ref);
  if (!f) throw new RegraErro(`'${ref}' não está cadastrado`);
  if (!(qtd > 0)) throw new RegraErro("quantidade inválida");
  const [un, div] = BASES[f.base];
  foco = foco || focoDe(f);
  const val = (x, k, q) => (x[k] ?? 0) * q / BASES[x.base][1];
  const alvo = val(f, foco, qtd);
  if (!(alvo > 0)) throw new RegraErro(`'${f.nome}' não tem ${foco === "p" ? "proteína" : "kcal"} registrada`);
  const tipo = (x) => (foco === "p" ? x.p != null && x.kcal > 0 && (x.p * 4) / x.kcal >= 0.25 : x.c != null && x.kcal > 0 && (x.c * 4) / x.kcal >= 0.5);
  const linha = (x, q) => ({ id: x.id, nome: x.nome, qtd: q, unidade: BASES[x.base][0], kcal: val(x, "kcal", q), p: val(x, "p", q), c: val(x, "c", q), g: val(x, "g", q), status: x.status, faltando: NUTS.filter((k) => x[k] == null) });
  const origem = linha(f, qtd);
  const lista = [];
  for (const x of foods.values()) {
    if (x.id === f.id || x.status === "pendente" || !tipo(x) || !(x[foco] > 0)) continue;
    const [u, d] = BASES[x.base];
    let q = alvo * d / x[foco];
    q = u === "un" ? Math.ceil(q * 10) / 10 : Math.ceil(q);
    const l = linha(x, q);
    l.dkcal = l.kcal - origem.kcal;
    lista.push(l);
  }
  lista.sort((a, b) => Math.abs(a.dkcal) - Math.abs(b.dkcal) || cmp(a.nome, b.nome));
  return { foco, origem, lista };
}
