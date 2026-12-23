// Liga o motor ao armazenamento. Mantém as mesmas rotas /api/... do servidor Python,
// só que resolvidas aqui mesmo no navegador ("roteador virtual").
import * as M from "./motor.js";
import { evolucao, diasAte, somaDias, PERIODOS } from "./evolucao.js";
import { RegraErro, checkDate, hojeISO, diaDaDieta, DATE_RE } from "../lib/md.js";

export const ARQ = {
  perfil: "perfil.md",
  alimentos: "dieta/alimentos.md",
  catalogo: "dieta/catalogo-locais.md",
  padrao: "dieta/padrao.md",
  metas: "dieta/metas.md",
  pesos: "dieta/pesos.md",
  dias: "dieta/dias",
};
export const diaPath = (data) => `${ARQ.dias}/${checkDate(data)}.md`;

const PESOS_NOVO = "# Pesagens\n\n| data | kg | valida | nota |\n|---|---|---|---|\n";

async function contextoDe(ler) {
  const [alimentos, catalogo, metas, perfil, padrao] = await Promise.all(
    [ARQ.alimentos, ARQ.catalogo, ARQ.metas, ARQ.perfil, ARQ.padrao].map(ler));
  if (metas == null) throw new RegraErro(`falta ${ARQ.metas} no repositório de dados`);
  return {
    foods: M.loadFoods([["alimentos.md", alimentos], ["catalogo-locais.md", catalogo]]),
    metas: M.loadMetas(metas, perfil),
    padrao: padrao ?? "",
  };
}

const exigeDia = (texto, a) => {
  if (texto == null) throw new RegraErro(`não existe dias/${a.data}.md; crie o dia primeiro`);
  return texto;
};

/** Operações registradas no StorageOffline: (textoAtual, args, ctx) -> novoTexto. Determinísticas. */
export const OPS = {
  async "dia.novo"(texto, a, c) {
    if (texto != null) throw new RegraErro(`dias/${a.data}.md já existe`);
    return M.novoDia(a.data, await contextoDe(c.ler), a.variantes || [], !!a.vazio);
  },
  async "dia.item"(texto, a, c) { return M.opItem(exigeDia(texto, a), a, await contextoDe(c.ler)); },
  async "dia.refeicao"(texto, a, c) { return M.opRefeicao(exigeDia(texto, a), a, await contextoDe(c.ler)); },
  async "dia.itens"(texto, a, c) { return M.opItens(exigeDia(texto, a), a, await contextoDe(c.ler)); },
  async "dia.comi"(texto, a, c) { return M.opComi(exigeDia(texto, a), a, await contextoDe(c.ler)); },
  async "dia.editar"(texto, a, c) { return M.opItemEdit(exigeDia(texto, a), a, await contextoDe(c.ler)); },
  async "dia.fechar"(texto, a, c) { return M.opFechar(exigeDia(texto, a), a, await contextoDe(c.ler)); },
  async "peso.add"(texto, a) { return M.addPesoText(texto ?? PESOS_NOVO, a.data, a.kg, a.valida, a.nota); },
  async "peso.editar"(texto, a) { return M.editPesoText(texto ?? PESOS_NOVO, a.i, a.antes, a.novo); },
  async "alimento.novo"(texto, a, c) { return M.addFoodText(texto, a, (await contextoDe(c.ler)).foods).texto; },
  async "perfil.set"(texto, a) { return M.setPerfilText(texto, a.altura_m, a.nascimento, a.hoje); },
};

export const mensagemCommit = (op) => {
  const a = op.args || {};
  const n = { "dia.novo": "novo dia", "dia.item": "adiciona item", "dia.refeicao": "edita refeição", "dia.itens": `adiciona ${(a.linhas || []).length} itens`, "dia.comi": "marca refeição comida",
    "dia.editar": `edita item (${a.acao})`, "dia.fechar": "fecha o dia", "peso.add": "registra pesagem", "peso.editar": "corrige pesagem", "alimento.novo": `cadastra alimento ${a.nome || ""}`, "perfil.set": "atualiza perfil" }[op.tipo] || op.tipo;
  return `dieta: ${n}${a.data ? ` ${a.data}` : ""}`;
};

const horaAgora = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

export class Dieta {
  /** store: StorageOffline (ou algo com ler, lerVarios, listar, executar). */
  constructor(store, { agora = () => new Date() } = {}) {
    this.store = store;
    this.agora = agora;
  }

  hoje() { return hojeISO(this.agora()); }
  /** Dia aberto por padrão: vira às 06:00 (o que se come de madrugada fecha o dia anterior). */
  dia() { return diaDaDieta(this.agora()); }

  /** Tabelas de apoio (alimentos, metas, perfil, padrão). Guardadas por 60 s para não reler a cada toque. */
  async contexto() {
    const t = Date.now();
    if (this._ctx && t - this._ctx.t < 60_000) return this._ctx.val;
    const val = await contextoDe((p) => this.store.ler(p));
    this._ctx = { t, val };
    return val;
  }
  esquecerContexto() { this._ctx = null; }

  async estado(data, textoDia) {
    checkDate(data);
    const texto = textoDia !== undefined ? textoDia : await this.store.ler(diaPath(data));
    const ctx = await this.contexto();
    const nome = ctx.metas.nome || "";
    if (texto == null) return { data, existe: false, titulo: M.tituloData(data), nome };
    const day = M.parseDay(texto);
    return { data, existe: true, titulo: day.titulo, analise: M.analyze(day, ctx.foods, ctx.metas), markdown: texto, nome,
      metas: Object.fromEntries(Object.entries(ctx.metas).filter(([k, v]) => typeof v === "number" && k !== "altura_m")),
      limites: { gordura_min: ctx.metas.gordura_min ?? null, gordura_max: ctx.metas.gordura_max ?? null } };
  }

  async pesos() {
    const [texto, ctx] = await Promise.all([this.store.ler(ARQ.pesos), this.contexto()]);
    return M.analyzePesos(texto ?? PESOS_NOVO, ctx.metas, this.hoje());
  }

  /** Totais comidos nos últimos n dias completos (o dia aberto fica de fora), comparados com os n anteriores. */
  async evolucao(n) {
    if (!PERIODOS.includes(n)) throw new RegraErro(`período inválido: use ${PERIODOS.join(", ")} dias`);
    const datas = diasAte(somaDias(this.dia(), -1), 2 * n);
    const [textos, ctx] = await Promise.all([this.store.lerDaPasta(ARQ.dias, datas.map((d) => `${d}.md`)), this.contexto()]);
    const naoBaixados = [], comErro = [], incompletos = [];
    const dias = datas.map((data, i) => {
      const texto = textos[`${data}.md`], visivel = i >= n;
      if (texto === undefined) return { data, total: null };
      if (texto === null) { if (visivel) naoBaixados.push(data); return { data, total: null }; }
      try {
        const day = M.parseDay(texto), a = M.analyze(day, ctx.foods, ctx.metas), comidas = a.refeicoes.filter((m) => !m.plano);
        // item com erro soma zero e deixaria o dia menor do que foi: melhor fora da conta, com aviso
        if (comidas.some((m) => m.itens.some((it) => it.erro))) throw new RegraErro("item com erro");
        // importado do chat traz só parte do dia: não dá para comparar com o mínimo
        if (day.fm.importado) { if (visivel) incompletos.push(data); return { data, total: null }; }
        return { data, total: comidas.some((m) => m.itens.length) ? a.consumido : null };
      } catch { if (visivel) comErro.push(data); return { data, total: null }; }
    });
    return { ...evolucao(dias, ctx.metas, n), naoBaixados, comErro, incompletos };
  }

  async _op(tipo, arquivo, args) {
    const r = await this.store.executar(tipo, arquivo, args);
    if (tipo === "perfil.set" || tipo === "alimento.novo") this.esquecerContexto();
    return r;
  }

  /** Mesmas rotas GET do servidor Python. */
  async get(path, q = {}) {
    switch (path) {
      case "/api/dia": return this.estado(checkDate(q.data || this.dia()));
      case "/api/alimentos": {
        const { foods } = await this.contexto();
        const lst = q.q ? M.searchFoods(foods, q.q) : M.foodsOrdenados(foods);
        return lst.map((f) => ({ ...f }));
      }
      case "/api/trocas": {
        const { foods } = await this.contexto();
        return M.trocas(foods, String(q.ref || ""), Number(q.qtd), q.foco || null);
      }
      case "/api/dias": return (await this.store.listar(ARQ.dias)).map((n) => n.replace(/\.md$/, "")).filter((n) => DATE_RE.test(n)).sort();
      case "/api/peso": return this.pesos();
      case "/api/evolucao": return this.evolucao(Number(q.n));
      case "/api/variantes": return [...M.loadPadrao((await this.contexto()).padrao).variantes.values()].map((v) => v.nome);
      case "/api/checar": return this.checar();
      default: throw new RegraErro("rota desconhecida");
    }
  }

  /** Mesmas rotas POST do servidor Python. Hora e data de hoje são fixadas aqui, para a fila offline repetir igual. */
  async post(path, b = {}) {
    const agora = this.agora();
    const hora = horaAgora(agora);
    const hoje = hojeISO(agora);
    if (path === "/api/perfil") {
      const altura = Number(b.altura_m);
      await this._op("perfil.set", ARQ.perfil, { altura_m: altura, nascimento: String(b.nascimento || ""), hoje });
      return this.pesos();
    }
    if (path === "/api/alimento") {
      const f = { nome: String(b.nome || ""), base: b.base, kcal: b.kcal, p: b.p, c: b.c, g: b.g, origem: String(b.origem || ""), fonte: String(b.fonte || "") };
      const antes = new Set((await this.contexto()).foods.keys());
      M.addFoodText("", f, (await this.contexto()).foods); // valida antes (erro volta na hora)
      await this._op("alimento.novo", ARQ.alimentos, f);
      const novo = [...(await this.contexto()).foods.values()].find((x) => !antes.has(x.id));
      return novo ? { ...novo } : null;
    }
    const data = checkDate(b.data || "");
    const arq = diaPath(data);
    let r;
    if (path === "/api/novo") r = await this._op("dia.novo", arq, { data, variantes: b.variantes || [], vazio: !!b.vazio });
    else if (path === "/api/item") {
      if (typeof b.linha !== "string") throw new RegraErro("faltou a linha do item");
      r = await this._op("dia.item", arq, { data, refeicao: b.refeicao, linha: b.linha, hora: b.hora || hora, plano: !!b.plano });
    } else if (path === "/api/itens") {
      if (!Array.isArray(b.linhas) || !b.linhas.every((l) => typeof l === "string")) throw new RegraErro("faltou a lista de itens");
      r = await this._op("dia.itens", arq, { data, refeicao: b.refeicao, linhas: b.linhas, hora: b.hora || hora, plano: !!b.plano });
    } else if (path === "/api/comi") r = await this._op("dia.comi", arq, { data, idx: int(b.idx), horaInformada: b.hora || "", hora });
    else if (path === "/api/refeicao") r = await this._op("dia.refeicao", arq, { data, idx: int(b.idx), acao: b.acao === "excluir" ? "excluir" : "editar", nome: b.nome, hora: b.hora, plano: !!b.plano });
    else if (path === "/api/remover") r = await this._op("dia.editar", arq, { data, acao: "remover", idx: int(b.idx), item: int(b.item), apagar_vazia: b.apagar_vazia !== false });
    else if (path === "/api/qtd") r = await this._op("dia.editar", arq, { data, acao: "qtd", idx: int(b.idx), item: int(b.item), qtd: Number(b.qtd) });
    else if (path === "/api/trocar") r = await this._op("dia.editar", arq, { data, acao: "trocar", idx: int(b.idx), item: int(b.item), ref: String(b.ref || ""), qtd: b.qtd ?? null });
    else if (path === "/api/valores") r = await this._op("dia.editar", arq, { data, acao: "valores", idx: int(b.idx), item: int(b.item), valores: b.valores || {}, hoje: hoje.split("-").reverse().join("/") });
    else if (path === "/api/origem") r = await this._op("dia.editar", arq, { data, acao: "origem", idx: int(b.idx), item: int(b.item), origem: b.origem });
    else if (path === "/api/fechar") r = await this._op("dia.fechar", arq, { data, hoje });
    else if (path === "/api/peso-editar") {
      const n = (x) => Number(String(x).replace(",", "."));
      const novo = b.excluir ? null : { data: String(b.data), kg: n(b.kg), valida: b.valida !== false, nota: String(b.nota || "") };
      await this._op("peso.editar", ARQ.pesos, { data, i: int(b.i), antes: { data: String(b.antes?.data), kg: n(b.antes?.kg) }, novo });
      return this.pesos();
    } else if (path === "/api/peso") {
      const kg = Number(String(b.kg).replace(",", "."));
      await this._op("peso.add", ARQ.pesos, { data, kg, valida: b.valida !== false, nota: String(b.nota || "") });
      return this.pesos();
    } else throw new RegraErro("rota desconhecida");
    const est = await this.estado(data, r.texto);
    est.pendente = r.pendente;
    return est;
  }

  async checar() {
    const nomes = (await this.store.listar(ARQ.dias)).filter((n) => n.endsWith(".md"));
    const t = await this.store.lerVarios([ARQ.alimentos, ARQ.catalogo, ARQ.metas, ARQ.perfil, ARQ.padrao, ARQ.pesos,
      ...nomes.map((n) => `${ARQ.dias}/${n}`)]);
    return M.checkAll({ alimentos: t[ARQ.alimentos], catalogo: t[ARQ.catalogo], metas: t[ARQ.metas] ?? "", perfil: t[ARQ.perfil],
      padrao: t[ARQ.padrao] ?? "", pesos: t[ARQ.pesos] ?? "", dias: nomes.map((n) => [n, t[`${ARQ.dias}/${n}`] ?? ""]) });
  }
}

function int(v) {
  const n = Number(v);
  if (!Number.isInteger(n)) throw new RegraErro(`número inteiro inválido: '${v}'`);
  return n;
}
