// Regras do treino: ler e escrever os markdown de saude-dados/treino/, contas e substituição.
// Funções puras: nada aqui lê relógio, rede ou localStorage.
import { RegraErro, linhas, num, br, norm, checkDate, splitFrontMatter, setFrontMatter, joinFrontMatter, parseTables, diasEntre } from "../lib/md.js";

// Nada da divisão fica fixo aqui: ciclo, regra do mínimo e meta semanal vêm de fichas.md.
export const PRINCIPAIS = 3; // padrão da regra do mínimo quando fichas.md não diz
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MECANICAS = new Set(["composto", "isolado"]);
const FORCAS = new Set(["empurrar", "puxar", "estatico"]);

const diaSemana = (data) => { const [y, m, d] = data.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
export const tituloData = (data) => { const [y, m, d] = checkDate(data).split("-"); return `${d}/${m}/${y} (${DIAS[diaSemana(data)]})`; };

// ------------------------------------------------------------------ catálogo

/** exercicios.md -> Map(id -> { id, nome, grupo, mecanica, forca, equipamento }) */
export function loadExercicios(texto) {
  const m = new Map();
  for (const [ln, r] of parseTables(texto || "")) {
    if (!r.id) continue;
    const ex = { id: r.id.trim(), nome: r.nome, grupo: norm(r.grupo), mecanica: norm(r.mecanica), forca: norm(r.forca), equipamento: norm(r.equipamento) };
    if (!ex.nome || !ex.grupo || !ex.equipamento) throw new RegraErro(`exercicios.md linha ${ln}: falta nome, grupo ou equipamento`);
    if (!MECANICAS.has(ex.mecanica)) throw new RegraErro(`exercicios.md linha ${ln}: mecânica '${r.mecanica}' (use composto ou isolado)`);
    if (!FORCAS.has(ex.forca)) throw new RegraErro(`exercicios.md linha ${ln}: força '${r.forca}' (use empurrar, puxar ou estatico)`);
    if (m.has(ex.id)) throw new RegraErro(`exercicios.md linha ${ln}: id repetido '${ex.id}'`);
    m.set(ex.id, ex);
  }
  return m;
}

export const nomeEx = (exs, id) => exs.get(id)?.nome ?? id;

/**
 * Acrescenta ao catálogo do usuário as linhas do modelo cujo id ainda não existe.
 * Não altera nem reordena as linhas que já estão lá (edições do usuário ficam).
 * As linhas novas entram logo depois da última linha da tabela.
 */
export function completarCatalogo(texto, modelo) {
  const atuais = loadExercicios(texto);
  const faltam = linhas(modelo).filter((l) => {
    const m = /^\|\s*([a-z][a-z0-9-]*)\s*\|/.exec(l);
    return m && m[1] !== "id" && !atuais.has(m[1]);
  });
  if (!faltam.length) return texto;
  const ls = linhas(texto);
  let fim = -1;
  ls.forEach((l, i) => { if (l.trimStart().startsWith("|")) fim = i; });
  if (fim < 0) throw new RegraErro("exercicios.md sem tabela");
  ls.splice(fim + 1, 0, ...faltam);
  return ls.join("\n") + "\n";
}

// ------------------------------------------------------------------ fichas

/**
 * Alvo de um exercício na ficha.
 *   "2 x 8-10"  -> 2 séries de 8 a 10 repetições
 *   "3 x 30 s"  -> 3 séries de 30 segundos (prancha, isometria)
 *   "20 min"    -> 1 bloco de 20 minutos (cardio)
 *   "—"         -> sem alvo (ajuste combinado)
 */
export function parseAlvo(s) {
  const t = String(s || "").trim();
  if (!t || t === "—" || t === "-") return { series: null, seriesMax: null, reps: "", unidade: "reps", texto: "—" };
  const so = /^(\d+(?:\s*-\s*\d+)?)\s*min$/i.exec(t);
  if (so) { const v = so[1].replace(/\s/g, ""); return { series: 1, seriesMax: 1, reps: v, unidade: "min", texto: `${v} min` }; }
  const m = /^(\d+)(?:\s*-\s*(\d+))?\s*x\s*(\d+(?:\s*-\s*\d+)?)\s*(s|seg|min)?$/i.exec(t);
  if (!m) throw new RegraErro(`alvo inválido '${t}' (use 2 x 8-10, 3 x 30 s ou 20 min)`);
  const unidade = !m[4] ? "reps" : /^min$/i.test(m[4]) ? "min" : "s";
  const reps = m[3].replace(/\s/g, "");
  return { series: Number(m[1]), seriesMax: Number(m[2] || m[1]), reps, unidade,
    texto: `${m[1]}${m[2] ? "-" + m[2] : ""}x${reps}${unidade === "reps" ? "" : " " + unidade}` };
}

/**
 * fichas.md -> { programa, nivel, nome_nivel, niveis, regra, rir, principais, por_semana, ciclo, fichas }
 * Cabeçalho (todos opcionais):
 *   programa: nome livre          principais: 3   (regra do mínimo)
 *   por_semana: 4                 (meta de treinos obrigatórios na semana; padrão = tamanho do ciclo)
 *   nivel: N1   nome_nivel: ...   niveis: 3       regra: texto   rir: 3
 * O ciclo são as fichas sem "opcional", na ordem do arquivo. Full body 3x = uma ficha só e por_semana: 3.
 */
export function loadFichas(texto, exs) {
  if (texto == null) throw new RegraErro("falta treino/fichas.md");
  const [fm, corpo] = splitFrontMatter(texto);
  const fichas = [];
  let f = null;
  linhas(corpo).forEach((l, i) => {
    const h = /^##\s+(.+)$/.exec(l);
    if (h) {
      const partes = h[1].split("·").map((x) => x.trim());
      const letra = partes[0].toUpperCase();
      if (!/^[A-Z]$/.test(letra)) throw new RegraErro(`fichas.md: título '${l}' (use ## A · Nome · dia)`);
      if (fichas.some((x) => x.letra === letra)) throw new RegraErro(`fichas.md: ficha ${letra} repetida`);
      const ehOpc = (p) => norm(p) === "opcional";
      f = { letra, nome: partes[1] || letra, dia: partes[2] && !ehOpc(partes[2]) && norm(partes[2]) !== "conta" ? partes[2] : "", opcional: partes.slice(2).some(ehOpc), conta: partes.slice(2).some((p) => norm(p) === "conta"), sub: "", itens: [] };
      fichas.push(f);
      return;
    }
    if (!f) return;
    if (l.startsWith("- ")) {
      const [id, alvo, nota] = l.slice(2).split("|").map((x) => x.trim());
      if (exs && !exs.has(id)) throw new RegraErro(`fichas.md linha ${i + 1}: exercício '${id}' não está em exercicios.md`);
      f.itens.push({ id, alvo: parseAlvo(alvo), nota: nota || "" });
    } else if (l.trim() && !f.sub && !f.itens.length) f.sub = l.trim();
  });
  if (!fichas.length) throw new RegraErro("fichas.md sem nenhuma ficha (## A · Nome · dia)");
  const ciclo = fichas.filter((f) => !f.opcional).map((f) => f.letra);
  if (!ciclo.length) throw new RegraErro("fichas.md: todas as fichas são opcionais; deixe pelo menos uma obrigatória");
  const inteiro = (k, padrao, min, max) => {
    if (fm[k] == null || fm[k] === "") return padrao;
    const v = num(fm[k]);
    if (!Number.isInteger(v) || v < min || v > max) throw new RegraErro(`fichas.md: '${k}' deve ser inteiro de ${min} a ${max}`);
    return v;
  };
  return { programa: fm.programa || "", nivel: fm.nivel || "", nome_nivel: fm.nome_nivel || "", niveis: inteiro("niveis", 3, 1, 10),
    regra: fm.regra || "", rir: fm.rir ? num(fm.rir) : null, principais: inteiro("principais", PRINCIPAIS, 1, 20),
    por_semana: inteiro("por_semana", ciclo.length, 1, 7), ciclo, fichas };
}

// ------------------------------------------------------------------ editar dias (fichas.md)

const LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
/** Código interno do próximo dia novo (o usuário só vê o nome). */
export function proximaLetra(fichas) {
  const usadas = new Set(fichas.map((f) => f.letra));
  const l = [...LETRAS].find((x) => !usadas.has(x));
  if (!l) throw new RegraErro("limite de 26 dias atingido");
  return l;
}
const limpo = (s) => String(s ?? "").replace(/[\r\n|·#]/g, " ").replace(/\s+/g, " ").trim();
const tituloRe = (letra) => new RegExp(`^##\\s+${letra}\\s*(·|$)`, "i");

/** Troca (ou acrescenta) só o bloco de um dia; o resto do arquivo fica igual. */
function trocarBloco(texto, letra, bloco) {
  const ls = linhas(texto);
  const ini = ls.findIndex((l) => tituloRe(letra).test(l));
  if (ini < 0) {
    if (!bloco) throw new RegraErro("esse dia não existe mais");
    while (ls.length && !ls[ls.length - 1].trim()) ls.pop();
    ls.push("", ...bloco);
    return ls.join("\n") + "\n";
  }
  let fim = ls.findIndex((l, i) => i > ini && /^#{1,2}\s/.test(l));
  if (fim < 0) fim = ls.length;
  const resto = fim < ls.length ? [""] : [];
  ls.splice(ini, fim - ini, ...(bloco ? [...bloco, ...resto] : []));
  return ls.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\n*$/, "\n");
}

/**
 * Salva um dia. args: { letra, novo, nome, sub, opcional, itens: [{ id, alvo, nota }] }.
 * novo: cria com a primeira letra livre (se a letra pedida já foi usada em outro aparelho, pega outra).
 */
export function opFichaSalvar(texto, a, exs) {
  const atual = loadFichas(texto, exs);
  const nome = limpo(a.nome);
  if (!nome) throw new RegraErro("dê um nome ao dia");
  const itens = a.itens || [];
  if (!itens.length) throw new RegraErro("adicione pelo menos um exercício");
  const ls = itens.map((it) => {
    if (!exs.has(it.id)) throw new RegraErro(`exercício '${it.id}' não está no catálogo`);
    const alvo = parseAlvo(it.alvo).texto;
    const nota = String(it.nota ?? "").replace(/[\r\n|]/g, " ").replace(/\s+/g, " ").trim();
    return `- ${it.id} | ${alvo}${nota ? ` | ${nota}` : ""}`;
  });
  const existe = atual.fichas.find((f) => f.letra === a.letra);
  let letra = a.letra;
  if (a.novo) { if (!letra || existe || !/^[A-Z]$/.test(letra)) letra = proximaLetra(atual.fichas); }
  else if (!existe) throw new RegraErro("esse dia não existe mais");
  const dia = a.novo ? "" : existe.dia || "";
  const titulo = `## ${letra} · ${nome}${dia ? ` · ${dia}` : ""}${a.opcional ? " · opcional" : ""}${a.opcional && (a.conta ?? existe?.conta) ? " · conta" : ""}`;
  const sub = String(a.sub ?? "").replace(/[\r\n|#]/g, " ").replace(/\s+/g, " ").trim().replace(/^-\s*/, "");
  const novo = trocarBloco(texto, letra, [titulo, ...(sub ? [sub] : []), ...ls]);
  loadFichas(novo, exs); // valida (ex.: pelo menos um dia no ciclo)
  return novo;
}

export function opFichaExcluir(texto, { letra }, exs) {
  const atual = loadFichas(texto, exs);
  if (!atual.fichas.some((f) => f.letra === letra)) return texto; // já foi excluído
  const novo = trocarBloco(texto, letra, null);
  loadFichas(novo, exs);
  return novo;
}

/** Id de um exercício novo a partir do nome. */
export const slugEx = (nome) => norm(nome).replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").replace(/^(\d)/, "ex-$1");

/** Acrescenta um exercício ao catálogo. args: { id, nome, grupo, mecanica, forca, equipamento } */
export function opExercicioCriar(texto, a) {
  const exs = loadExercicios(texto);
  const nome = limpo(a.nome), id = a.id || slugEx(nome);
  if (!nome || !id) throw new RegraErro("dê um nome ao exercício");
  if (exs.has(id)) {
    if (norm(exs.get(id).nome) === norm(nome)) return texto; // já criado
    throw new RegraErro(`já existe um exercício com o id '${id}'`);
  }
  const cols = { id, nome, grupo: limpo(a.grupo), mecanica: limpo(a.mecanica), forca: limpo(a.forca), equipamento: limpo(a.equipamento) };
  const ls = linhas(texto);
  const cab = ls.findIndex((l) => /^\|\s*id\s*\|/.test(l));
  if (cab < 0) throw new RegraErro("exercicios.md sem tabela");
  const nomes = ls[cab].split("|").slice(1, -1).map((c) => c.trim());
  let fim = cab;
  while (fim + 1 < ls.length && ls[fim + 1].trimStart().startsWith("|")) fim++;
  ls.splice(fim + 1, 0, "| " + nomes.map((c) => cols[c] ?? "").join(" | ") + " |");
  const novo = ls.join("\n") + "\n";
  loadExercicios(novo); // valida grupo, mecânica, força e equipamento
  return novo;
}

// ------------------------------------------------------------------ sessão (um arquivo por dia)

// Série: "- 60 kg x 8 | RIR 2", "- PC x 12", "- PC x 30 s", "- 10 kg x 45 s", "- 20 min" (cardio, sem carga).
const SERIE_RE = /^-\s*(?:(?:(\d+(?:[.,]\d+)?)\s*kg|PC)\s*x\s*)?(\d+)\s*(s|min)?\s*(?:\|\s*RIR\s*(\d+))?\s*(?:\|\s*(.*))?$/i;

export function fmtSerie({ kg, reps, rir, nota, unidade = "reps" }) {
  const qtd = `${reps}${unidade === "reps" ? "" : " " + unidade}`;
  let s = unidade === "min" && kg == null ? `- ${qtd}` : `- ${kg == null ? "PC" : br(kg, kg % 1 ? 1 : 0, false) + " kg"} x ${qtd}`;
  if (rir != null) s += ` | RIR ${rir}`;
  if (nota) s += ` | ${String(nota).replace(/[\n|]/g, " ").trim()}`;
  return s;
}

/** Texto da sessão -> { fm, titulo, exercicios: [{ id, alvo, troca, nota, series: [{kg, reps, rir, nota}], extras: [] }] } */
export function parseSessao(texto) {
  const [fm, corpo] = splitFrontMatter(texto);
  const out = { fm, titulo: "", exercicios: [] };
  let e = null;
  linhas(corpo).forEach((l, i) => {
    if (l.startsWith("# ")) { out.titulo = l.slice(2).trim(); return; }
    const h = /^##\s+(\S+)\s*$/.exec(l);
    if (h) { e = { id: h[1], alvo: "", troca: "", nota: "", series: [], extras: [] }; out.exercicios.push(e); return; }
    if (!e) return;
    let m;
    if ((m = /^alvo:\s*(.*)$/.exec(l))) e.alvo = m[1].trim();
    else if ((m = /^troca:\s*(.*)$/.exec(l))) e.troca = m[1].trim();
    else if ((m = /^nota:\s*(.*)$/.exec(l))) e.nota = m[1].trim();
    else if (l.startsWith("- ")) {
      const s = SERIE_RE.exec(l.trim());
      const semCarga = s && !/^-\s*(?:\d+(?:[.,]\d+)?\s*kg|PC)\s*x/i.test(l.trim());
      if (!s || (semCarga && !/^min$/i.test(s[3] || ""))) throw new RegraErro(`linha ${i + 1}: série '${l}' (use - 60 kg x 8 | RIR 2, - PC x 12, - PC x 30 s ou - 20 min)`);
      e.series.push({ kg: s[1] == null ? null : num(s[1]), reps: Number(s[2]), unidade: s[3] ? s[3].toLowerCase() : "reps",
        rir: s[4] == null ? null : Number(s[4]), nota: s[5] || "" });
    } else if (l.trim()) e.extras.push(l);
  });
  return out;
}

export function montarSessao(s) {
  const partes = [joinFrontMatter(s.fm) + `# ${s.titulo}\n`];
  for (const e of s.exercicios) {
    let b = `\n## ${e.id}\n`;
    if (e.alvo) b += `alvo: ${e.alvo}\n`;
    if (e.troca) b += `troca: ${e.troca}\n`;
    if (e.nota) b += `nota: ${e.nota}\n`;
    for (const x of e.extras) b += x + "\n";
    for (const x of e.series) b += fmtSerie(x) + "\n";
    partes.push(b);
  }
  return partes.join("");
}

/** Cria o texto de uma sessão nova a partir da ficha. minimo = só os 3 principais. */
export function novaSessao(data, letra, fichas, exs, { hora, minimo = false } = {}) {
  checkDate(data);
  const f = fichas.fichas.find((x) => x.letra === letra);
  if (!f) throw new RegraErro(`não existe a ficha ${letra}`);
  const itens = minimo ? f.itens.slice(0, fichas.principais ?? PRINCIPAIS) : f.itens;
  const fm = { data, ficha: letra, status: "aberto" };
  if (hora) fm.inicio = hora;
  if (fichas.nivel) fm.nivel = fichas.nivel;
  if (minimo) fm.minimo = "sim";
  return montarSessao({ fm, titulo: `${tituloData(data)} · Treino ${letra} · ${f.nome}`,
    exercicios: itens.map((it) => ({ id: it.id, alvo: it.alvo.texto === "—" ? "" : it.alvo.texto, troca: "", nota: it.nota, series: [], extras: [] })) });
}

const pegaEx = (s, idx) => {
  const e = s.exercicios[idx];
  if (!e) throw new RegraErro(`exercício ${idx + 1} não existe nesta sessão`);
  return e;
};
const exigeAberta = (s) => { if (s.fm.status === "feito") throw new RegraErro("este treino já foi concluído"); };

function validaSerie({ kg, reps, rir, unidade }) {
  if (kg != null && (!Number.isFinite(kg) || kg < 0 || kg > 500)) throw new RegraErro("carga inválida (0 a 500 kg)");
  const max = unidade === "reps" ? 100 : unidade === "s" ? 3600 : 300;
  if (!Number.isInteger(reps) || reps < 1 || reps > max) throw new RegraErro(unidade === "reps" ? "repetições inválidas (1 a 100)" : `tempo inválido (1 a ${max} ${unidade})`);
  if (rir != null && (!Number.isInteger(rir) || rir < 0 || rir > 10)) throw new RegraErro("RIR inválido (0 a 10)");
}

export function opSerieAdd(texto, { ex, serie: pos = null, kg = null, reps, rir = null, nota = "", unidade = "reps" }) {
  const s = parseSessao(texto);
  exigeAberta(s);
  const e = pegaEx(s, ex);
  if (!["reps", "s", "min"].includes(unidade)) throw new RegraErro("unidade inválida (reps, s ou min)");
  const serie = { kg: kg == null || kg === "" ? null : Number(kg), reps: Number(reps), unidade, rir: rir == null || rir === "" ? null : Number(rir), nota };
  validaSerie(serie);
  if (pos == null) e.series.push(serie);
  else { // corrigir série já marcada, no mesmo lugar
    if (!e.series[pos]) throw new RegraErro("essa série já não existe (mudou em outro aparelho?)");
    e.series[pos] = { ...serie, nota: nota || e.series[pos].nota };
  }
  return montarSessao(s);
}

export function opSerieRemover(texto, { ex, serie }) {
  const s = parseSessao(texto);
  exigeAberta(s);
  const e = pegaEx(s, ex);
  if (!e.series[serie]) throw new RegraErro("essa série já não existe (mudou em outro aparelho?)");
  e.series.splice(serie, 1);
  return montarSessao(s);
}

/** Troca o exercício idx por novo. Guarda o original em "troca:" (só o primeiro). Pede o id atual para não trocar o errado. */
export function opTrocar(texto, { ex, de, novo }, exs) {
  const s = parseSessao(texto);
  exigeAberta(s);
  const e = pegaEx(s, ex);
  if (de && e.id !== de) throw new RegraErro("esse exercício mudou em outro aparelho; confira e troque de novo");
  if (!exs.has(novo)) throw new RegraErro(`exercício '${novo}' não está em exercicios.md`);
  if (novo === e.id) return montarSessao(s);
  if (e.series.length) throw new RegraErro("já há séries registradas neste exercício; apague-as antes de trocar");
  e.troca = e.troca ? (e.troca === novo ? "" : e.troca) : e.id; // voltar ao original limpa a marca
  e.id = novo;
  return montarSessao(s);
}

export function opFeito(texto, { hora }) {
  const s = parseSessao(texto);
  exigeAberta(s);
  if (!s.exercicios.some((e) => e.series.length)) throw new RegraErro("registre pelo menos uma série antes de concluir");
  return setFrontMatter(texto, { status: "feito", ...(hora ? { fim: hora } : {}) });
}

// ------------------------------------------------------------------ contas

const minutos = (h) => { const m = /^(\d{1,2}):(\d{2})$/.exec(h || ""); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** Volume (kg x reps, só séries com carga), séries por grupo e duração. */
export function analisar(s, exs) {
  let volume = 0, series = 0;
  const porGrupo = {};
  for (const e of s.exercicios) {
    const g = exs.get(e.id)?.grupo || "?";
    for (const x of e.series) {
      series++;
      porGrupo[g] = (porGrupo[g] || 0) + 1;
      if (x.kg != null && (x.unidade ?? "reps") === "reps") volume += x.kg * x.reps; // tempo não entra no volume
    }
  }
  const ini = minutos(s.fm.inicio), fim = minutos(s.fm.fim);
  return { volume, series, porGrupo, duracao: ini != null && fim != null ? (fim - ini + 1440) % 1440 : null,
    feitos: s.exercicios.filter((e) => e.series.length).length, total: s.exercicios.length };
}

/** Última vez que um exercício apareceu com séries, antes da data. sessoes: [{ data, sessao }] em ordem. */
export function anterior(sessoes, id, data) {
  for (let i = sessoes.length - 1; i >= 0; i--) {
    if (sessoes[i].data >= data) continue;
    const e = sessoes[i].sessao.exercicios.find((x) => x.id === id && x.series.length);
    if (e) return { data: sessoes[i].data, series: e.series };
  }
  return null;
}

const segundaDe = (hoje) => { const off = (diaSemana(hoje) + 6) % 7; const [y, m, d] = hoje.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d - off)).toISOString().slice(0, 10); };

/**
 * Próximo treino. Vale para qualquer divisão de fichas.md:
 * - o ciclo são as fichas obrigatórias, na ordem do arquivo (ABC, PPL, Upper/Lower, Full Body...);
 * - faltou um? o próximo continua sendo o pendente (nenhuma ficha do ciclo fica de fora);
 * - nunca dois no mesmo dia;
 * - ficha opcional só é sugerida depois da meta semanal (por_semana) cumprida.
 * Se a última ficha feita não existe mais (programa trocado), recomeça do início do ciclo.
 * resumo: [{ data, ficha, status }] de todas as sessões.
 */
export function proximo(resumo, hoje, fichas) {
  const { ciclo, por_semana } = fichas;
  const feitos = resumo.filter((r) => r.status === "feito").sort((a, b) => a.data.localeCompare(b.data));
  const hojeSessao = resumo.find((r) => r.data === hoje) || null;
  const ultimo = feitos.filter((r) => ciclo.includes(r.ficha)).at(-1);
  const letra = ultimo ? ciclo[(ciclo.indexOf(ultimo.ficha) + 1) % ciclo.length] : ciclo[0];
  const seg = segundaDe(hoje);
  const daSemana = feitos.filter((r) => r.data >= seg && r.data <= hoje);
  // conta para a meta todo treino da semana que não é ficha opcional (inclui os do programa anterior, se trocou no meio da semana)
  const opcionais = new Set(fichas.fichas.filter((f) => f.opcional && !f.conta).map((f) => f.letra)); // "conta" = fora do ciclo, mas vale para a meta
  const obrigSemana = daSemana.filter((r) => !opcionais.has(r.ficha)).length;
  const feitasSemana = new Set(daSemana.map((r) => r.ficha));
  const opcional = obrigSemana >= por_semana ? fichas.fichas.find((f) => f.opcional && !f.conta && !feitasSemana.has(f.letra))?.letra ?? null : null;
  return {
    letra,
    hojeSessao,                                   // já existe treino hoje (aberto ou feito)
    jaTreinouHoje: hojeSessao?.status === "feito",
    opcional,                                     // letra da ficha opcional sugerida, ou null
    semana: daSemana.map((r) => ({ data: r.data, ficha: r.ficha })),
    obrigSemana,
    meta: por_semana,
    diasDesdeUltimo: ultimo ? diasEntre(ultimo.data, hoje) : null,
  };
}

// ------------------------------------------------------------------ substituição

const SEM_CARGA = new Set(["peso-do-corpo"]);
const palavras = (n) => new Set(norm(n).split(/[^a-z]+/).filter((w) => w.length > 3));

/**
 * Melhores trocas para o exercício atual: mesmo grupo principal; prefere mesma mecânica, mesma força,
 * outro equipamento, mesmo tipo de carga e nome parecido. Evita três opções com o mesmo equipamento.
 * evitar: ids que não devem aparecer (ex.: os outros exercícios da sessão).
 */
export function substituir(atualId, exs, { indisponiveis = [], evitar = [], quantos = 3 } = {}) {
  const atual = exs.get(atualId);
  if (!atual) return [];
  const bloq = new Set(indisponiveis), fora = new Set([atualId, ...evitar]);
  const nome = palavras(atual.nome);
  const carga = (e) => !SEM_CARGA.has(e.equipamento);
  const ordem = [...exs.values()]
    .filter((e) => !fora.has(e.id) && e.grupo === atual.grupo && !bloq.has(e.equipamento))
    .map((e) => ({ e, k: [
      e.mecanica === atual.mecanica ? 1 : 0,
      e.forca === atual.forca ? 1 : 0,
      e.equipamento !== atual.equipamento ? 1 : 0,
      carga(e) === carga(atual) ? 1 : 0,
      [...palavras(e.nome)].filter((w) => nome.has(w)).length,
    ] }))
    .sort((a, b) => { for (let i = 0; i < a.k.length; i++) if (b.k[i] !== a.k[i]) return b.k[i] - a.k[i]; return a.e.nome.localeCompare(b.e.nome, "pt-BR"); })
    .map((r) => r.e);
  const out = [], vistos = new Set();
  for (const e of ordem) if (out.length < quantos && ordem[0] && e.mecanica === ordem[0].mecanica && !vistos.has(e.equipamento)) { vistos.add(e.equipamento); out.push(e); }
  for (const e of ordem) if (out.length < quantos && !out.includes(e)) out.push(e);
  return out;
}

// ------------------------------------------------------------------ resumo do painel

/** Números do Início: volume/séries/treinos da semana (segunda a domingo), minutos e recordes do mês. */
export function resumoPainel(sessoes, exs, hoje) {
  const [y, m, d] = checkDate(hoje).split("-").map(Number);
  const dia = new Date(Date.UTC(y, m - 1, d));
  dia.setUTCDate(d - ((dia.getUTCDay() + 6) % 7));
  const segunda = dia.toISOString().slice(0, 10), mes = hoje.slice(0, 7);
  const out = { volume: 0, series: 0, treinos: 0, minutos: 0, recordes: 0 };
  const maximos = new Map(); // id -> maior carga antes da sessão atual
  for (const { data, sessao } of [...sessoes].sort((a, b) => a.data.localeCompare(b.data))) {
    if (data > hoje) continue;
    const a = analisar(sessao, exs);
    if (data >= segunda && a.series) { out.volume += a.volume; out.series += a.series; out.treinos++; }
    if (data.startsWith(mes)) out.minutos += a.duracao || 0;
    for (const e of sessao.exercicios) {
      const top = Math.max(0, ...e.series.filter((s) => s.kg != null && s.unidade === "reps").map((s) => s.kg));
      if (!top) continue;
      const antes = maximos.get(e.id);
      if (antes != null && top > antes && data.startsWith(mes)) out.recordes++;
      maximos.set(e.id, Math.max(antes ?? 0, top));
    }
  }
  return out;
}

// ------------------------------------------------------------------ evolução

/** Volume e séries de cada semana (segunda a domingo), da primeira com treino até a atual, no máximo `semanas`. A atual vem com parcial e só entra depois do primeiro treino. */
export function volumePorSemana(sessoes, exs, hoje, semanas = 12) {
  const atual = segundaDe(checkDate(hoje)), porSemana = new Map();
  for (const { data, sessao } of sessoes) {
    if (data > hoje) continue;
    const a = analisar(sessao, exs);
    if (!a.series) continue;
    const s = porSemana.get(segundaDe(data)) || { volume: 0, series: 0 };
    porSemana.set(segundaDe(data), { volume: s.volume + a.volume, series: s.series + a.series });
  }
  if (!porSemana.size) return [];
  const primeira = [...porSemana.keys()].sort()[0], out = [];
  const [y, m, d] = atual.split("-").map(Number);
  for (let i = 0; i < semanas; i++) {
    const inicio = new Date(Date.UTC(y, m - 1, d - 7 * i)).toISOString().slice(0, 10);
    if (inicio < primeira) break;
    if (i === 0 && !porSemana.has(inicio)) continue; // semana que ainda não teve treino pareceria uma queda a zero
    out.unshift({ inicio, ...(porSemana.get(inicio) || { volume: 0, series: 0 }), parcial: i === 0 });
  }
  return out;
}

/**
 * Melhor série de cada treino, por exercício: Map id -> { metrica: "kg"|"reps"|"s"|"min", pontos: [{ data, valor, reps }] }.
 * Exercício que já teve carga é medido em kg (treinos só com peso do corpo ficam de fora); sem carga, em repetições ou tempo.
 * No empate de carga vale a série com mais repetições.
 */
export function evolucaoExercicios(sessoes, hoje) {
  const series = new Map();
  for (const { data, sessao } of [...sessoes].sort((a, b) => a.data.localeCompare(b.data))) {
    if (data > hoje) continue;
    for (const e of sessao.exercicios) if (e.series.length) series.set(e.id, [...(series.get(e.id) || []), { data, series: e.series }]);
  }
  const un = (x) => x.unidade ?? "reps", comKg = (x) => x.kg != null && un(x) === "reps";
  const out = new Map();
  for (const [id, dias] of series) {
    const metrica = dias.some((d) => d.series.some(comKg)) ? "kg" : un(dias.at(-1).series[0]);
    const pontos = [];
    for (const d of dias) {
      const valem = d.series.filter((x) => metrica === "kg" ? comKg(x) : un(x) === metrica);
      if (!valem.length) continue;
      const m = valem.reduce((a, b) => metrica === "kg" ? (b.kg > a.kg || (b.kg === a.kg && b.reps > a.reps) ? b : a) : b.reps > a.reps ? b : a);
      const p = { data: d.data, valor: metrica === "kg" ? m.kg : m.reps, reps: m.reps };
      pontos.push(p);
    }
    out.set(id, { metrica, pontos });
  }
  return out;
}
