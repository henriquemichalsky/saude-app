import test from "node:test";
import assert from "node:assert/strict";
import { MemoriaStorage, StorageOffline, Persistencia } from "../lib/storage.js";
import { RegraErro, setFrontMatter } from "../lib/md.js";
import * as M from "../treino/motor.js";
import { escala } from "../treino/grafico.js";
import { Treino, OPS, mensagemCommit, ARQ, sessaoPath } from "../treino/servico.js";
import { EXERCICIOS_MD, FICHAS_MD, PROGRAMAS } from "../treino/modelo.js";
import { AreaFalsa, DADOS } from "./util.mjs";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Só perfil.md e treino/ dos dados fictícios.
const lf = (p) => readFileSync(p, "utf8").replace(/\r\n?/g, "\n");
function dadosTreino() {
  const out = { "perfil.md": lf(join(DADOS, "perfil.md")) };
  const andar = (dir) => { for (const f of readdirSync(dir)) { const p = join(dir, f);
    if (statSync(p).isDirectory()) andar(p); else if (f.endsWith(".md") && f !== "README.md") out[relative(DADOS, p).split("\\").join("/")] = lf(p); } };
  andar(join(DADOS, "treino"));
  return out;
}
const exs = M.loadExercicios(EXERCICIOS_MD);
const fichas = M.loadFichas(FICHAS_MD, exs);

function montar(arquivos = dadosTreino(), quando = "2026-11-04T19:00") {
  const remoto = new MemoriaStorage(arquivos);
  const store = new StorageOffline({ remoto, ops: OPS, mensagem: mensagemCommit, persistencia: new Persistencia("saude.dados.treino.t/d", new AreaFalsa()) });
  return { remoto, store, t: new Treino(store, { agora: () => new Date(quando) }) };
}

test("modelo: catálogo e fichas válidos, ficha D opcional, 3 primeiros são principais", () => {
  assert.ok(exs.size > 40);
  assert.deepEqual(fichas.fichas.map((f) => f.letra), ["A", "B", "C", "D"]);
  assert.equal(fichas.fichas[3].opcional, true);
  assert.equal(fichas.nivel, "N1");
  assert.equal(fichas.rir, 3);
  assert.equal(fichas.fichas[2].itens[2].nota, "barra neutra aberta · nº 4 (ocupada: 3)");
  assert.deepEqual(M.parseAlvo("1-2 x 12-15"), { series: 1, seriesMax: 2, reps: "12-15", unidade: "reps", texto: "1-2x12-15" });
  assert.equal(M.parseAlvo("—").texto, "—");
  assert.throws(() => M.parseAlvo("muitas"), RegraErro);
});

test("fichas: exercício fora do catálogo é recusado", () => {
  assert.throws(() => M.loadFichas("## A · X · seg\n- nao-existe | 2 x 8\n", exs), /não está em exercicios.md/);
});

test("sessão: cria, registra séries, troca, conclui; texto relido igual", () => {
  let tx = M.novaSessao("2026-11-04", "B", fichas, exs, { hora: "19:00" });
  assert.match(tx, /^---\ndata: 2026-11-04\nficha: B\nstatus: aberto\ninicio: 19:00/);
  assert.match(tx, /# 04\/11\/2026 \(quarta\) · Treino B · Legs/);
  tx = M.opSerieAdd(tx, { ex: 0, kg: 40, reps: 8, rir: 3 });
  tx = M.opSerieAdd(tx, { ex: 0, kg: 42.5, reps: 7 });
  tx = M.opSerieAdd(tx, { ex: 3, kg: null, reps: 15 });
  assert.match(tx, /- 40 kg x 8 \| RIR 3\n- 42,5 kg x 7\n/);
  assert.match(tx, /- PC x 15/);
  tx = M.opTrocar(tx, { ex: 1, de: "leg-curl-sentado", novo: "leg-curl-deitado" }, exs);
  assert.match(tx, /## leg-curl-deitado\nalvo: 2x10\ntroca: leg-curl-sentado/);
  // voltar ao original limpa a marca
  const volta = M.opTrocar(tx, { ex: 1, de: "leg-curl-deitado", novo: "leg-curl-sentado" }, exs);
  assert.doesNotMatch(volta, /troca:/);
  assert.equal(M.montarSessao(M.parseSessao(tx)), tx);
  const a = M.analisar(M.parseSessao(tx), exs);
  assert.equal(a.volume, 40 * 8 + 42.5 * 7);   // PC não entra no volume
  assert.equal(a.series, 3);
  assert.deepEqual(a.porGrupo, { quadriceps: 2, panturrilha: 1 });
  tx = M.opFeito(tx, { hora: "19:50" });
  assert.equal(M.analisar(M.parseSessao(tx), exs).duracao, 50);
  assert.throws(() => M.opSerieAdd(tx, { ex: 0, kg: 40, reps: 8 }), /já foi concluído/);
});

test("regras de registro: limites, troca com séries, troca de exercício que mudou, concluir vazio", () => {
  const tx = M.novaSessao("2026-11-04", "A", fichas, exs, { minimo: true });
  assert.equal(M.parseSessao(tx).exercicios.length, 3);
  assert.match(tx, /minimo: sim/);
  assert.throws(() => M.opSerieAdd(tx, { ex: 0, kg: 40, reps: 0 }), /repetições/);
  assert.throws(() => M.opSerieAdd(tx, { ex: 9, kg: 40, reps: 8 }), /não existe/);
  assert.throws(() => M.opFeito(tx, {}), /pelo menos uma série/);
  assert.throws(() => M.opTrocar(tx, { ex: 0, de: "outro", novo: "supino-reto-halteres" }, exs), /mudou em outro aparelho/);
  const comSerie = M.opSerieAdd(tx, { ex: 0, kg: 20, reps: 8 });
  assert.throws(() => M.opTrocar(comSerie, { ex: 0, de: "supino-inclinado-halteres", novo: "supino-maquina" }, exs), /apague-as/);
});

const fichasDe = (id) => M.loadFichas(PROGRAMAS.find((p) => p.id === id).texto, exs);
const R = (data, ficha) => ({ data, ficha, status: "feito" });

test("próximo ABC + D: ciclo A→B→C, pendente não pula, nunca dois no mesmo dia, D só com a meta cumprida", () => {
  assert.equal(M.proximo([], "2026-11-02", fichas).letra, "A");
  const r = [R("2026-11-02", "A")];
  assert.equal(M.proximo(r, "2026-11-03", fichas).letra, "B");
  assert.equal(M.proximo(r, "2026-11-05", fichas).letra, "B"); // faltou quarta: continua B
  const hoje = M.proximo([...r, R("2026-11-04", "B")], "2026-11-04", fichas);
  assert.equal(hoje.jaTreinouHoje, true);
  const sem = [...r, R("2026-11-04", "B"), R("2026-11-06", "C")];
  const sab = M.proximo(sem, "2026-11-07", fichas);
  assert.equal(sab.letra, "A");
  assert.equal(sab.opcional, "D");
  assert.equal(sab.obrigSemana, 3);
  assert.equal(M.proximo(sem.slice(0, 2), "2026-11-07", fichas).opcional, null); // meta não cumprida
  const comD = M.proximo([...sem, R("2026-11-07", "D")], "2026-11-08", fichas);
  assert.equal(comD.letra, "A");            // D não mexe no ciclo
  assert.equal(comD.opcional, null);        // D já feito na semana
});

test("próximo Full Body 3x: sempre A, meta conta sessões (não fichas diferentes)", () => {
  const f = fichasDe("full-body");
  assert.deepEqual(f.ciclo, ["A"]);
  const r = [R("2026-11-02", "A"), R("2026-11-04", "A")];
  const p = M.proximo(r, "2026-11-05", f);
  assert.equal(p.letra, "A");
  assert.equal(p.obrigSemana, 2);
  assert.equal(p.meta, 3);
  const cinco = M.loadFichas(setFrontMatter(PROGRAMAS[1].texto, { por_semana: 5 }), exs);
  assert.equal(M.proximo(r, "2026-11-05", cinco).meta, 5);
});

test("próximo PPL e Upper/Lower: ciclo vem da ordem do arquivo", () => {
  const ppl = fichasDe("ppl");
  assert.deepEqual(ppl.fichas.map((x) => x.nome), ["Push", "Pull", "Legs"]);
  assert.equal(M.proximo([R("2026-11-02", "A"), R("2026-11-03", "B")], "2026-11-04", ppl).letra, "C");
  assert.equal(M.proximo([R("2026-11-04", "C")], "2026-11-05", ppl).letra, "A");
  const ul = fichasDe("upper-lower");
  assert.equal(ul.por_semana, 4);
  assert.equal(M.proximo([R("2026-11-02", "A"), R("2026-11-03", "B"), R("2026-11-05", "A")], "2026-11-06", ul).letra, "B");
  // programa trocado: última ficha (C) não existe mais no Upper/Lower -> recomeça do A
  assert.equal(M.proximo([R("2026-11-02", "C")], "2026-11-03", ul).letra, "A");
});

test("fichas: cabeçalho configura mínimo, meta e níveis; arquivo com tudo opcional é recusado", () => {
  const txt = "---\nprincipais: 2\npor_semana: 5\nniveis: 4\n---\n## A · X · seg\n- supino-maquina | 2 x 8\n- peck-deck | 2 x 10\n- extensora | 2 x 10\n## B · Y · ter · opcional\n- leg-press | 2 x 10\n";
  const f = M.loadFichas(txt, exs);
  assert.deepEqual([f.principais, f.por_semana, f.niveis, f.ciclo.join("")], [2, 5, 4, "A"]);
  assert.equal(M.parseSessao(M.novaSessao("2026-11-02", "A", f, exs, { minimo: true })).exercicios.length, 2);
  assert.throws(() => M.loadFichas("## A · X · seg · opcional\n- leg-press | 2 x 10\n", exs), /pelo menos uma obrigatória/);
  assert.throws(() => M.loadFichas("---\npor_semana: 9\n---\n## A · X · seg\n- leg-press | 2 x 10\n", exs), /por_semana/);
});

test("tempo: alvo e séries em segundos e minutos; tempo não entra no volume", () => {
  assert.deepEqual(M.parseAlvo("3 x 30 s"), { series: 3, seriesMax: 3, reps: "30", unidade: "s", texto: "3x30 s" });
  assert.equal(M.parseAlvo("20 min").unidade, "min");
  assert.equal(M.parseAlvo("1 x 15-20 min").texto, "1x15-20 min");
  let tx = M.novaSessao("2026-11-02", "A", fichasDe("full-body"), exs);
  const ip = M.parseSessao(tx).exercicios.findIndex((e) => e.id === "prancha");
  tx = M.opSerieAdd(tx, { ex: ip, kg: null, reps: 30, unidade: "s" });
  tx = M.opSerieAdd(tx, { ex: ip, kg: 10, reps: 45, unidade: "s" });
  tx = M.opSerieAdd(tx, { ex: 0, kg: 100, reps: 10 });
  assert.match(tx, /- PC x 30 s\n- 10 kg x 45 s\n/);
  const s = M.parseSessao(tx);
  assert.equal(s.exercicios[ip].series[1].unidade, "s");
  assert.equal(M.montarSessao(s), tx);
  assert.equal(M.analisar(s, exs).volume, 1000);
  assert.throws(() => M.opSerieAdd(tx, { ex: ip, reps: 5000, unidade: "s" }), /tempo inválido/);
  // cardio: "- 20 min" sem carga
  const c = M.montarSessao({ fm: { data: "2026-11-02" }, titulo: "t", exercicios: [{ id: "bicicleta", alvo: "20 min", troca: "", nota: "", extras: [], series: [{ kg: null, reps: 20, unidade: "min", rir: null, nota: "" }] }] });
  assert.match(c, /\n- 20 min\n/);
  assert.equal(M.parseSessao(c).exercicios[0].series[0].unidade, "min");
  assert.throws(() => M.parseSessao("# t\n## supino-maquina\n- 8\n"), /série/);
});

test("todos os programas prontos são válidos contra o catálogo", () => {
  for (const p of PROGRAMAS) {
    const f = M.loadFichas(p.texto, exs);
    assert.ok(f.ciclo.length >= 1, p.id);
    assert.equal(f.por_semana, p.por_semana, p.id);
  }
});

test("substituir: mesmo grupo, sem o equipamento ocupado, sem repetir os da sessão, equipamentos variados", () => {
  const ops = M.substituir("supino-reto-barra", exs, { indisponiveis: ["barra"] });
  assert.equal(ops.length, 3);
  for (const e of ops) { assert.equal(e.grupo, "peito"); assert.notEqual(e.equipamento, "barra"); assert.equal(e.mecanica, "composto"); }
  assert.equal(new Set(ops.map((e) => e.equipamento)).size, 3);
  assert.equal(ops[0].id, "supino-reto-halteres"); // nome mais parecido
  const ev = M.substituir("supino-reto-barra", exs, { indisponiveis: ["barra"], evitar: ["supino-reto-halteres"] });
  assert.ok(!ev.some((e) => e.id === "supino-reto-halteres"));
  assert.deepEqual(M.substituir("nao-existe", exs), []);
});

test("serviço: cria modelo só se faltar, inicia, registra, troca e conclui pelo store", async () => {
  const { remoto, t } = montar({ "perfil.md": "---\naltura_m: 1.80\n---\n" });
  assert.equal(await t.temModelo(), false);
  await t.criarModelo();
  assert.equal(await t.temModelo(), true);
  assert.equal((await remoto.ler(ARQ.fichas)).texto, FICHAS_MD);
  await t.criarModelo(); // segunda vez não sobrescreve
  const d = t.hoje();
  await t.iniciar("A");
  await assert.rejects(t.iniciar("B"), /Nunca dois no mesmo dia/);
  await t.serie(d, 0, { kg: 22, reps: 8, rir: 3 });
  const tr = await t.opcoesTroca(d, 1);
  assert.equal(tr.atual.id, "supino-maquina");
  assert.ok(tr.opcoes.every((e) => e.id !== "supino-maquina" && e.id !== "supino-inclinado-halteres"));
  // máquina ocupada não bloqueia outra máquina: leg curl sentado -> leg curl deitado primeiro
  const { t: t2 } = montar(undefined, "2026-11-11T19:00");
  await t2.iniciar("B");
  assert.equal((await t2.opcoesTroca("2026-11-11", 1)).opcoes[0].id, "leg-curl-deitado");
  await t.trocar(d, 1, "supino-maquina", tr.opcoes[0].id);
  await t.concluir(d);
  const s = await t.sessao(d);
  assert.equal(s.sessao.fm.status, "feito");
  assert.equal(s.sessao.exercicios[1].troca, "supino-maquina");
  assert.equal(s.analise.volume, 176);
});

test("serviço: painel com dados de teste e séries anteriores do mesmo exercício", async () => {
  const { t } = montar();
  const p = await t.painel();
  assert.equal(p.prox.letra, "B");
  assert.equal(p.resumo.length, 1);
  await t.iniciar("A", { data: "2026-11-09" });
  const s = await t.sessao("2026-11-09");
  assert.deepEqual(s.anteriores[0], { data: "2026-11-02", series: [{ kg: 22, reps: 8, unidade: "reps", rir: 3, nota: "" }, { kg: 22, reps: 8, unidade: "reps", rir: 3, nota: "" }] });
  assert.equal(s.anteriores[3], null);
});

test("offline: série registrada sem conexão vai para a fila e sobe depois, sobre a versão nova", async () => {
  const { remoto, store, t } = montar();
  const d = "2026-11-10";
  await t.iniciar("A", { data: d });
  await t.serie(d, 2, { kg: 30, reps: 12 });
  remoto.offline = true;
  const r = await t.serie(d, 2, { kg: 30, reps: 10 });
  assert.equal(r.pendente, true);
  remoto.offline = false;
  // outro aparelho acrescentou uma série no mesmo arquivo nesse meio-tempo
  remoto.externo(sessaoPath(d), (await remoto.ler(sessaoPath(d))).texto.replace("- 30 kg x 12\n", "- 30 kg x 12\n- 30 kg x 11\n"));
  await store.sincronizar();
  const txt = (await remoto.ler(sessaoPath(d))).texto;
  assert.match(txt, /- 30 kg x 12\n- 30 kg x 11\n- 30 kg x 10\n/);
  assert.equal(store.estado().pendentes, 0);
});

test("serviço: trocar programa guarda o fichas.md antigo e não mexe nas sessões feitas", async () => {
  const { remoto, t } = montar(undefined, "2026-11-12T08:00");
  const antes = (await remoto.ler(ARQ.fichas)).texto;
  const sessaoAntes = (await remoto.ler("treino/sessoes/2026-11-02.md")).texto;
  await t.trocarPrograma("full-body", 4);
  assert.equal((await remoto.ler("treino/fichas-antigas/fichas-2026-11-12.md")).texto, antes);
  const novo = (await remoto.ler(ARQ.fichas)).texto;
  assert.match(novo, /programa: Full Body\npor_semana: 4/);
  assert.equal((await remoto.ler("treino/sessoes/2026-11-02.md")).texto, sessaoAntes);
  const p = await t.painel();
  assert.equal(p.prox.letra, "A");
  assert.equal(p.prox.meta, 4);
  // segunda troca no mesmo dia: a cópia do dia continua sendo a primeira (o programa original)
  await t.trocarPrograma("ppl");
  assert.equal((await remoto.ler("treino/fichas-antigas/fichas-2026-11-12.md")).texto, antes);
  await assert.rejects(t.trocarPrograma("upper-lower", 9), /de 1 a 7/);
  await assert.rejects(t.trocarPrograma("nao-existe"), /desconhecido/);
});

test("catálogo: completa só o que falta e mantém as edições do usuário", async () => {
  const velho = "# Meus exercícios\n\n| id | nome | grupo | mecanica | forca | equipamento |\n|---|---|---|---|---|---|\n| leg-press | Leg press da academia X | quadriceps | composto | empurrar | maquina |\n\nNota minha no fim.\n";
  const novo = M.completarCatalogo(velho, EXERCICIOS_MD);
  assert.match(novo, /\| leg-press \| Leg press da academia X \|/);
  assert.equal((novo.match(/\| leg-press \|/g) || []).length, 1);
  assert.ok(M.loadExercicios(novo).has("prancha"));
  assert.match(novo, /\n\nNota minha no fim\.\n$/);
  assert.equal(M.completarCatalogo(novo, EXERCICIOS_MD), novo); // segunda vez não muda nada
  // no serviço: catálogo antigo sem prancha + troca para Full Body funciona
  const dados = dadosTreino();
  dados[ARQ.exercicios] = velho;
  dados[ARQ.fichas] = "## A · X · seg\n- leg-press | 2 x 10\n";
  const { remoto, t } = montar(dados);
  await t.trocarPrograma("full-body", 3);
  assert.ok(M.loadExercicios((await remoto.ler(ARQ.exercicios)).texto).has("prancha"));
});

test("commit: mensagens começam com treino:", () => {
  assert.equal(mensagemCommit({ tipo: "serie.add", args: { data: "2026-11-02" } }), "treino: registra série 2026-11-02");
});

test("editar dias: renomear, criar, extra, excluir", () => {
  // renomeia C mantendo o resto do arquivo
  const c = fichas.fichas.find((f) => f.letra === "C");
  let t = M.opFichaSalvar(FICHAS_MD, { letra: "C", nome: "Costas", sub: c.sub, opcional: false,
    itens: c.itens.map((it) => ({ id: it.id, alvo: it.alvo.texto, nota: it.nota })) }, exs);
  let f = M.loadFichas(t, exs);
  assert.equal(f.fichas.find((x) => x.letra === "C").nome, "Costas");
  assert.equal(f.fichas.find((x) => x.letra === "C").dia, "sexta");
  assert.deepEqual(f.ciclo, ["A", "B", "C"]);
  assert.ok(t.includes("## A · Push · segunda"));
  // dia novo entra no fim; letra usada vira a próxima livre
  t = M.opFichaSalvar(t, { letra: "A", novo: true, nome: "Full Body 1", itens: [{ id: "leg-press", alvo: "3 x 10" }] }, exs);
  f = M.loadFichas(t, exs);
  const novo = f.fichas.at(-1);
  assert.equal(novo.letra, "E");
  assert.equal(novo.nome, "Full Body 1");
  assert.equal(novo.itens[0].alvo.texto, "3x10");
  assert.deepEqual(f.ciclo, ["A", "B", "C", "E"]);
  // vira extra sem dia da semana
  t = M.opFichaSalvar(t, { letra: "E", nome: "Full Body 1", opcional: true, itens: [{ id: "leg-press", alvo: "20 min" }] }, exs);
  f = M.loadFichas(t, exs);
  assert.equal(f.fichas.find((x) => x.letra === "E").opcional, true);
  assert.equal(f.fichas.find((x) => x.letra === "E").dia, "");
  // erros
  assert.throws(() => M.opFichaSalvar(t, { letra: "E", nome: "X", itens: [{ id: "nao-existe", alvo: "2x10" }] }, exs), RegraErro);
  assert.throws(() => M.opFichaSalvar(t, { letra: "E", nome: "X", itens: [{ id: "leg-press", alvo: "muito" }] }, exs), RegraErro);
  assert.throws(() => M.opFichaSalvar(t, { letra: "E", nome: " ", itens: [{ id: "leg-press", alvo: "2x10" }] }, exs), RegraErro);
  // exclui
  t = M.opFichaExcluir(t, { letra: "B" }, exs);
  f = M.loadFichas(t, exs);
  assert.deepEqual(f.ciclo, ["A", "C"]);
  assert.equal(M.opFichaExcluir(t, { letra: "B" }, exs), t);
  let so = t;
  for (const l of ["C", "D", "E"]) so = M.opFichaExcluir(so, { letra: l }, exs);
  assert.throws(() => M.opFichaExcluir(so, { letra: "A" }, exs), RegraErro);
});

test("criar exercício no catálogo", () => {
  const t = M.opExercicioCriar(EXERCICIOS_MD, { nome: "Rosca Scott máquina", grupo: "biceps", mecanica: "isolado", forca: "puxar", equipamento: "maquina" });
  const e = M.loadExercicios(t);
  assert.equal(e.get("rosca-scott-maquina").nome, "Rosca Scott máquina");
  assert.equal(e.size, exs.size + 1);
  assert.equal(M.opExercicioCriar(t, { nome: "Rosca Scott máquina", grupo: "biceps", mecanica: "isolado", forca: "puxar", equipamento: "maquina" }), t);
  assert.throws(() => M.opExercicioCriar(EXERCICIOS_MD, { nome: "Novo", grupo: "biceps", mecanica: "x", forca: "puxar", equipamento: "maquina" }), RegraErro);
});

test("nome do perfil.md aparece no painel (vazio se não houver)", async () => {
  const a = dadosTreino();
  assert.equal((await montar(a).t.painel()).nome, "");
  a["perfil.md"] = a["perfil.md"].replace("altura_m:", "nome: Fulano\naltura_m:");
  assert.equal((await montar(a).t.painel()).nome, "Fulano");
});

test("completarCatalogo acrescenta só o que falta e não repete", async () => {
  const a = dadosTreino();
  a["treino/exercicios.md"] = a["treino/exercicios.md"].split("\n").filter((l) => !/^\| (prancha|esteira|bicicleta)\b/.test(l)).join("\n");
  const { t, remoto } = montar(a);
  assert.equal(await t.completarCatalogo(), true);
  const e = M.loadExercicios((await remoto.ler("treino/exercicios.md")).texto ?? (await remoto.ler("treino/exercicios.md")));
  assert.ok(e.has("esteira") && e.has("prancha") && e.has("bicicleta"));
  assert.equal(await t.completarCatalogo(), false);
});

test("resumoPainel: semana, minutos e recordes do mês", () => {
  const s = (kg, inicio, fim) => M.parseSessao(`---\ndata: 2026-11-02\nficha: A\nstatus: feito\ninicio: ${inicio}\nfim: ${fim}\n---\n# t\n\n## supino-maquina\n- ${kg} kg x 10\n`);
  const r = M.resumoPainel([{ data: "2026-11-02", sessao: s(40, "10:00", "10:50") }, { data: "2026-11-09", sessao: s(45, "10:00", "10:40") }], exs, "2026-11-11");
  assert.deepEqual(r, { volume: 450, series: 1, treinos: 1, minutos: 90, recordes: 1 });
});

test("dia extra com 'conta' vale para a meta e não passa a vez do ciclo", () => {
  const itens = [{ id: "barra-fixa", alvo: "3x5" }];
  const t = M.opFichaSalvar(FICHAS_MD, { novo: true, nome: "Casa", opcional: true, conta: true, itens }, exs);
  const f = M.loadFichas(t, exs), casa = f.fichas.at(-1);
  assert.equal(casa.conta, true);
  assert.equal(casa.dia, "");
  const p = M.proximo([{ data: "2026-11-02", ficha: casa.letra, status: "feito" }], "2026-11-03", f);
  assert.equal(p.obrigSemana, 1);
  assert.equal(p.letra, "A");
  // editar sem informar "conta" preserva a marca
  assert.equal(M.loadFichas(M.opFichaSalvar(t, { letra: casa.letra, nome: "Casa", opcional: true, itens }, exs), exs).fichas.at(-1).conta, true);
});

test("corrigir série mantém a posição e não cria outra", () => {
  const base = ["---", "data: 2026-11-02", "ficha: A", "status: em andamento", "---", ""].join("\n");
  const t0 = M.montarSessao({ ...M.parseSessao(base), exercicios: [{ id: "barra-fixa", alvo: "3x5", nota: "", troca: "", series: [], extras: [] }] });
  const t2 = M.opSerieAdd(M.opSerieAdd(t0, { ex: 0, reps: 5 }), { ex: 0, reps: 50 });
  const t3 = M.opSerieAdd(t2, { ex: 0, serie: 1, reps: 6 });
  assert.deepEqual(M.parseSessao(t3).exercicios[0].series.map((s) => s.reps), [5, 6]);
  assert.throws(() => M.opSerieAdd(t2, { ex: 0, serie: 5, reps: 6 }));
});

const sessaoDe = (data, corpo) => ({ data, sessao: M.parseSessao(`---\ndata: ${data}\nficha: A\nstatus: feito\n---\n# t\n\n${corpo}\n`) });

test("volumePorSemana: preenche semana sem treino, corta no limite e marca a atual", () => {
  const ss = [sessaoDe("2026-11-02", "## supino-maquina\n- 40 kg x 10\n- PC x 5"), sessaoDe("2026-11-18", "## supino-maquina\n- 50 kg x 10"), sessaoDe("2026-12-30", "## supino-maquina\n- 90 kg x 10")];
  assert.deepEqual(M.volumePorSemana(ss, exs, "2026-11-22"), [
    { inicio: "2026-11-02", volume: 400, series: 2, parcial: false },
    { inicio: "2026-11-09", volume: 0, series: 0, parcial: false },
    { inicio: "2026-11-16", volume: 500, series: 1, parcial: true },
  ]);
  assert.equal(M.volumePorSemana(ss, exs, "2026-11-22", 2).length, 2);
  assert.equal(M.volumePorSemana(ss, exs, "2026-11-25").at(-1).inicio, "2026-11-16");
  assert.deepEqual(M.volumePorSemana([], exs, "2026-11-22"), []);
});

test("evolucaoExercicios: melhor série por treino em kg, reps ou tempo", () => {
  const e = M.evolucaoExercicios([
    sessaoDe("2026-11-09", "## supino-maquina\n- 45 kg x 6\n- 45 kg x 8\n- 40 kg x 12\n\n## barra-fixa\n- PC x 6\n- PC x 5"),
    sessaoDe("2026-11-02", "## supino-maquina\n- 40 kg x 10\n\n## prancha\n- PC x 30 s\n- PC x 40 s"),
    sessaoDe("2026-11-11", "## supino-maquina\n- PC x 20"),
    sessaoDe("2026-12-30", "## supino-maquina\n- 99 kg x 1"),
  ], "2026-11-22");
  assert.deepEqual(e.get("supino-maquina"), { metrica: "kg", pontos: [{ data: "2026-11-02", valor: 40, reps: 10 }, { data: "2026-11-09", valor: 45, reps: 8 }] });
  assert.deepEqual(e.get("barra-fixa"), { metrica: "reps", pontos: [{ data: "2026-11-09", valor: 6, reps: 6 }] });
  assert.deepEqual(e.get("prancha"), { metrica: "s", pontos: [{ data: "2026-11-02", valor: 40, reps: 40 }] });
});

test("escala do gráfico: marcas redondas que cobrem os valores", () => {
  assert.deepEqual(escala(40, 45).marcas, [40, 42, 44, 46]);
  assert.deepEqual(escala(0, 0, { zero: true }).marcas[0], 0);
  for (const [a, b, zero] of [[22.5, 22.5], [0, 12400, true], [6, 7], [97.5, 142.5]]) {
    const m = escala(a, b, { zero });
    assert.ok(m.de <= a && m.ate >= b && m.ate > m.de && m.marcas.length <= 6, JSON.stringify([a, b, m]));
  }
});
