import { lerConexao, conectar, sair, criarStore } from "../lib/conexao.js";
import { ConflitoErro, SemConexaoErro, AuthErro } from "../lib/storage.js";
import { registrarSW } from "../lib/pwa.js";
import { Treino, OPS, mensagemCommit } from "./servico.js";
import { tituloData, fmtSerie, parseAlvo } from "./motor.js";
import { PROGRAMAS } from "./modelo.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const show = (el, on) => el.classList.toggle("hide", !on);
const fmt = (x, d = 0) => Number(x).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const parseNum = (s) => { const t = String(s ?? "").trim().replace(",", "."); if (!t) return null; const v = Number(t); return Number.isFinite(v) ? v : NaN; };
const NOME_FICHA = (f) => `${f.letra} · ${f.nome}`;
const DSEM = ["D", "S", "T", "Q", "Q", "S", "S"];
const VIEWS = ["hoje", "fichas", "treino", "login"];

let conexao = lerConexao(), store = null, treino = null, painel = null, view = "hoje", aba = null, minimo = false, sessaoAtual = null;

function toast(t, ms = 3500, acao = null) {
  const el = $("#toast");
  el.innerHTML = `<span>${esc(t)}</span>` + (acao ? `<button type="button">${esc(acao.rotulo)}</button>` : "");
  if (acao) el.querySelector("button").onclick = () => { el.classList.add("hide"); acao.fn(); };
  el.classList.remove("hide");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add("hide"), ms);
}

// ------------------------------------------------------------ dados
function iniciarDados() {
  try { navigator.storage?.persist?.(); } catch { /* sem suporte */ }
  store = criarStore(conexao, { app: "treino", ops: OPS, mensagem: mensagemCommit });
  treino = new Treino(store);
  store.ouvir(mostrarSync);
  mostrarSync(store.estado());
  $("#avatar").textContent = conexao.owner[0].toUpperCase();
  $("#conInfo").textContent = `Repositório ${conexao.owner}/${conexao.repo}. Token guardado só neste navegador.`;
  show($("#contaCard"), true);
}

async function rodar(fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof AuthErro) toast(e.message, 6000);
    else if (e instanceof ConflitoErro) { toast("Este treino mudou em outro aparelho. Confira e refaça.", 6000); setTimeout(recarregar, 0); }
    else if (e instanceof SemConexaoErro) toast("Sem conexão e sem cópia local deste arquivo.");
    else toast(e.message, 5000);
    return undefined;
  }
}

function mostrarSync(s) {
  const el = $("#sync");
  let txt, cls = "sync";
  if (s.sincronizando) txt = "enviando…";
  else if (!s.online) { txt = s.pendentes ? `sem conexão · ${s.pendentes}` : "sem conexão"; cls += " off"; }
  else if (s.pendentes) { txt = `${s.pendentes} a enviar`; cls += " off"; }
  else txt = "salvo";
  if (s.rejeitadas.length) { txt = `${s.rejeitadas.length} não aplicada${s.rejeitadas.length > 1 ? "s" : ""}`; cls = "sync err"; }
  el.textContent = txt;
  el.className = cls;
}

async function sincronizarAgora() {
  const s = store.estado();
  if (s.rejeitadas.length) {
    alert("Estas alterações feitas sem conexão não puderam ser aplicadas:\n\n" +
      s.rejeitadas.map((r) => `• ${r.op.tipo} ${r.op.args?.data || ""}: ${r.motivo}`).join("\n") + "\n\nConfira o treino e refaça se precisar.");
    store.limparRejeitadas();
  }
  try { await store.sincronizar(); await recarregar(); }
  catch (e) { toast(e instanceof SemConexaoErro ? "Ainda sem conexão. As séries ficam guardadas neste aparelho." : e.message); }
}
$("#sync").onclick = sincronizarAgora;
window.addEventListener("online", () => store && sincronizarAgora());
window.addEventListener("offline", () => store && mostrarSync({ ...store.estado(), online: false }));

$("#sair").onclick = async () => {
  const p = store?.estado().pendentes || 0;
  const aviso = p ? `\n\nAtenção: ${p} alteração(ões) feitas sem conexão ainda não foram enviadas e serão perdidas.` : "";
  if (!confirm("Sair e apagar deste aparelho o token e a cópia local dos dados? (Vale para todos os apps deste site.)" + aviso)) return;
  await sair();
  conexao = store = treino = painel = null;
  mostrarLogin();
  toast("Token e dados locais apagados deste aparelho.");
};

// ------------------------------------------------------------ login
const NAVEGADOR_EMBUTIDO = /; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\/|GSA\//.test(navigator.userAgent);

function mostrarLogin() {
  document.body.classList.add("login-mode");
  VIEWS.forEach((t) => show($("#v-" + t), t === "login"));
  show($("#contaCard"), false);
  show($("#lAvisoEmbutido"), NAVEGADOR_EMBUTIDO);
  show($("#lApiBox"), ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname));
  $("#lToken").value = "";
}

$("#loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const btn = $("#lEntrar");
  btn.disabled = true; btn.textContent = "Testando o token…";
  try {
    conexao = await conectar({ owner: $("#lOwner").value, repo: $("#lRepo").value, token: $("#lToken").value,
      apiBase: $("#lApiBox").classList.contains("hide") ? "" : $("#lApi").value });
    $("#lToken").value = "";
    document.body.classList.remove("login-mode");
    iniciarDados();
    ir("hoje");
  } catch (err) {
    toast(err instanceof SemConexaoErro ? "Sem conexão com o GitHub." : err.message, 6000);
  } finally { btn.disabled = false; btn.textContent = "Conectar"; }
});

// ------------------------------------------------------------ navegação
function ir(v) {
  view = v;
  VIEWS.forEach((t) => show($("#v-" + t), t === v));
  show($("#contaCard"), v === "hoje");
  $$("nav.tabs button").forEach((b) => b.dataset.go === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  window.scrollTo(0, 0);
  recarregar();
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) ir(b.dataset.go); });

async function recarregar() {
  if (!treino) return;
  if (view === "treino") return carregarTreino();
  const tem = await rodar(() => treino.temModelo());
  if (tem === undefined) return;
  show($("#semModelo"), !tem);
  show($("#hero"), tem);
  if (!tem) return;
  painel = await rodar(() => treino.painel());
  if (!painel) return;
  if (view === "hoje") renderHoje();
  if (view === "fichas") renderFichas();
}

$("#criarModelo").onclick = async () => {
  await rodar(() => treino.criarModelo());
  recarregar();
};

// ------------------------------------------------------------ início
function renderHoje() {
  const { prox, fichas, hoje, resumo } = painel;
  const h = new Date().getHours();
  $("#saud").textContent = h < 12 ? "Bom dia!" : h < 18 ? "Boa tarde!" : "Boa noite!";
  const ficha = fichas.fichas.find((f) => f.letra === prox.letra);
  const btn = $("#heroBtn");
  show($("#heroD"), false);
  if (prox.hojeSessao && prox.hojeSessao.status !== "feito") {
    const f = fichas.fichas.find((x) => x.letra === prox.hojeSessao.ficha);
    $("#heroLbl").textContent = "Treino em andamento";
    $("#heroTit").textContent = f ? NOME_FICHA(f) : prox.hojeSessao.ficha;
    $("#heroSub").textContent = "Começou hoje. Continue de onde parou.";
    btn.textContent = "Continuar"; btn.disabled = false;
    btn.onclick = () => ir("treino");
  } else if (prox.jaTreinouHoje) {
    $("#heroLbl").textContent = "Hoje já foi";
    $("#heroTit").textContent = `Amanhã: ${ficha ? NOME_FICHA(ficha) : prox.letra}`;
    $("#heroSub").textContent = "Nunca dois treinos no mesmo dia.";
    btn.textContent = "Ver treino de hoje"; btn.disabled = false;
    btn.onclick = () => ir("treino");
  } else {
    $("#heroLbl").textContent = prox.diasDesdeUltimo > 2 ? "Pendente" : "Próximo treino";
    $("#heroTit").textContent = ficha ? NOME_FICHA(ficha) : prox.letra;
    $("#heroSub").textContent = (ficha?.sub ? ficha.sub + " · " : "") + `${ficha?.itens.length ?? 0} exercícios` +
      (prox.diasDesdeUltimo != null ? ` · último treino há ${prox.diasDesdeUltimo} dia${prox.diasDesdeUltimo === 1 ? "" : "s"}` : "");
    btn.textContent = `Iniciar ${prox.letra}`; btn.disabled = false;
    btn.onclick = () => iniciar(prox.letra, false);
    const d = fichas.fichas.find((x) => x.letra === prox.opcional);
    if (d) { show($("#heroD"), true); $("#heroD").textContent = `Fazer ${NOME_FICHA(d)} (opcional)`; $("#heroD").onclick = () => iniciar(d.letra, false); }
  }

  // semana (segunda a domingo)
  const [y, m, dd] = hoje.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, dd));
  const off = (base.getUTCDay() + 6) % 7;
  const porData = new Map(resumo.map((r) => [r.data, r]));
  $("#semana").innerHTML = Array.from({ length: 7 }, (_, i) => {
    const x = new Date(base); x.setUTCDate(dd - off + i);
    const k = x.toISOString().slice(0, 10), r = porData.get(k);
    const cls = ["day", k === hoje ? "today" : "", r?.status === "feito" ? "feito" : ""].join(" ");
    return `<div class="${cls}"><span>${DSEM[x.getUTCDay()]}</span><b class="num">${String(x.getUTCDate()).padStart(2, "0")}</b><i>${r ? esc(r.ficha) : ""}</i></div>`;
  }).join("");
  const extras = prox.semana.length - prox.obrigSemana;
  $("#semanaLbl").textContent = `${prox.obrigSemana} de ${prox.meta} na semana` + (extras ? ` + ${extras} opcional` : "");

  $("#nivelTit").textContent = `${fichas.nivel}${fichas.nome_nivel ? " · " + fichas.nome_nivel : ""}`;
  $("#nivelTag").textContent = fichas.rir != null ? `RIR ${fichas.rir}` : "";
  const n = Number(String(fichas.nivel).replace(/\D/g, "")) || 0;
  $("#nivelPills").innerHTML = Array.from({ length: fichas.niveis }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
  $("#nivelRegra").textContent = fichas.regra;

  const ult = [...resumo].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 5);
  $("#ultimos").innerHTML = ult.length ? ult.map((r) => {
    const f = fichas.fichas.find((x) => x.letra === r.ficha);
    return `<li><span class="n">${esc(r.ficha)}</span><div><div class="nome">${esc(f ? f.nome : r.ficha)}</div><div class="mute" style="font-size:12px">${esc(tituloData(r.data))}</div></div>
      <span class="tag ${r.status === "feito" ? "ok" : "w"}" style="margin-left:auto">${r.status === "feito" ? "feito" : "aberto"}</span></li>`;
  }).join("") : `<li class="mute" style="font-size:14px">Nenhum treino registrado ainda.</li>`;
}

async function iniciar(letra, soMinimo) {
  const r = await rodar(() => treino.iniciar(letra, { minimo: soMinimo }));
  if (!r) return;
  if (r.pendente) toast("Sem conexão: o treino fica neste aparelho e sobe depois.");
  ir("treino");
}

// ------------------------------------------------------------ fichas
function renderFichas() {
  const { fichas, prox } = painel;
  const P = fichas.principais;
  $("#fPrograma").textContent = fichas.programa || fichas.ciclo.join("") + (fichas.fichas.some((f) => f.opcional) ? " + opcional" : "");
  $("#minimoTxt").textContent = `Dia ruim? Só os ${P} primeiros.`;
  $("#fRegra").textContent = `Ciclo ${fichas.ciclo.join(" → ")} · meta ${fichas.por_semana}x na semana. Faltou um treino? Faz o pendente no próximo dia. Nunca dois no mesmo dia. Nenhuma ficha do ciclo fica de fora.`;
  if (aba == null || !fichas.fichas.some((f) => f.letra === aba)) aba = prox.letra;
  $("#abas").innerHTML = fichas.fichas.map((f) =>
    `<button role="tab" aria-selected="${f.letra === aba}" data-aba="${f.letra}"><b>${esc(f.letra)}</b>${esc(f.nome)}</button>`).join("");
  const f = fichas.fichas.find((x) => x.letra === aba);
  $("#fTit").textContent = NOME_FICHA(f);
  show($("#fOpc"), f.opcional);
  $("#fSub").textContent = [f.dia, f.sub, `${f.itens.length} exercícios`].filter(Boolean).join(" · ");
  $("#minimo").setAttribute("aria-pressed", String(minimo));
  $("#fLista").innerHTML = f.itens.map((it, i) => {
    const princ = i < P;
    const cls = [princ && minimo ? "principal" : "", minimo && !princ ? "fora" : ""].join(" ");
    return `<li class="${cls}"><span class="n">${i + 1}</span><div style="min-width:0"><div class="nome">${esc(painel.exs.get(it.id)?.nome ?? it.id)}</div>
      <div class="mute" style="font-size:12px">${esc(it.nota || (princ ? "principal" : "acessório"))}</div></div><span class="sr-x num">${esc(it.alvo.texto)}</span></li>`;
  }).join("");
  const hojeOcupado = prox.hojeSessao;
  $("#fIniciar").disabled = !!hojeOcupado;
  $("#fIniciar").textContent = hojeOcupado ? "Já há treino hoje" : minimo ? `Iniciar ${f.letra} (só os ${P} primeiros)` : `Iniciar ${NOME_FICHA(f)}`;
}
$("#abas").addEventListener("click", (e) => { const b = e.target.closest("[data-aba]"); if (b) { aba = b.dataset.aba; renderFichas(); } });
$("#minimo").onclick = () => { minimo = !minimo; renderFichas(); };
$("#fIniciar").onclick = () => iniciar(aba, minimo);

// ------------------------------------------------------------ trocar programa
let pgEscolhido = null;
$("#trocarPrograma").onclick = () => {
  pgEscolhido = null;
  $("#pgOpcoes").innerHTML = PROGRAMAS.map((p) => `<button type="button" data-pg="${esc(p.id)}" aria-pressed="false"><b>${esc(p.nome)}</b><span>${esc(p.desc)}</span></button>`).join("");
  $("#pgVezes").value = "";
  $("#pgOk").disabled = true;
  $("#dlgPrograma").showModal();
};
$("#pgOpcoes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-pg]");
  if (!b) return;
  pgEscolhido = PROGRAMAS.find((p) => p.id === b.dataset.pg);
  $$("#pgOpcoes [data-pg]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  $("#pgVezes").value = pgEscolhido.por_semana;
  $("#pgOk").disabled = false;
});
$("#dlgPrograma").addEventListener("close", async () => {
  if ($("#dlgPrograma").returnValue !== "ok" || !pgEscolhido) return;
  const vezes = Number($("#pgVezes").value);
  const r = await rodar(() => treino.trocarPrograma(pgEscolhido.id, vezes));
  if (!r) return;
  toast(`Programa trocado para ${pgEscolhido.nome}. As fichas antigas ficaram guardadas.`, 5000);
  aba = null;
  recarregar();
});

// ------------------------------------------------------------ treino ativo
async function carregarTreino() {
  const data = treino.hoje();
  const r = await rodar(() => treino.sessao(data));
  if (r === undefined) return;
  sessaoAtual = r;
  show($("#tVazio"), !r);
  show($("#tCorpo"), !!r);
  $("#tData").textContent = tituloData(data);
  if (!r) { $("#tTit").textContent = "Treino"; $("#tStatus").textContent = ""; return; }
  renderTreino();
}

function renderTreino() {
  const { sessao, analise, exs, anteriores, markdown, data } = sessaoAtual;
  const feito = sessao.fm.status === "feito";
  $("#tTit").textContent = sessao.titulo.split(" · ").slice(1).join(" · ") || sessao.titulo;
  $("#tStatus").textContent = feito ? `feito${analise.duracao != null ? ` · ${analise.duracao} min` : ""}` : `desde ${sessao.fm.inicio || "?"}`;
  $("#tProg").style.width = `${analise.total ? Math.round(100 * analise.feitos / analise.total) : 0}%`;
  $("#tResumo").textContent = `${analise.feitos} de ${analise.total} exercícios · ${analise.series} séries`;
  $("#tVolume").textContent = `volume ${fmt(analise.volume)} kg`;
  $("#tMd").textContent = markdown;
  show($("#tConcluir"), !feito);
  $("#tEx").innerHTML = sessao.exercicios.map((e, i) => {
    const ex = exs.get(e.id), ant = anteriores[i];
    let un = "reps"; try { un = parseAlvo(e.alvo).unidade; } catch { /* alvo editado à mão */ }
    const unLbl = { reps: "reps", s: "seg", min: "min" }[un];
    const ultima = e.series.at(-1) || ant?.series[0];
    return `<article class="ex ${e.series.length ? "done" : ""}">
      <div class="hd"><div style="min-width:0">
        <div class="mute" style="font-size:12px">${i + 1} · ${esc(e.alvo ? "alvo " + e.alvo : "sem alvo")}${ex ? " · " + esc(ex.equipamento) : ""}</div>
        <h3>${esc(ex?.nome ?? e.id)}</h3>
        ${e.troca ? `<span class="tag w">substituiu ${esc(exs.get(e.troca)?.nome ?? e.troca)}</span>` : ""}
        ${e.nota ? `<div class="mute" style="font-size:12px">${esc(e.nota)}</div>` : ""}
      </div>${feito ? "" : `<button class="icon-btn" style="background:var(--soft)" data-trocar="${i}" aria-label="Substituir ${esc(ex?.nome ?? e.id)}" title="Substituir">⇄</button>`}</div>
      ${ant ? `<div class="ant">Anterior (${esc(tituloData(ant.data).slice(0, 5))}): ${esc(ant.series.map((s) => fmtSerie(s).slice(2)).join(" · "))}</div>` : ""}
      <div class="series">${e.series.map((s, j) => `<div class="serie"><b class="num">${j + 1}</b><span class="num">${esc(fmtSerie(s).slice(2))}</span>
        ${feito ? "<span></span>" : `<button class="x" data-rm="${i}:${j}" aria-label="Apagar série ${j + 1}">×</button>`}</div>`).join("")}</div>
      ${feito ? "" : `<form class="add" data-add="${i}" data-un="${un}">
        <input inputmode="decimal" name="kg" placeholder="kg" aria-label="Carga em kg (vazio = peso do corpo)" value="${ultima?.kg != null ? String(ultima.kg).replace(".", ",") : ""}">
        <input inputmode="numeric" name="reps" placeholder="${unLbl}" aria-label="${un === "reps" ? "Repetições" : un === "s" ? "Segundos" : "Minutos"}" required value="${ultima?.reps ?? ""}">
        <input inputmode="numeric" name="rir" placeholder="RIR" aria-label="Repetições de sobra (RIR)" value="${ultima?.rir ?? ""}">
        <button aria-label="Registrar série">+</button></form>`}
    </article>`;
  }).join("");
}

$("#tEx").addEventListener("submit", async (e) => {
  const f = e.target.closest("[data-add]");
  if (!f) return;
  e.preventDefault();
  const kg = parseNum(f.kg.value), reps = parseNum(f.reps.value), rir = parseNum(f.rir.value);
  if (Number.isNaN(kg) || Number.isNaN(reps) || Number.isNaN(rir) || reps == null) return toast("Confira carga, repetições e RIR.");
  const r = await rodar(() => treino.serie(sessaoAtual.data, Number(f.dataset.add), { kg, reps, rir, unidade: f.dataset.un || "reps" }));
  if (r) { if (r.pendente) toast("Guardado neste aparelho. Sobe quando voltar a conexão."); carregarTreino(); }
});

$("#tEx").addEventListener("click", async (e) => {
  const rm = e.target.closest("[data-rm]");
  if (rm) {
    const [i, j] = rm.dataset.rm.split(":").map(Number);
    const r = await rodar(() => treino.removerSerie(sessaoAtual.data, i, j));
    if (r) carregarTreino();
    return;
  }
  const tr = e.target.closest("[data-trocar]");
  if (tr) abrirTroca(Number(tr.dataset.trocar));
});

async function abrirTroca(i) {
  const e = sessaoAtual.sessao.exercicios[i];
  if (e.series.length) return toast("Já há séries neste exercício. Apague-as antes de trocar.");
  const r = await rodar(() => treino.opcoesTroca(sessaoAtual.data, i));
  if (!r) return;
  $("#trOcupado").textContent = `${r.atual?.nome ?? "aparelho"} ocupado`;
  $("#trAtual").textContent = `Trocar ${r.atual?.nome ?? e.id} por um exercício do mesmo grupo (${r.atual?.grupo ?? "?"}):`;
  const opcoes = [...(r.original ? [{ ...r.original, voltar: true }] : []), ...r.opcoes];
  $("#trOpcoes").innerHTML = opcoes.length ? opcoes.map((o) => `<button type="button" data-novo="${esc(o.id)}"><b>${esc(o.nome)}</b>
    <span>${o.voltar ? "voltar ao original" : `${esc(o.equipamento)} · ${esc(o.mecanica)}`}</span></button>`).join("")
    : `<div class="mute">Nenhuma opção no catálogo para este grupo.</div>`;
  $("#trOpcoes").onclick = async (ev) => {
    const b = ev.target.closest("[data-novo]");
    if (!b) return;
    $("#dlgTroca").close();
    const de = e.id;
    const ok = await rodar(() => treino.trocar(sessaoAtual.data, i, de, b.dataset.novo));
    if (!ok) return;
    await carregarTreino();
    toast("Trocado", 6000, { rotulo: "Desfazer", fn: async () => { await rodar(() => treino.trocar(sessaoAtual.data, i, b.dataset.novo, de)); carregarTreino(); } });
  };
  $("#dlgTroca").showModal();
}

$("#tConcluir").onclick = async () => {
  if (!confirm("Concluir o treino de hoje? Depois disso ele não aceita mais séries.")) return;
  const r = await rodar(() => treino.concluir(sessaoAtual.data));
  if (r) { toast("Treino concluído."); carregarTreino(); }
};

// ------------------------------------------------------------ início do app
if (conexao) { iniciarDados(); ir("hoje"); } else mostrarLogin();

registrarSW("../sw.js", ["./", "index.html", "app.js", "app.css", "motor.js", "servico.js", "modelo.js", "manifest.webmanifest", "icone-192.png", "icone-512.png",
  "../lib/md.js", "../lib/storage.js", "../lib/conexao.js", "../lib/pwa.js"]);
