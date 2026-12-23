import { test } from "node:test";
import assert from "node:assert/strict";
import { evolucao, diasAte, somaDias } from "../dieta/evolucao.js";
import { MemoriaStorage, StorageOffline } from "../lib/storage.js";
import { Dieta, OPS } from "../dieta/servico.js";
import { fixture } from "./util.mjs";

const METAS = { kcal_min: 2600, piso_proteina: 140, gordura_min: 60 };
const T = (kcal, p = 150, c = 300, g = 70) => ({ kcal, p, c, g });
const serie = (totais, fim = "2026-12-22") => diasAte(fim, totais.length).map((data, i) => ({ data, total: totais[i] }));
const nada = (n) => Array(n).fill(null);

test("somaDias e diasAte atravessam o ano", () => {
  assert.equal(somaDias("2027-01-01", -1), "2026-12-31");
  assert.deepEqual(diasAte("2027-01-01", 3), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

test("dia sem registro não entra na média nem na contagem", () => {
  const r = evolucao(serie([...nada(7), T(2600), null, T(2000), null, null, null, T(3000)]), METAS, 7);
  assert.equal(r.registrados, 3);
  assert.equal(Math.round(r.macros.kcal.media), 2533);
  assert.equal(r.macros.kcal.bateu, 2); // valor igual ao mínimo conta como batido
  assert.equal(r.barras[1].total, null);
  assert.equal(r.macros.c.bateu, null); // sem carbo_min nas metas
  assert.equal(r.frases.kcal, "Você bateu o mínimo de calorias em 2 de 3 dias registrados. Média de 2.533 kcal por dia.");
  assert.equal(r.frases.c, "Média de 300 g por dia.");
  assert.equal(r.falta, "O que mais falta: calorias, abaixo do mínimo em 1 dia.");
});

test("compara com o período anterior", () => {
  const f = (antes, agora) => evolucao(serie([...Array(7).fill(T(antes)), ...Array(7).fill(T(agora))]), METAS, 7).frases.kcal;
  assert.match(f(2500, 2700), /subindo: nos 7 dias anteriores era 2\.500 kcal\.$/);
  assert.match(f(2700, 2500), /caindo/);
  assert.match(f(2700, 2710), /estável/);
});

test("período vazio e um dia só", () => {
  assert.equal(evolucao(serie(nada(14)), METAS, 7).frases.kcal, "Nenhum dia registrado nos últimos 7 dias.");
  assert.match(evolucao(serie([...nada(13), T(2000)]), METAS, 7).frases.kcal, /^Você não bateu o mínimo de calorias no único dia registrado\./);
});

test("90 dias viram médias de 7 dias, com o último grupo completo", () => {
  const r = evolucao(serie([...nada(179), T(2800)]), METAS, 90);
  assert.equal(r.barras.length, 13);
  assert.equal(r.barras.at(-1).fim, "2026-12-22");
  assert.equal(r.barras.at(-1).ini, "2026-12-16");
  assert.equal(r.barras.at(-1).registrados, 1);
  assert.equal(r.barras.at(-1).total.kcal, 2800);
});

function montar(arquivos, agora) {
  const mem = new MemoriaStorage(arquivos);
  const lidos = [], ler = mem.ler.bind(mem);
  mem.ler = (p) => { lidos.push(p); return ler(p); };
  const store = new StorageOffline({ remoto: mem, ops: OPS });
  return { mem, store, lidos, dieta: new Dieta(store, { agora: () => agora }) };
}
const DIA = "dieta/dias/2026-11-02.md";

test("rota: usa só o que foi comido e deixa o dia aberto de fora", async () => {
  const { dieta } = montar(fixture(), new Date(2026, 10, 3, 12));
  const r = await dieta.get("/api/evolucao", { n: 7 });
  const { analise } = await dieta.estado("2026-11-02");
  assert.equal(r.barras.at(-1).fim, "2026-11-02");
  assert.equal(r.macros.kcal.media, analise.consumido.kcal);
  assert.ok(analise.projetado.kcal > analise.consumido.kcal);
  // ainda de madrugada: 02/11 é o dia aberto
  const cedo = montar(fixture(), new Date(2026, 10, 3, 2)).dieta;
  assert.equal((await cedo.get("/api/evolucao", { n: 7 })).registrados, 0);
  await assert.rejects(dieta.get("/api/evolucao", { n: 5 }), /período/);
});

test("rota: dia só com plano não conta; dia com erro é avisado", async () => {
  const arq = { ...fixture(), "dieta/dias/2026-11-01.md": "---\ndata: 2026-11-01\n---\n# x\n\n## Plano: Janta\n- banana | 100 g\n",
    "dieta/dias/2026-10-31.md": "---\ndata: 2026-10-31\n---\n# x\n\n## 08:00 Café\n- nao-existe | 100 g\n" };
  const r = await montar(arq, new Date(2026, 10, 3, 12)).dieta.get("/api/evolucao", { n: 7 });
  assert.equal(r.registrados, 1);
  assert.deepEqual(r.comErro, ["2026-10-31"]);
});

test("rota: dia importado do chat (incompleto) fica fora da conta, com aviso", async () => {
  const arq = { ...fixture(), "dieta/dias/2026-11-01.md": "---\ndata: 2026-11-01\n---\n# x\n\n## 08:00 Café\n- banana | 100 g\n",
    "dieta/dias/2026-10-31.md": "---\ndata: 2026-10-31\nimportado: registro do chat\n---\n# x\n\n## 08:00 Café\n- banana | 100 g\n" };
  const r = await montar(arq, new Date(2026, 10, 3, 12)).dieta.get("/api/evolucao", { n: 7 });
  assert.equal(r.registrados, 2);
  assert.deepEqual(r.incompletos, ["2026-10-31"]);
  assert.deepEqual(r.comErro, []);
});

test("só baixa de novo o dia que mudou, e sem conexão avisa o que falta", async () => {
  const { dieta, mem, store, lidos } = montar(fixture(), new Date(2026, 10, 3, 12));
  const baixou = () => lidos.filter((p) => p === DIA).length;
  await dieta.get("/api/evolucao", { n: 7 });
  await dieta.get("/api/evolucao", { n: 30 });
  assert.equal(baixou(), 1);
  mem.externo(DIA, fixture()[DIA].replace("pao-forma | 100 g", "pao-forma | 200 g"));
  await dieta.get("/api/evolucao", { n: 7 });
  assert.equal(baixou(), 2);
  mem.offline = true;
  assert.equal((await dieta.get("/api/evolucao", { n: 7 })).registrados, 1);
  delete store.cache[DIA];
  const r = await dieta.get("/api/evolucao", { n: 7 });
  assert.equal(r.registrados, 0);
  assert.deepEqual(r.naoBaixados, ["2026-11-02"]);
});
