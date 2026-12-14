import test from "node:test";
import assert from "node:assert/strict";
import * as M from "../dieta/motor.js";
import { fixture } from "./util.mjs";

const arq = fixture();
const foods = M.loadFoods([["alimentos.md", arq["dieta/alimentos.md"]], ["catalogo-locais.md", arq["dieta/catalogo-locais.md"]]]);
const metas = M.loadMetas(arq["dieta/metas.md"], arq["perfil.md"]);
const ctx = { foods, metas, padrao: arq["dieta/padrao.md"] };

test("perfil.md manda na altura e no nascimento; sem ele, vale o metas.md antigo", () => {
  assert.equal(metas.altura_m, 1.8);
  assert.equal(metas.nascimento, "1990-06-15");
  const antigo = M.loadMetas("---\nmeta_kcal: 3000\naltura_m: 1.70\nnascimento: 2000-01-01\n---\n", null);
  assert.equal(antigo.altura_m, 1.7);
  assert.equal(antigo.nascimento, "2000-01-01");
});

test("ida e volta do arquivo do dia: gravar de novo não muda nada", () => {
  const t1 = M.salvarDia(M.parseDay(arq["dieta/dias/2026-11-02.md"]), foods, metas).texto;
  const t2 = M.salvarDia(M.parseDay(t1), foods, metas).texto;
  assert.equal(t2, t1);
  assert.ok(t1.includes("- @Bolo de cenoura | 80 g | estimado | por100g=330;4,5;50,2;12,8 | origem=estimado | fonte=receita de teste"));
  assert.ok(t1.includes("Notas: comeu fora."));
  assert.ok(!t1.includes("resumo velho"));
  // CRLF entra, LF sai, mesmo conteúdo
  assert.equal(M.salvarDia(M.parseDay(t1.replace(/\n/g, "\r\n")), foods, metas).texto, t1);
});

test("1000 g continua 1000 g depois de gravar (bug do ponto de milhar)", () => {
  let t = M.novoDia("2027-02-01", { ...ctx }, [], true);
  t = M.opItem(t, { refeicao: "Almoço", linha: "arroz-branco-cozido | 1000 g", hora: "12:00" }, ctx);
  assert.ok(t.includes("- arroz-branco-cozido | 1000 g | pesado"));
  const a = M.analyze(M.parseDay(t), foods, metas);
  assert.equal(a.consumido.kcal, 1280);
});

test("regras: número sem origem não entra, pendente não soma, unidade errada recusa", () => {
  const t = M.novoDia("2027-02-02", ctx, [], true);
  const add = (linha) => M.opItem(t, { refeicao: "X", linha, hora: "10:00" }, ctx);
  assert.throws(() => add("@Coisa | 1 un | porun=100;1;1;1"), /sem fonte/);
  assert.throws(() => add("whey-x | 30 g"), /pendente de fonte/);
  assert.throws(() => add("ovo-inteiro | 50 g"), /use a unidade un/);
  assert.throws(() => add("nada-disso | 50 g"), /não está em alimentos.md/);
});

test("sugestão é opcional, mexe só no plano e no máximo ±50 % da porção", () => {
  const t = M.novoDia("2027-02-03", ctx);
  const a = M.analyze(M.parseDay(t), foods, metas);
  assert.ok(a.sugestao.length > 0);
  for (const s of a.sugestao) assert.match(s, /^(Opcional: |Mesmo com|Plano restante|Faltam|Sobram)/);
  for (const m of a.sugestao.join("\n").matchAll(/ (\d+) → (\d+) g/g)) {
    const [de, para] = [Number(m[1]), Number(m[2])];
    assert.ok(para <= de * 1.5 && para >= de * 0.5, `${de} → ${para}`);
  }
  // nada muda no arquivo por causa da sugestão
  assert.ok(!/→/.test(t.split("<!-- auto:inicio")[0]));
});

test("peso: 4 pesagens em ≥ 18 dias; pesagem isolada não muda meta", () => {
  let p = "| data | kg | valida | nota |\n|---|---|---|---|\n";
  p = M.addPesoText(p, "2026-11-01", 80, true, "");
  let r = M.analyzePesos(p, metas, "2026-11-03");
  assert.match(r.decisao, /não ajustar por pesagem isolada/);
  for (const [d, kg] of [["2026-11-08", 80.6], ["2026-11-15", 81.3], ["2026-11-22", 81.9]]) p = M.addPesoText(p, d, kg);
  r = M.analyzePesos(p, metas, "2026-11-23");
  assert.match(r.decisao, /Reduzir ≈ 200 kcal/);
  r = M.analyzePesos(p, metas, "2026-12-10");
  assert.match(r.decisao, /desatualizada/);
  assert.equal(r.idade, 36);
  assert.ok(Math.abs(r.imc - 81.9 / 1.8 ** 2) < 1e-9);
});

test("perfil.md é criado e validado", () => {
  const t = M.setPerfilText(null, 1.755, "1995-03-02", "2026-12-08");
  assert.match(t, /^---\naltura_m: 1.75\nnascimento: 1995-03-02\n---\n/);
  assert.throws(() => M.setPerfilText(t, 3, "1995-03-02", "2026-12-08"), /altura/);
  assert.throws(() => M.setPerfilText(t, 1.8, "2030-01-01", "2026-12-08"), /futuro/);
  const t2 = M.setPerfilText("---\nnome: Fulano\n---\n\n# Perfil\ntexto\n", 1.8, "1990-01-01", "2026-12-08");
  assert.equal(t2, "---\nnome: Fulano\naltura_m: 1.80\nnascimento: 1990-01-01\n---\n\n# Perfil\ntexto\n");
});

test("alimento novo: fonte e kcal obrigatórias, id único, seção própria no fim", () => {
  const base = arq["dieta/alimentos.md"];
  assert.throws(() => M.addFoodText(base, { nome: "Tapioca", base: "100g", kcal: "240", origem: "tabela", fonte: "" }, foods), /sem fonte não entra/);
  assert.throws(() => M.addFoodText(base, { nome: "Tapioca", base: "100g", kcal: "", origem: "tabela", fonte: "TBCA X" }, foods), /falta a kcal/);
  assert.throws(() => M.addFoodText(base, { nome: "Banana prata", base: "100g", kcal: "98", origem: "tabela", fonte: "x" }, foods), /já existe/);
  const r1 = M.addFoodText(base, { nome: "Tapioca | goma", base: "100g", kcal: "240", p: "0,2", c: "59,5", g: "", origem: "tabela", fonte: "TBCA BRC0000X" }, foods);
  assert.equal(r1.id, "tapioca-goma");
  assert.ok(r1.texto.endsWith("| tapioca-goma | Tapioca / goma | 100g | 240 | 0,2 | 59,5 |  | tabela | ok | TBCA BRC0000X |\n"));
  const f2 = M.loadFoods([["alimentos.md", r1.texto]]);
  assert.equal(f2.get("tapioca-goma").kcal, 240);
  assert.equal(f2.get("tapioca-goma").g, null);
  const r2 = M.addFoodText(r1.texto, { nome: "Cuscuz", base: "100g", kcal: "113", origem: "rotulo", fonte: "rótulo" }, f2);
  assert.equal(r2.texto.split(M.SECAO_NOVOS).length, 2);
  assert.equal(M.loadFoods([["a", r2.texto]]).get("cuscuz").origem, "rótulo");
});

test("trocar alimento de um item ajusta unidade e quantidade", () => {
  let t = M.novoDia("2027-02-09", ctx, [], true);
  t = M.opItem(t, { refeicao: "Almoço", linha: "arroz-branco-cozido | 200 g", hora: "12:00" }, ctx);
  const outro = [...foods.values()].find((f) => f.base === "100g" && f.id !== "arroz-branco-cozido" && f.status !== "pendente");
  let t2 = M.opItemEdit(t, { idx: 0, item: 0, acao: "trocar", ref: outro.id, qtd: 40 }, ctx);
  let it = M.parseDay(t2).meals[0].items[0];
  assert.equal(it.ref, outro.id); assert.equal(it.qtd, 40); assert.equal(it.unidade, "g");
  t2 = M.opItemEdit(t, { idx: 0, item: 0, acao: "trocar", ref: outro.id }, ctx);
  assert.equal(M.parseDay(t2).meals[0].items[0].qtd, 200);
  const un = [...foods.values()].find((f) => f.base === "un" && f.status !== "pendente");
  assert.throws(() => M.opItemEdit(t, { idx: 0, item: 0, acao: "trocar", ref: un.id }, ctx), /quantidade/);
  assert.throws(() => M.opItemEdit(t, { idx: 0, item: 0, acao: "trocar", ref: "nao-existe", qtd: 1 }, ctx), /não está/);
});

test("editar valores de item avulso mantém a fonte e marca a edição", () => {
  let t = M.novoDia("2027-02-10", ctx, [], true);
  t = M.opItem(t, { refeicao: "Lanche", linha: "@Molho | 1 un | unidade | porun=45;;; | origem=estimado | fonte=tabela dele", hora: "12:00" }, ctx);
  const a = M.analyze(M.parseDay(t), foods, metas);
  assert.equal(a.refeicoes[0].itens[0].avulso.kcal, 45);
  let t2 = M.opItemEdit(t, { idx: 0, item: 0, acao: "valores", valores: { kcal: 40, p: 0, c: 3, g: "" }, hoje: "10/02/2027" }, ctx);
  t2 = M.opItemEdit(t2, { idx: 0, item: 0, acao: "valores", valores: { kcal: 38, p: 0, c: 3, g: null }, hoje: "11/02/2027" }, ctx);
  const it = M.parseDay(t2).meals[0].items[0];
  assert.equal(it.inline.kcal, 38); assert.equal(it.inline.c, 3); assert.equal(it.inline.g, null);
  assert.equal(it.inline.fonte, "tabela dele; valores editados no app em 11/02/2027");
  assert.throws(() => M.opItemEdit(t, { idx: 0, item: 0, acao: "valores", valores: { kcal: "" }, hoje: "x" }, ctx), /kcal/);
});

test("trocas por proteína e por kcal, arredondando para cima", () => {
  const fr = [...foods.values()].find((f) => f.id === "frango-grelhado");
  const r = M.trocas(foods, "frango-grelhado", 100);
  assert.equal(r.foco, "p");
  assert.ok(r.lista.length > 0);
  for (const l of r.lista) assert.ok(l.p >= fr.p - 1e-9, `${l.id} dá ${l.p} P`);
  assert.ok(!r.lista.some((l) => l.id === "arroz-branco-cozido"));
  const a = M.trocas(foods, "arroz-branco-cozido", 300);
  assert.equal(a.foco, "kcal");
  for (const l of a.lista) assert.ok(l.kcal >= a.origem.kcal - 1e-9);
  assert.ok(!a.lista.some((l) => l.id === "frango-grelhado"));
  assert.throws(() => M.trocas(foods, "nao-existe", 1), /cadastrado/);
});

test("vários itens de uma vez: tudo ou nada", () => {
  const t = M.novoDia("2027-02-11", ctx, [], true);
  const t2 = M.opItens(t, { refeicao: "Janta", linhas: ["arroz-branco-cozido | 300 g", "frango-grelhado | 64 g | estimado"], hora: "20:00" }, ctx);
  const m = M.parseDay(t2).meals.find((x) => x.nome === "Janta");
  assert.equal(m.items.length, 2);
  assert.throws(() => M.opItens(t, { refeicao: "Janta", linhas: ["arroz-branco-cozido | 300 g", "nao-existe | 1 g"], hora: "20:00" }, ctx), /item 2/);
  assert.throws(() => M.opItens(t, { refeicao: "Janta", linhas: [] }, ctx), /nenhum/);
});

test("editar refeição: voltar ao plano, renomear e excluir", () => {
  const t = M.opItens(M.novoDia("2027-02-12", ctx, [], true), { refeicao: "Colação", linhas: ["arroz-branco-cozido | 50 g"], hora: "10:00" }, ctx);
  const idx = M.analyze(M.parseDay(t), ctx.foods, ctx.metas).refeicoes[0].idx;
  const p = M.parseDay(M.opRefeicao(t, { idx, plano: true }, ctx)).meals[0];
  assert.equal(p.plano, true); assert.equal(p.nome, "Colação");
  const r = M.parseDay(M.opRefeicao(t, { idx, nome: "Lanche", hora: "15:30", plano: false }, ctx)).meals[0];
  assert.equal(r.nome, "Lanche"); assert.equal(r.hora, "15:30"); assert.equal(r.items.length, 1);
  assert.equal(M.parseDay(M.opRefeicao(t, { idx, acao: "excluir" }, ctx)).meals.length, 0);
  assert.throws(() => M.opRefeicao(t, { idx, nome: " " }, ctx), /nome/);
});

test("pesagem: sem duplicar, editar e excluir", () => {
  const t0 = "| data | kg | valida | nota |\n|---|---|---|---|\n";
  const t1 = M.addPesoText(t0, "2027-01-02", 80);
  assert.throws(() => M.addPesoText(t1, "2027-01-02", 80), /já está salva/);
  const t2 = M.addPesoText(t1, "2027-01-01", 79);
  const t3 = M.editPesoText(t2, 0, { data: "2027-01-01", kg: 79 }, { data: "2027-01-01", kg: 78.5, valida: true, nota: "" });
  assert.deepEqual(M.loadPesos(t3).map((r) => r.kg), [78.5, 80]);
  assert.deepEqual(M.loadPesos(M.editPesoText(t3, 1, { data: "2027-01-02", kg: 80 }, null)).map((r) => r.kg), [78.5]);
  assert.throws(() => M.editPesoText(t3, 1, { data: "2027-01-02", kg: 99 }, null), /mudou/);
});

test("sugestão não derruba carboidrato abaixo do mínimo", () => {
  const foods = ctx.foods;
  const it = { ref: "arroz-branco-cozido", qtd: 320, unidade: "g", erro: "" };
  const meals = [{ nome: "Janta", plano: true, itens: [it] }];
  const metas = { ...ctx.metas, ajuste: ["arroz-branco-cozido"], carbo_min: 400, gordura_min: 70, kcal_alvo_min: 3200, kcal_alvo_max: 3400 };
  const proj = { kcal: 3465, p: 176, c: 425, g: 73 };
  const s = M.suggest(meals, 3250 - 3465, foods, metas, proj, 3250, 145);
  const m = s[0].match(/320 → (\d+) g/);
  assert.ok(m, s.join(" "));
  const c = foods.get("arroz-branco-cozido").c / 100;
  assert.ok(proj.c - (320 - Number(m[1])) * c >= 400);
  assert.match(M.suggest(meals, 3250 - 3465, foods, metas, { ...proj, c: 400 }, 3250, 145)[0], /carboidrato/);
});
