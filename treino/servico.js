// Liga o motor do treino ao armazenamento (StorageOffline da lib/).
import * as M from "./motor.js";
import { EXERCICIOS_MD, FICHAS_MD, PROGRAMAS } from "./modelo.js";
import { RegraErro, checkDate, hojeISO, DATE_RE, setFrontMatter, splitFrontMatter } from "../lib/md.js";

export const ARQ = {
  perfil: "perfil.md",
  exercicios: "treino/exercicios.md",
  fichas: "treino/fichas.md",
  sessoes: "treino/sessoes",
  antigas: "treino/fichas-antigas",
};
export const antigaPath = (data) => `${ARQ.antigas}/fichas-${checkDate(data)}.md`;
export const sessaoPath = (data) => `${ARQ.sessoes}/${checkDate(data)}.md`;
const MODELOS = { [ARQ.exercicios]: EXERCICIOS_MD, [ARQ.fichas]: FICHAS_MD };

async function contextoDe(ler, { semFichas = false } = {}) {
  const [ex, fi, pf] = await Promise.all([ler(ARQ.exercicios), semFichas ? null : ler(ARQ.fichas), ler(ARQ.perfil).catch(() => null)]);
  if (ex == null || (!semFichas && fi == null)) throw new RegraErro("faltam os arquivos iniciais do treino (exercicios.md e fichas.md)");
  const exs = M.loadExercicios(ex);
  let nome = "";
  try { nome = String(splitFrontMatter(pf || "")[0].nome ?? "").trim(); } catch { /* perfil.md é opcional aqui */ }
  return { exs, nome, fichas: semFichas ? null : M.loadFichas(fi, exs) };
}

const exigeSessao = (texto, a) => {
  if (texto == null) throw new RegraErro(`não existe treino em ${a.data}`);
  return texto;
};

/** Operações (textoAtual, args, ctx) -> novoTexto. Puras: hora e data vêm em args. */
export const OPS = {
  async "modelo.criar"(texto, a) {
    if (texto != null) return texto; // já existe: não sobrescreve
    const m = MODELOS[a.arquivo];
    if (!m) throw new RegraErro("modelo desconhecido");
    return m;
  },
  // Guarda a cópia do fichas.md atual antes de trocar de programa. Uma por dia; a primeira do dia fica.
  async "programa.arquivar"(texto, a, c) {
    if (texto != null) return texto;
    const atual = await c.ler(ARQ.fichas);
    if (atual == null) throw new RegraErro("não há fichas.md para guardar");
    return atual;
  },
  async "catalogo.completar"(texto) {
    if (texto == null) return EXERCICIOS_MD;
    return M.completarCatalogo(texto, EXERCICIOS_MD);
  },
  async "programa.trocar"(texto, a, c) {
    const p = PROGRAMAS.find((x) => x.id === a.programa);
    if (!p) throw new RegraErro("programa desconhecido");
    const vezes = Number(a.por_semana ?? p.por_semana);
    if (!Number.isInteger(vezes) || vezes < 1 || vezes > 7) throw new RegraErro("vezes por semana: de 1 a 7");
    const novo = setFrontMatter(p.texto, { por_semana: vezes });
    M.loadFichas(novo, (await contextoDe(c.ler, { semFichas: true })).exs); // valida contra o catálogo
    return novo;
  },
  async "sessao.nova"(texto, a, c) {
    if (texto != null) throw new RegraErro(`já existe treino em ${a.data}. Nunca dois no mesmo dia.`);
    const { exs, fichas } = await contextoDe(c.ler);
    return M.novaSessao(a.data, a.ficha, fichas, exs, { hora: a.hora, minimo: !!a.minimo });
  },
  async "serie.add"(texto, a) { return M.opSerieAdd(exigeSessao(texto, a), a); },
  async "serie.remover"(texto, a) { return M.opSerieRemover(exigeSessao(texto, a), a); },
  async "exercicio.trocar"(texto, a, c) { return M.opTrocar(exigeSessao(texto, a), a, (await contextoDe(c.ler)).exs); },
  async "sessao.feito"(texto, a) { return M.opFeito(exigeSessao(texto, a), a); },
  async "ficha.salvar"(texto, a, c) {
    if (texto == null) throw new RegraErro("falta treino/fichas.md");
    return M.opFichaSalvar(texto, a, (await contextoDe(c.ler, { semFichas: true })).exs);
  },
  async "ficha.excluir"(texto, a, c) {
    if (texto == null) throw new RegraErro("falta treino/fichas.md");
    return M.opFichaExcluir(texto, a, (await contextoDe(c.ler, { semFichas: true })).exs);
  },
  async "exercicio.criar"(texto, a) {
    if (texto == null) throw new RegraErro("falta treino/exercicios.md");
    return M.opExercicioCriar(texto, a);
  },
};

export const mensagemCommit = (op) => {
  const a = op.args || {};
  const n = { "modelo.criar": `cria ${a.arquivo || "modelo"}`, "sessao.nova": `inicia treino ${a.ficha || ""}`, "serie.add": "registra série",
    "serie.remover": "remove série", "exercicio.trocar": `troca exercício por ${a.novo || ""}`, "sessao.feito": "conclui treino",
    "programa.arquivar": "guarda as fichas antigas", "catalogo.completar": "completa o catálogo de exercícios", "programa.trocar": `troca o programa para ${a.programa || ""}`,
    "ficha.salvar": `salva o dia ${a.nome || ""}`, "ficha.excluir": "exclui um dia", "exercicio.criar": `cria o exercício ${a.nome || ""}` }[op.tipo] || op.tipo;
  return `treino: ${n}${a.data ? ` ${a.data}` : ""}`;
};

const horaDe = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export class Treino {
  constructor(store, { agora = () => new Date() } = {}) {
    this.store = store;
    this.agora = agora;
  }

  hoje() { return hojeISO(this.agora()); }
  hora() { return horaDe(this.agora()); }

  async temModelo() {
    const t = await this.store.lerVarios([ARQ.exercicios, ARQ.fichas]);
    return t[ARQ.exercicios] != null && t[ARQ.fichas] != null;
  }

  async criarModelo() {
    for (const arquivo of [ARQ.exercicios, ARQ.fichas]) await this.store.executar("modelo.criar", arquivo, { arquivo });
    this._ctx = null;
  }

  /** Acrescenta ao catálogo do usuário os exercícios do modelo que ainda faltam (cardio, abdômen etc.). Não mexe nos que já existem. */
  async completarCatalogo() {
    const { exs } = await this.contexto();
    const faltam = [...M.loadExercicios(EXERCICIOS_MD).keys()].some((id) => !exs.has(id));
    if (!faltam) return false;
    await this.store.executar("catalogo.completar", ARQ.exercicios, {});
    this._ctx = null;
    return true;
  }

  async contexto() {
    const t = Date.now();
    if (this._ctx && t - this._ctx.t < 60_000) return this._ctx.val;
    const val = await contextoDe((p) => this.store.ler(p));
    this._ctx = { t, val };
    return val;
  }

  async datas() {
    return (await this.store.listar(ARQ.sessoes)).map((n) => n.replace(/\.md$/, "")).filter((n) => DATE_RE.test(n)).sort();
  }

  /** Todas as sessões lidas (para histórico, "anterior" e próximo pendente). */
  async sessoes() {
    const datas = await this.datas();
    const t = await this.store.lerVarios(datas.map(sessaoPath));
    return datas.filter((d) => t[sessaoPath(d)] != null).map((d) => ({ data: d, sessao: M.parseSessao(t[sessaoPath(d)]) }));
  }

  async painel() {
    const hoje = this.hoje();
    const [ctx, sessoes] = await Promise.all([this.contexto(), this.sessoes()]);
    const resumo = sessoes.map(({ data, sessao }) => ({ data, ficha: sessao.fm.ficha, status: sessao.fm.status }));
    return { hoje, nome: ctx.nome, fichas: ctx.fichas, exs: ctx.exs, resumo, prox: M.proximo(resumo, hoje, ctx.fichas), sessoes };
  }

  /** Com `textoNovo` (devolvido por uma operação que acabou de gravar) não relê o arquivo: o GitHub pode devolver a versão antiga por alguns segundos. */
  async sessao(data, textoNovo) {
    checkDate(data);
    const [lido, ctx, todas] = await Promise.all([textoNovo != null ? textoNovo : this.store.ler(sessaoPath(data)), this.contexto(), this.sessoes()]);
    const texto = textoNovo != null ? textoNovo : lido;
    if (texto == null) return null;
    const s = M.parseSessao(texto);
    return { data, sessao: s, analise: M.analisar(s, ctx.exs), exs: ctx.exs,
      anteriores: s.exercicios.map((e) => M.anterior(todas, e.id, data)), markdown: texto };
  }

  async _op(tipo, data, args) {
    const r = await this.store.executar(tipo, sessaoPath(data), { data, ...args });
    return r;
  }

  iniciar(ficha, { minimo = false, data = this.hoje() } = {}) { return this._op("sessao.nova", data, { ficha, minimo, hora: this.hora() }); }
  serie(data, ex, { kg, reps, rir, unidade = "reps", serie = null }) { return this._op("serie.add", data, { ex, serie, kg, reps, rir, unidade }); }

  /** Troca o programa: guarda o fichas.md atual em fichas-antigas/ e grava o modelo escolhido. Sessões antigas não mudam. */
  async trocarPrograma(programa, por_semana) {
    const hoje = this.hoje();
    await this.store.executar("programa.arquivar", antigaPath(hoje), { data: hoje });
    await this.store.executar("catalogo.completar", ARQ.exercicios, {}); // programas novos podem usar exercícios novos
    const r = await this.store.executar("programa.trocar", ARQ.fichas, { programa, por_semana });
    this._ctx = null;
    return r;
  }
  async salvarFicha(args) {
    const r = await this.store.executar("ficha.salvar", ARQ.fichas, args);
    this._ctx = null;
    return r;
  }
  async excluirFicha(letra) {
    const r = await this.store.executar("ficha.excluir", ARQ.fichas, { letra });
    this._ctx = null;
    return r;
  }
  async criarExercicio(args) {
    const r = await this.store.executar("exercicio.criar", ARQ.exercicios, args);
    this._ctx = null;
    return r;
  }
  removerSerie(data, ex, serie) { return this._op("serie.remover", data, { ex, serie }); }
  trocar(data, ex, de, novo) { return this._op("exercicio.trocar", data, { ex, de, novo }); }
  concluir(data) { return this._op("sessao.feito", data, { hora: this.hora() }); }

  async opcoesTroca(data, ex) {
    const r = await this.sessao(data);
    const e = r?.sessao.exercicios[ex];
    if (!e) return null;
    const atual = r.exs.get(e.id);
    // Máquina ocupada não bloqueia as outras máquinas; barra, cabo, smith etc. bloqueiam o equipamento.
    const evitar = [...r.sessao.exercicios.map((x) => x.id), ...(e.troca ? [e.troca] : [])]; // o original aparece à parte, como "voltar"
    return { atual, opcoes: M.substituir(e.id, r.exs, { indisponiveis: atual && atual.equipamento !== "maquina" ? [atual.equipamento] : [], evitar }),
      original: e.troca ? r.exs.get(e.troca) : null };
  }
}
