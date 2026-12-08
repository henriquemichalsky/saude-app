import test from "node:test";
import assert from "node:assert/strict";
import { GitHubStorage, MemoriaStorage, StorageOffline, Persistencia, ConflitoErro, SemConexaoErro, AuthErro, paraBase64, deBase64 } from "../lib/storage.js";
import { lerConexao, sair, criarStore } from "../lib/conexao.js";
import { Dieta, OPS, diaPath } from "../dieta/servico.js";
import * as M from "../dieta/motor.js";
import { fixture, AreaFalsa } from "./util.mjs";

// ---------------------------------------------------------------- GitHub (fetch de mentira)

function githubFalso() {
  const arquivos = new Map();
  let n = 0;
  const chamadas = [];
  let modo = "ok";
  const resp = (status, body) => ({ status, ok: status >= 200 && status < 300, headers: new Map(), json: async () => body });
  const fetch = async (url, opts = {}) => {
    chamadas.push({ url, opts });
    if (modo === "rede") throw new TypeError("Failed to fetch");
    if (modo === "401") return resp(401, {});
    const path = decodeURIComponent(new URL(url).pathname.replace(/^\/repos\/[^/]+\/[^/]+\/contents\//, ""));
    if (url.endsWith("/repos/eu/dados")) return resp(200, { permissions: { push: true } });
    if (!opts.method || opts.method === "GET") {
      const a = arquivos.get(path);
      if (a) return resp(200, { type: "file", content: paraBase64(a.texto).replace(/(.{60})/g, "$1\n"), sha: a.sha, size: a.texto.length });
      const lista = [...arquivos.keys()].filter((p) => p.startsWith(path + "/"));
      return lista.length ? resp(200, lista.map((p) => ({ type: "file", name: p.slice(path.length + 1), path: p, sha: arquivos.get(p).sha }))) : resp(404, {});
    }
    const b = JSON.parse(opts.body);
    const a = arquivos.get(path);
    if (a && b.sha !== a.sha) return resp(409, {});
    if (!a && b.sha) return resp(422, {});
    const novo = { texto: deBase64(b.content), sha: `s${++n}` };
    arquivos.set(path, novo);
    return resp(a ? 200 : 201, { content: { sha: novo.sha } });
  };
  return { arquivos, chamadas, fetch, set modo(m) { modo = m; } };
}

test("GitHubStorage: UTF-8 ida e volta, sha na gravação, token só no cabeçalho", async () => {
  const gh = githubFalso();
  const s = new GitHubStorage({ owner: "eu", repo: "dados", token: "tok-teste", fetch: gh.fetch, apiBase: "https://api.exemplo" });
  assert.equal(await s.ler("dieta/x.md"), null);
  const texto = "Feijão, açaí, café ☕ — 1.000 g\n";
  const sha1 = await s.gravar("dieta/x.md", texto, null, "cria");
  const lido = await s.ler("dieta/x.md");
  assert.deepEqual(lido, { texto, sha: sha1 });
  await assert.rejects(s.gravar("dieta/x.md", "outro", "sha-velho"), ConflitoErro);
  await assert.rejects(s.gravar("dieta/x.md", "outro", null), ConflitoErro);
  await s.gravar("dieta/x.md", "novo", sha1);
  assert.deepEqual((await s.listar("dieta")).map((e) => e.nome), ["x.md"]);
  assert.deepEqual(await s.listar("nada"), []);
  for (const c of gh.chamadas) {
    assert.ok(!c.url.includes("tok-teste"), "token nunca vai na URL");
    assert.equal(c.opts.headers.Authorization, "Bearer tok-teste");
  }
  gh.modo = "rede";
  await assert.rejects(s.ler("dieta/x.md"), SemConexaoErro);
  gh.modo = "401";
  await assert.rejects(s.ler("dieta/x.md"), AuthErro);
});

test("GitHubStorage: CRLF vira LF na leitura", async () => {
  const gh = githubFalso();
  const s = new GitHubStorage({ owner: "eu", repo: "dados", token: "t", fetch: gh.fetch });
  gh.arquivos.set("a.md", { texto: "a\r\nb\r\n", sha: "x" });
  assert.equal((await s.ler("a.md")).texto, "a\nb\n");
});

// ---------------------------------------------------------------- dieta sobre StorageOffline + memória

function montar(area = new AreaFalsa(), mem = new MemoriaStorage(fixture())) {
  const store = new StorageOffline({ remoto: mem, ops: OPS, persistencia: new Persistencia("saude.dados.dieta.eu/dados", area) });
  const dieta = new Dieta(store, { agora: () => new Date(2026, 11, 8, 9, 30) });
  return { mem, store, dieta, area };
}
const linhasItens = (t) => t.split("\n").filter((l) => l.startsWith("- ") && !l.startsWith("- Consumido") && !/^- (Falta|Plano|Proje|Origem|Sugest|Alerta|ERRO|Recalc)/.test(l));

test("online: grava no GitHub com sha e devolve o estado recalculado", async () => {
  const { mem, dieta } = montar();
  const s = await dieta.post("/api/novo", { data: "2026-12-08" });
  assert.equal(s.existe, true);
  assert.equal(s.pendente, false);
  assert.equal(mem.gravacoes, 1);
  const r = await dieta.post("/api/comi", { data: "2026-12-08", idx: 0, hora: "07:10" });
  assert.equal(r.analise.refeicoes[0].plano, false);
  assert.match((await mem.ler(diaPath("2026-12-08"))).texto, /## 07:10 Café/);
});

test("conflito: outro aparelho gravou antes; a operação é reaplicada na versão nova, nada se perde", async () => {
  const { mem, store, dieta } = montar();
  await dieta.post("/api/novo", { data: "2026-12-08", vazio: true });
  await dieta.get("/api/dia", { data: "2026-12-08" }); // cache local fica com a versão 1
  // outro aparelho adiciona um item direto no GitHub
  const outro = new Dieta(new StorageOffline({ remoto: mem, ops: OPS }), { agora: () => new Date(2026, 11, 8, 10) });
  await outro.post("/api/item", { data: "2026-12-08", refeicao: "Lanche", linha: "banana | 100 g", hora: "10:00" });
  // este aparelho, com cache velho, adiciona outro item
  await dieta.post("/api/item", { data: "2026-12-08", refeicao: "Lanche", linha: "aveia-flocos | 30 g" });
  const final = (await mem.ler(diaPath("2026-12-08"))).texto;
  assert.deepEqual(linhasItens(final), ["- banana | 100 g | pesado", "- aveia-flocos | 30 g | pesado"]);
  assert.equal(store.estado().pendentes, 0);
});

test("conflito entre ler e gravar: tenta de novo uma vez; se persistir, avisa e não grava", async () => {
  const { mem, dieta } = montar();
  await dieta.post("/api/novo", { data: "2026-12-08", vazio: true });
  const gravar = mem.gravar.bind(mem);
  let corridas = 1;
  mem.gravar = async (p, t, sha) => { if (corridas-- > 0) mem.externo(p, (await mem.ler(p)).texto + "\nNota de outro aparelho.\n"); return gravar(p, t, sha); };
  await dieta.post("/api/item", { data: "2026-12-08", refeicao: "A", linha: "banana | 50 g", hora: "08:00" });
  assert.match((await mem.ler(diaPath("2026-12-08"))).texto, /banana \| 50 g/);
  corridas = 99;
  const antes = mem.gravacoes;
  await assert.rejects(dieta.post("/api/item", { data: "2026-12-08", refeicao: "A", linha: "banana | 60 g" }), ConflitoErro);
  assert.equal(mem.gravacoes, antes);
});

test("sem conexão: salva na fila, mostra local, sobrevive a fechar o app e envia ao voltar", async () => {
  const area = new AreaFalsa();
  const { mem, dieta } = montar(area);
  await dieta.post("/api/novo", { data: "2026-12-08" });
  await dieta.get("/api/dia", { data: "2026-12-08" });
  mem.offline = true;
  const r1 = await dieta.post("/api/comi", { data: "2026-12-08", idx: 0, hora: "07:00" });
  assert.equal(r1.pendente, true);
  const r2 = await dieta.post("/api/item", { data: "2026-12-08", refeicao: "Café", linha: "banana | 90 g" });
  assert.equal(r2.pendente, true);
  assert.equal(r2.analise.refeicoes[0].itens.at(-1).ref, "banana");
  // erro de regra offline volta na hora e não entra na fila
  await assert.rejects(dieta.post("/api/item", { data: "2026-12-08", refeicao: "Café", linha: "whey-x | 30 g" }), /pendente/);
  // leitura offline mostra a cópia local com as alterações
  const est = await dieta.get("/api/dia", { data: "2026-12-08" });
  assert.match(est.markdown, /banana \| 90 g/);
  // "fecha o app": outra instância lê a fila do localStorage
  const app2 = montar(area, mem);
  assert.equal(app2.store.estado().pendentes, 2);
  // enquanto isso, outro aparelho mexeu no mesmo dia
  mem.offline = false;
  const outro = new Dieta(new StorageOffline({ remoto: mem, ops: OPS }), { agora: () => new Date(2026, 11, 8, 11) });
  await outro.post("/api/item", { data: "2026-12-08", refeicao: "Lanche fora", linha: "suco-laranja | 300 ml", hora: "11:00" });
  // volta a conexão
  await app2.store.sincronizar();
  assert.equal(app2.store.estado().pendentes, 0);
  const final = (await mem.ler(diaPath("2026-12-08"))).texto;
  assert.match(final, /## 07:00 Café/);
  assert.match(final, /banana \| 90 g/);
  assert.match(final, /suco-laranja \| 300 ml/);
  // o arquivo final é igual a recalcular do zero (bloco automático correto)
  const ctx = await app2.dieta.contexto();
  assert.equal(M.salvarDia(M.parseDay(final), ctx.foods, ctx.metas).texto, final);
});

test("operação offline que não cabe mais (item apagado em outro aparelho) vira aviso, não apaga nada errado", async () => {
  const { mem, store, dieta } = montar();
  await dieta.post("/api/novo", { data: "2026-12-08", vazio: true });
  await dieta.post("/api/item", { data: "2026-12-08", refeicao: "A", linha: "banana | 50 g", hora: "08:00" });
  await dieta.get("/api/dia", { data: "2026-12-08" });
  mem.offline = true;
  await dieta.post("/api/qtd", { data: "2026-12-08", idx: 0, item: 0, qtd: 70 });
  mem.offline = false;
  // outro aparelho removeu a refeição inteira
  const outro = new Dieta(new StorageOffline({ remoto: mem, ops: OPS }));
  await outro.post("/api/remover", { data: "2026-12-08", idx: 0, item: 0 });
  await store.sincronizar();
  const e = store.estado();
  assert.equal(e.pendentes, 0);
  assert.equal(e.rejeitadas.length, 1);
  assert.doesNotMatch((await mem.ler(diaPath("2026-12-08"))).texto, /banana/);
});

test("rotas: variantes do padrão, perfil vai para perfil.md, peso, checar", async () => {
  const { mem, dieta } = montar();
  assert.deepEqual(await dieta.get("/api/variantes"), ["Colação sem leite em pó"]);
  const s = await dieta.post("/api/novo", { data: "2026-12-09", variantes: ["Colação sem leite em pó"] });
  assert.equal(s.analise.refeicoes[1].nome, "Colação sem leite em pó");
  const metasAntes = (await mem.ler("dieta/metas.md")).texto;
  const p = await dieta.post("/api/perfil", { altura_m: 1.82, nascimento: "1990-06-15" });
  assert.equal(p.altura_m, 1.82);
  assert.match((await mem.ler("perfil.md")).texto, /altura_m: 1.82/);
  assert.equal((await mem.ler("dieta/metas.md")).texto, metasAntes);
  const pw = await dieta.post("/api/peso", { data: "2026-12-08", kg: "74,2", valida: true, nota: "a|b" });
  assert.deepEqual(pw.validas.at(-1), ["2026-12-08", 74.2]);
  assert.match((await mem.ler("dieta/pesos.md")).texto, /\| 2026-12-08 \| 74,2 \| sim \| a\/b \|/);
  assert.deepEqual(await dieta.get("/api/dias"), ["2026-11-02", "2026-12-09"]);
  assert.equal((await dieta.get("/api/checar")).length, 1);
  await assert.rejects(dieta.post("/api/novo", { data: "2026-12-09" }), /já existe/);
  await assert.rejects(dieta.get("/api/dia", { data: "ontem" }), /data inválida/);
});

// ---------------------------------------------------------------- conexão

test("sair apaga token, cópia local e fila; dados locais não guardam o token", async () => {
  const area = new AreaFalsa();
  area.setItem("saude.conexao", JSON.stringify({ owner: "eu", repo: "dados", token: "segredo" }));
  area.setItem("outra.coisa", "fica");
  const c = lerConexao(area);
  assert.equal(c.token, "segredo");
  const store = criarStore(c, { app: "dieta", ops: OPS, area });
  store.remoto = new MemoriaStorage(fixture());
  await store.ler("perfil.md");
  const salvo = [...area.m.entries()].filter(([k]) => k.startsWith("saude.dados."));
  assert.equal(salvo.length, 1);
  assert.ok(!salvo[0][1].includes("segredo"));
  await sair(area);
  assert.equal(lerConexao(area), null);
  assert.deepEqual([...area.m.keys()], ["outra.coisa"]);
});

test("rota /api/alimento grava no alimentos.md e o alimento já pode ser usado", async () => {
  const { mem, dieta } = montar();
  await assert.rejects(dieta.post("/api/alimento", { nome: "Cuscuz", base: "100g", kcal: "113", origem: "tabela", fonte: "" }), /sem fonte/);
  const f = await dieta.post("/api/alimento", { nome: "Cuscuz de milho", base: "100g", kcal: "113", p: "2,2", c: "25,3", g: "0,7", origem: "tabela", fonte: "TBCA BRC0000Y" });
  assert.equal(f.id, "cuscuz-de-milho");
  assert.match((await mem.ler("dieta/alimentos.md")).texto, /\| cuscuz-de-milho \| Cuscuz de milho \|/);
  await dieta.post("/api/novo", { data: "2026-12-10", vazio: true });
  const s = await dieta.post("/api/item", { data: "2026-12-10", refeicao: "Café", linha: "cuscuz-de-milho | 200 g", hora: "08:00" });
  assert.equal(s.analise.consumido.kcal, 226);
});
