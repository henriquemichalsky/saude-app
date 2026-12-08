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
