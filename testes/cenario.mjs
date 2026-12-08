// Cenário fixo de leitura e escrita, usado para comparar o motor JS com o dieta.py item a item.
// Recebe os arquivos (caminho -> texto) e trabalha numa cópia em memória.
import { MemoriaStorage, StorageOffline } from "../lib/storage.js";
import { Dieta, OPS, ARQ, diaPath } from "../dieta/servico.js";
import * as M from "../dieta/motor.js";
import { br } from "../lib/md.js";

export async function gerarDump(arquivos, HOJE) {
const mem = new MemoriaStorage(arquivos);
const store = new StorageOffline({ remoto: mem, ops: OPS });
const [h, mi] = [16, 0];
const agora = () => { const [y, m, d] = HOJE.split("-").map(Number); return new Date(y, m - 1, d, h, mi); };
const dieta = new Dieta(store, { agora });
const out = {};
const ctx = await dieta.contexto();
out.foods = M.foodsOrdenados(ctx.foods).map((f) => ({ ...f }));
out.metas = ctx.metas;
out.busca = Object.fromEntries(["arroz", "ovo", "pao", "frango gr", "leite po", "banana", "requeijão", "x", "a"]
  .map((t) => [t, M.searchFoods(ctx.foods, t).map((f) => f.id)]));
out.dias = {};
for (const p of Object.keys(arquivos).filter((p) => p.startsWith("dieta/dias/")).sort()) {
  const txt = arquivos[p];
  const day = M.parseDay(txt);
  const a = M.analyze(day, ctx.foods, ctx.metas);
  const t = M.dayToText(day, M.renderResumo(a));
  out.dias[p.slice("dieta/dias/".length)] = { analise: a, texto: t, igual_arquivo: t === txt };
}
out.titulos = ["2026-12-08", "2027-01-03", "2024-02-29", "2026-12-13"].map(M.tituloData);
out.br = [0, 0.5, 1.5, 2.5, 0.25, 0.125, 2.675, 1234.5, -0.3, -2.5, 1e6 + 0.05, 3249.5, 52.95, 102.45, 29.05].map((x) => [0, 1, 2].map((c) => br(x, c)));
out.pesos = {};
for (const hj of ["2026-10-15", "2026-10-22", HOJE]) out.pesos[hj] = M.analyzePesos(arquivos[ARQ.pesos], ctx.metas, hj);
out.checar_real = await dieta.checar();

const cen = {};
const snap = async (nome, data) => { cen[nome] = (await mem.ler(diaPath(data))).texto; };
const d = "2027-01-04";
await dieta.post("/api/novo", { data: d }); await snap("novo", d);
await dieta.post("/api/novo", { data: "2027-01-05", variantes: ["Colação sem leite em pó"] }); await snap("variante", "2027-01-05");
await dieta.post("/api/novo", { data: "2027-01-06", vazio: true }); await snap("vazio", "2027-01-06");
await dieta.post("/api/comi", { data: d, idx: 0, hora: "07:30" }); await snap("comi", d);
await dieta.post("/api/item", { data: d, refeicao: "Café", linha: "banana | 80 g | estimado" }); await snap("add_cafe", d);
await dieta.post("/api/item", { data: d, refeicao: "Extra", linha: "@Bolo caseiro | 1 un | porun=350;5;50;14 | origem=estimado | fonte=receita da mãe", hora: "16:00" }); await snap("add_avulso", d);
await dieta.post("/api/qtd", { data: d, idx: 1, item: 0, qtd: 40 }); await snap("qtd", d);
await dieta.post("/api/origem", { data: d, idx: 1, item: 0, origem: "estimado" }); await snap("origem", d);
await dieta.post("/api/remover", { data: d, idx: 2, item: 3 }); await snap("remover", d);
// remover todos os itens da refeição 4 apaga a refeição (o Python do cenário faz de uma vez)
const day4 = M.parseDay((await mem.ler(diaPath(d))).texto).meals[4];
for (let i = day4.items.length - 1; i >= 0; i--) await dieta.post("/api/remover", { data: d, idx: 4, item: i });
await snap("remover_vazia", d);
const idxCol = M.parseDay((await mem.ler(diaPath(d))).texto).meals.findIndex((m) => m.nome === "Colação");
await dieta.post("/api/comi", { data: d, idx: idxCol, hora: "10:00" }); await snap("comi2", d);
await dieta.post("/api/fechar", { data: d }); await snap("fechar", d);
await dieta.post("/api/qtd", { data: d, idx: 0, item: 0, qtd: 120 }); await snap("recalc", d);
out.cenario = cen;

const erros = {};
for (const [nome, [ref, linha]] of Object.entries({ sem_qtd: ["Café", "banana"], qtd_ruim: ["Café", "banana | muito"], sem_fonte: ["Café", "@X | 1 un | porun=1;1;1;1"],
  unidade: ["Café", "banana | 1 un"], nao_existe: ["Café", "xyz | 10 g"], ambigua: ["Zzz", "banana | 10 g"] })) {
  try { await dieta.post("/api/item", { data: "2027-01-05", refeicao: ref, linha, hora: "12:00" }); erros[nome] = null; }
  catch (e) { erros[nome] = e.message; }
}
out.erros = erros;
for (const [data, kg] of [["2026-11-30", 82.4], ["2026-12-07", 82.9], ["2026-12-07", 82.6], ["2026-12-14", 83.1], ["2026-12-21", 83.3]]) {
  await dieta.post("/api/peso", { data, kg, valida: true, nota: "teste | x" });
}
await dieta.post("/api/peso", { data: "2026-12-22", kg: 90.0, valida: false, nota: "" });
out.pesos_texto = (await mem.ler(ARQ.pesos)).texto;
out.pesos_cen = {};
const metas2 = (await dieta.contexto()).metas;
for (const hj of ["2026-12-08", "2026-12-21", "2026-12-28", "2027-01-15"]) out.pesos_cen[hj] = M.analyzePesos(out.pesos_texto, metas2, hj);
out.checar_cen = await dieta.checar();
return out;
}
