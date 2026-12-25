import { lerConexao, conectar, sair, criarStore } from "../lib/conexao.js";
import { ConflitoErro, SemConexaoErro, AuthErro } from "../lib/storage.js";
import { registrarSW } from "../lib/pwa.js";
import { Treino, OPS, mensagemCommit } from "./servico.js";
import { tituloData, fmtSerie, parseAlvo, proximaLetra, slugEx, resumoPainel, volumePorSemana, evolucaoExercicios } from "./motor.js";
import { graficoLinha } from "./grafico.js";
import { norm } from "../lib/md.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const show = (el, on) => el.classList.toggle("hide", !on);
const fmt = (x, d = 0) => Number(x).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const parseNum = (s) => { const t = String(s ?? "").trim().replace(",", "."); if (!t) return null; const v = Number(t); return Number.isFinite(v) ? v : NaN; };
const NOME_FICHA = (f) => f.nome;
const nomeDe = (fichas, letra) => fichas.fichas.find((f) => f.letra === letra)?.nome ?? letra;
const DSEM = ["D", "S", "T", "Q", "Q", "S", "S"];
const VIEWS = ["hoje", "fichas", "editar", "treino", "evolucao", "perfil", "login"];

let catalogoOk = false, conexao = lerConexao(), store = null, treino = null, painel = null, view = "hoje", aba = null, minimo = false, sessaoAtual = null;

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
  if (v !== "treino") pararDescanso();
  $$("nav.tabs button").forEach((b) => b.dataset.go === v ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  window.scrollTo(0, 0);
  recarregar();
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) ir(b.dataset.go); });

async function recarregar() {
  if (!treino) return;
  if (view === "treino") return carregarTreino();
  if (view === "editar") return;
  const tem = await rodar(() => treino.temModelo());
  if (tem === undefined) return;
  show($("#semModelo"), !tem);
  show($("#inicio"), tem);
  if (!tem) return;
  if (!catalogoOk) { catalogoOk = true; await rodar(() => treino.completarCatalogo()); }
  painel = await rodar(() => treino.painel());
  if (!painel) return;
  if (view === "hoje") renderHoje();
  if (view === "evolucao") renderEvolucao();
  if (view === "fichas") renderFichas();
}

$("#criarModelo").onclick = async () => {
  await rodar(() => treino.criarModelo());
  recarregar();
};

// ------------------------------------------------------------ início
function renderHoje() {
  const { prox, fichas, hoje, resumo, sessoes, exs } = painel;
  const h = new Date().getHours();
  $("#saud").textContent = h < 12 ? "Bom dia!" : h < 18 ? "Boa tarde!" : "Boa noite!";
  if (painel.nome) { $("#tituloApp").textContent = painel.nome; $("#avatar").textContent = painel.nome[0].toUpperCase(); }

  const r = resumoPainel(sessoes, exs, hoje);
  $("#hVol").textContent = fmt(r.volume);
  $("#hSub").textContent = `${r.treinos} treino${r.treinos === 1 ? "" : "s"} · ${r.series} série${r.series === 1 ? "" : "s"}`;
  $("#hMeta").textContent = `${prox.obrigSemana}/${prox.meta}`;
  $("#hAnel").setAttribute("stroke-dasharray", `${(314.2 * Math.min(1, prox.obrigSemana / prox.meta)).toFixed(1)} 314.2`);
  $("#hAnel").style.opacity = prox.obrigSemana ? "1" : "0";
  $("#hPr").textContent = r.recordes;
  $("#hPrBar").style.width = `${Math.min(100, r.recordes * 20)}%`;
  $("#hMin").textContent = r.minutos;
  $("#hMinBar").style.width = `${Math.min(100, Math.round(r.minutos / (prox.meta * 4 * 60) * 100))}%`;

  // semana (segunda a domingo)
  const [y, m, dd] = hoje.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1, dd));
  const off = (base.getUTCDay() + 6) % 7;
  const porData = new Map(resumo.map((x) => [x.data, x]));
  const mes = base.toLocaleDateString("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).replace(" de ", " ");
  $("#mesLbl").textContent = mes[0].toUpperCase() + mes.slice(1);
  $("#semana").innerHTML = Array.from({ length: 7 }, (_, i) => {
    const x = new Date(base); x.setUTCDate(dd - off + i);
    const k = x.toISOString().slice(0, 10), s = porData.get(k);
    const cls = ["day", k === hoje ? "today" : "", s?.status === "feito" ? "feito" : ""].join(" ");
    return `<button type="button" class="${cls}" data-dia="${k}" aria-label="Ver treino de ${esc(tituloData(k))}"><span>${DSEM[x.getUTCDay()]}</span><b class="num">${String(x.getUTCDate()).padStart(2, "0")}</b><span class="pt"></span></button>`;
  }).join("");

  // fichas de hoje: a atual (ou pendente) e a que vem depois no ciclo
  const busca = (l) => fichas.fichas.find((f) => f.letra === l);
  const card = (f, lbl, botao, attrs, depois) => `<article class="ficha-h${depois ? " depois" : ""}"><div style="min-width:0">
      <div class="mute">${esc(lbl)}</div><h3>${esc(f.nome)}</h3><div class="mute">${esc(f.sub || "")}${f.sub ? " · " : ""}${f.itens.length} exercício${f.itens.length === 1 ? "" : "s"}</div></div>
      <button class="pill ${depois ? "line" : "blue"}" ${attrs}>${botao}</button></article>`;
  const andamento = prox.hojeSessao && prox.hojeSessao.status !== "feito";
  const atual = busca(prox.hojeSessao ? prox.hojeSessao.ficha : prox.letra) || fichas.fichas[0];
  const lbl = andamento ? "Em andamento" : prox.hojeSessao ? "Feito hoje" : prox.diasDesdeUltimo > 2 ? "Pendente" : "Próximo treino";
  let html = card(atual, lbl, andamento ? "Continuar" : prox.hojeSessao ? "Ver" : "Iniciar", prox.hojeSessao ? `data-go="treino"` : `data-iniciar="${atual.letra}"`);
  const ciclo = fichas.ciclo;
  const seguinte = busca(prox.hojeSessao ? prox.letra : ciclo[(ciclo.indexOf(prox.letra) + 1) % ciclo.length]);
  if (seguinte && seguinte !== atual) html += card(seguinte, "Depois", "Ver", `data-ver="${seguinte.letra}"`, true);
  const extra = !prox.hojeSessao && busca(prox.opcional);
  if (extra) html += card(extra, "Extra da semana", "Iniciar", `data-iniciar="${extra.letra}"`, true);
  $("#hFichas").innerHTML = html;
}
$("#hFichas").addEventListener("click", (e) => {
  const i = e.target.closest("[data-iniciar]"), v = e.target.closest("[data-ver]");
  if (i) iniciar(i.dataset.iniciar, false);
  if (v) { aba = v.dataset.ver; ir("fichas"); }
});
// Treino de um dia: somente leitura, aberto pelo calendário ou pela lista de últimos treinos.
function verDia(data) {
  const s = painel.sessoes.find((x) => x.data === data)?.sessao;
  if (!s) return toast(`Sem treino em ${tituloData(data)}.`);
  const f = painel.fichas.fichas.find((x) => x.letra === s.fm.ficha);
  $("#diaTit").textContent = f ? f.nome : s.fm.ficha;
  $("#diaSub").textContent = [tituloData(data), s.fm.inicio && s.fm.fim ? `${s.fm.inicio} às ${s.fm.fim}` : "", s.fm.status === "feito" ? "" : "não concluído"].filter(Boolean).join(" · ");
  $("#diaEx").innerHTML = s.exercicios.map((e) => `<div><b>${esc(painel.exs.get(e.id)?.nome ?? e.id)}</b>
    <div class="mute num" style="font-size:13px">${e.series.length ? e.series.map((x) => esc(fmtSerie(x).slice(2).replace(/ \| .*/, ""))).join(" · ") : "sem séries"}</div></div>`).join("");
  $("#dlgDia").showModal();
}
$("#semana").addEventListener("click", (e) => { const b = e.target.closest("[data-dia]"); if (b) verDia(b.dataset.dia); });
$("#ultimos").addEventListener("click", (e) => { const b = e.target.closest("[data-dia]"); if (b) verDia(b.dataset.dia); });
$("#ultimos").addEventListener("keydown", (e) => { const b = e.target.closest("[data-dia]"); if (b && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); verDia(b.dataset.dia); } });

$("#navMais").onclick = () => {
  if (!painel) return ir("hoje");
  if (painel.prox.hojeSessao) return ir("treino");
  iniciar(painel.prox.letra, false);
};

const UNIDADE = { kg: "kg", reps: "repetições", s: "s", min: "min" };
const fmtN = (v) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
const diaMes = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
const emDias = (d) => Date.parse(`${d}T00:00:00Z`) / 864e5;
let evEx = null, evMedida = null;

function renderGrafExercicio() {
  const { exs, sessoes, hoje } = painel;
  const evo = evolucaoExercicios(sessoes, hoje);
  show($("#evExCard"), evo.size > 0);
  if (!evo.size) return;
  const nome = (id) => exs.get(id)?.nome ?? id;
  // mais treinados primeiro: são os que têm linha para mostrar
  const ids = [...evo.keys()].sort((a, b) => evo.get(b).pontos.length - evo.get(a).pontos.length || nome(a).localeCompare(nome(b), "pt-BR"));
  if (!evo.has(evEx)) evEx = ids[0];
  $("#evEx").innerHTML = ids.map((id) => `<option value="${esc(id)}"${id === evEx ? " selected" : ""}>${esc(nome(id))}</option>`).join("");
  const { metrica, pontos } = evo.get(evEx), un = UNIDADE[metrica], p0 = pontos[0], pn = pontos.at(-1), dif = pn.valor - p0.valor;
  $("#evExFrase").textContent = pontos.length < 2 ? "Só um treino até agora. A linha aparece no próximo."
    : dif ? `${dif > 0 ? "+" : "−"}${fmtN(Math.abs(dif))} ${un} desde ${diaMes(p0.data)}, em ${pontos.length} treinos.`
    : `Mesmo valor de ${diaMes(p0.data)}, em ${pontos.length} treinos.`;
  graficoLinha($("#evExGraf"), pontos.map((p) => ({ x: emDias(p.data), valor: p.valor, eixo: diaMes(p.data), nome: tituloData(p.data),
    texto: metrica === "kg" ? `${fmtN(p.valor)} kg x ${p.reps}` : `${fmtN(p.valor)} ${un}` })),
    { titulo: `${nome(evEx)}: melhor série por treino, em ${un}`, eixoY: fmtN });
}
$("#evEx").addEventListener("change", (e) => { evEx = e.target.value; renderGrafExercicio(); });

function renderGrafSemana() {
  const { exs, sessoes, hoje } = painel;
  const sem = volumePorSemana(sessoes, exs, hoje);
  show($("#evSemCard"), sem.length > 0);
  if (!sem.length) return;
  const medida = evMedida ?? (sem.some((s) => s.volume) ? "volume" : "series"); // só peso do corpo: volume seria sempre 0
  $$("[data-medida]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.medida === medida)));
  graficoLinha($("#evSemGraf"), sem.map((s) => ({ x: emDias(s.inicio), valor: s[medida], eixo: diaMes(s.inicio), parcial: s.parcial,
    nome: s.parcial ? "Esta semana, em andamento" : `Semana de ${diaMes(s.inicio)}`,
    texto: medida === "volume" ? `${fmtN(s.volume)} kg` : `${s.series} série${s.series === 1 ? "" : "s"}` })),
    { titulo: medida === "volume" ? "Volume por semana, em kg" : "Séries por semana", eixoY: fmtN, zero: true });
}
$$("[data-medida]").forEach((b) => { b.onclick = () => { evMedida = b.dataset.medida; renderGrafSemana(); }; });

function renderEvolucao() {
  renderGrafExercicio();
  renderGrafSemana();
  const { fichas, resumo } = painel;
  const ult = [...resumo].sort((a, b) => b.data.localeCompare(a.data)).slice(0, 30);
  $("#ultimos").innerHTML = ult.length ? ult.map((r) => {
    const f = fichas.fichas.find((x) => x.letra === r.ficha);
    return `<li data-dia="${r.data}" role="button" tabindex="0" style="cursor:pointer"><span class="n">${esc((f ? f.nome : r.ficha).slice(0, 1).toUpperCase())}</span><div><div class="nome">${esc(f ? f.nome : r.ficha)}</div><div class="mute" style="font-size:12px">${esc(tituloData(r.data))}</div></div>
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
  const nExtra = fichas.fichas.filter((f) => f.opcional).length;
  $("#fPrograma").textContent = `${fichas.ciclo.length} dia${fichas.ciclo.length === 1 ? "" : "s"} no ciclo` + (nExtra ? ` + ${nExtra} extra` : "") + ` · meta ${fichas.por_semana}x na semana`;
  $("#minimoTxt").textContent = `Dia ruim? Só os ${P} primeiros.`;
  $("#fRegra").textContent = `Ciclo ${fichas.ciclo.map((l) => nomeDe(fichas, l)).join(" → ")} · meta ${fichas.por_semana}x na semana. Faltou um treino? Faz o pendente no próximo dia. Nunca dois no mesmo dia. Nenhuma ficha do ciclo fica de fora.`;
  if (aba == null || !fichas.fichas.some((f) => f.letra === aba)) aba = prox.letra;
  $("#nivelTit").textContent = [fichas.nivel, fichas.nome_nivel].filter(Boolean).join(" · ") || "—";
  const n = Number(String(fichas.nivel).replace(/\D/g, "")) || 0;
  $("#nivelPills").innerHTML = Array.from({ length: fichas.niveis }, (_, i) => `<i class="${i < n ? "on" : ""}"></i>`).join("");
  $("#nivelRegra").textContent = fichas.regra;
  $("#nivelPend").textContent = nomeDe(fichas, prox.letra);
  $("#abas").innerHTML = fichas.fichas.map((f) =>
    `<button role="tab" aria-selected="${f.letra === aba}" data-aba="${f.letra}"><b>${esc(f.nome)}</b>${f.opcional ? "extra" : `${fichas.ciclo.indexOf(f.letra) + 1}º do ciclo`}</button>`).join("");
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
  $("#fIniciar").textContent = hojeOcupado ? "Já há treino hoje" : minimo ? `Iniciar ${f.nome} (só os ${P} primeiros)` : `Iniciar ${NOME_FICHA(f)}`;
}
$("#abas").addEventListener("click", (e) => { const b = e.target.closest("[data-aba]"); if (b) { aba = b.dataset.aba; renderFichas(); } });
$("#minimo").onclick = () => { minimo = !minimo; renderFichas(); };
$("#fIniciar").onclick = () => iniciar(aba, minimo);
$("#fEditar").onclick = () => abrirEditor(aba);
$("#fNovo").onclick = () => abrirEditor(null);

// ------------------------------------------------------------ editar dia
let ed = null; // { letra, novo, nome, sub, opcional, itens: [{ id, alvo, nota }] }
function abrirEditor(letra) {
  const { fichas } = painel;
  const f = letra ? fichas.fichas.find((x) => x.letra === letra) : null;
  ed = f ? { letra: f.letra, novo: false, nome: f.nome, sub: f.sub, opcional: f.opcional, conta: f.conta, itens: f.itens.map((it) => ({ id: it.id, alvo: it.alvo.texto, nota: it.nota })) }
    : { letra: proximaLetra(fichas.fichas), novo: true, nome: "", sub: "", opcional: false, conta: false, itens: [] };
  $("#eTit").textContent = f ? "Editar dia" : "Novo dia";
  $("#eInfo").textContent = f ? (f.opcional ? "dia extra" : `${fichas.ciclo.indexOf(f.letra) + 1}º do ciclo`) : `entra no fim do ciclo`;
  show($("#eExcluir"), !!f);
  $("#eNome").value = ed.nome; $("#eSub").value = ed.sub;
  show($("#eBusca"), false);
  view = "editar";
  VIEWS.forEach((t) => show($("#v-" + t), t === "editar"));
  window.scrollTo(0, 0);
  renderEditor();
  if (!f) $("#eNome").focus();
}
function renderEditor() {
  const P = painel.fichas.principais;
  $("#eExtra").setAttribute("aria-pressed", String(ed.opcional));
  show($("#eConta"), ed.opcional);
  $("#eConta").setAttribute("aria-pressed", String(ed.conta));
  $("#eQtd").textContent = `${ed.itens.length} exercício${ed.itens.length === 1 ? "" : "s"} · os ${P} primeiros são principais`;
  $("#eLista").innerHTML = ed.itens.map((it, i) => `<li data-i="${i}">
      <span class="mv"><button type="button" data-mv="-1" aria-label="Subir">▲</button><button type="button" data-mv="1" aria-label="Descer">▼</button></span>
      <div style="flex:1;min-width:0"><div class="nome">${esc(painel.exs.get(it.id)?.nome ?? it.id)}</div><div class="mute" style="font-size:11px">${i < P ? "principal" : "acessório"}${it.nota ? " · " + esc(it.nota) : ""}</div></div>
      <input value="${esc(it.alvo)}" aria-label="Séries x reps" data-alvo inputmode="text" autocomplete="off">
      <button type="button" class="x" data-del aria-label="Remover">×</button></li>`).join("") ||
    `<li class="mute" style="font-size:14px">Nenhum exercício ainda.</li>`;
}
$("#eLista").addEventListener("click", (e) => {
  const li = e.target.closest("[data-i]"); if (!li) return;
  const i = Number(li.dataset.i), b = e.target.closest("button"); if (!b) return;
  if (b.dataset.mv) {
    const j = i + Number(b.dataset.mv);
    if (j < 0 || j >= ed.itens.length) return;
    [ed.itens[i], ed.itens[j]] = [ed.itens[j], ed.itens[i]];
  } else if (b.hasAttribute("data-del")) ed.itens.splice(i, 1);
  renderEditor();
});
$("#eLista").addEventListener("input", (e) => {
  if (!e.target.hasAttribute("data-alvo")) return;
  const i = Number(e.target.closest("[data-i]").dataset.i);
  ed.itens[i].alvo = e.target.value;
  let ok = true; try { parseAlvo(e.target.value); } catch { ok = false; }
  e.target.classList.toggle("erro", !ok);
});
$("#eNome").oninput = (e) => { ed.nome = e.target.value; };
$("#eSub").oninput = (e) => { ed.sub = e.target.value; };
$("#eExtra").onclick = () => { ed.opcional = !ed.opcional; renderEditor(); };
$("#eConta").onclick = () => { ed.conta = !ed.conta; renderEditor(); };
$("#eVoltar").onclick = () => ir("fichas");
function renderBusca() {
  const q = norm($("#eBuscaTxt").value);
  const usados = new Set(ed.itens.map((x) => x.id));
  const lista = [...painel.exs.values()].filter((x) => !usados.has(x.id) && (!q || norm(x.nome).includes(q) || x.grupo.includes(q))).slice(0, 8);
  $("#eSug").innerHTML = lista.map((x) => `<button type="button" data-add="${esc(x.id)}"><b>${esc(x.nome)}</b><span>${esc(x.grupo)} · ${esc(x.equipamento)}</span></button>`).join("") ||
    `<div class="mute" style="font-size:13px">Nada no catálogo com esse nome.</div>`;
}
$("#eAdd").onclick = () => {
  const abrir = $("#eBusca").classList.contains("hide");
  show($("#eBusca"), abrir);
  if (abrir) { $("#eBuscaTxt").value = ""; renderBusca(); $("#eBuscaTxt").focus(); }
};
$("#eBuscaTxt").oninput = renderBusca;
$("#eSug").addEventListener("click", (e) => {
  const b = e.target.closest("[data-add]"); if (!b) return;
  ed.itens.push({ id: b.dataset.add, alvo: "2x10", nota: "" });
  show($("#eBusca"), false);
  renderEditor();
});
$("#eCriar").onclick = () => {
  const exs = [...painel.exs.values()];
  const opts = (vs) => [...new Set(vs)].sort().map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join("");
  $("#nxGrupo").innerHTML = opts(exs.map((x) => x.grupo));
  $("#nxEquip").innerHTML = opts(exs.map((x) => x.equipamento));
  $("#nxNome").value = $("#eBuscaTxt").value.trim();
  $("#dlgNovoEx").showModal();
};
$("#dlgNovoEx").addEventListener("close", async () => {
  if ($("#dlgNovoEx").returnValue !== "ok") return;
  const nome = $("#nxNome").value.trim(), id = slugEx(nome);
  if (!id) return;
  if (painel.exs.has(id)) { toast("Já existe um exercício com esse nome."); return; }
  const args = { id, nome, grupo: $("#nxGrupo").value, equipamento: $("#nxEquip").value, mecanica: $("#nxMec").value, forca: $("#nxForca").value };
  const r = await rodar(() => treino.criarExercicio(args));
  if (!r) return;
  painel.exs.set(id, { ...args });
  ed.itens.push({ id, alvo: "2x10", nota: "" });
  show($("#eBusca"), false);
  renderEditor();
});
$("#eSalvar").onclick = async () => {
  const r = await rodar(() => treino.salvarFicha({ ...ed, nome: ed.nome.trim(), sub: ed.sub.trim() }));
  if (!r) return;
  toast(r.pendente ? "Salvo neste aparelho. Sobe quando tiver conexão." : "Dia salvo.");
  aba = ed.letra;
  ir("fichas");
};
$("#eExcluir").onclick = async () => {
  if (!confirm(`Excluir o dia "${ed.nome}"? Os treinos já feitos não mudam.`)) return;
  const r = await rodar(() => treino.excluirFicha(ed.letra));
  if (!r) return;
  toast("Dia excluído.");
  aba = null;
  ir("fichas");
};

// ------------------------------------------------------------ treino ativo
let atualEx = null, dataEx = null, fimDescanso = 0, editando = null; // editando = índice da série sendo corrigida
const CHECK = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 5 5 9-10"/></svg>';
const LAPIS = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4"/></svg>';
const TROCA = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/></svg>';
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const alvoDe = (e) => { try { return parseAlvo(e.alvo); } catch { return { series: null, unidade: "reps" }; } };
const completo = (e) => e.series.length >= (alvoDe(e).series || 1);

function pararDescanso() { fimDescanso = 0; show($("#tDesc"), false); }
function tique() {
  if (view !== "treino" || !sessaoAtual) return;
  const fm = sessaoAtual.sessao.fm;
  if (fm.status !== "feito" && fm.inicio) {
    const [h, m] = String(fm.inicio).split(":").map(Number), ag = new Date();
    const seg = ag.getHours() * 3600 + ag.getMinutes() * 60 + ag.getSeconds() - (h * 3600 + m * 60);
    $("#tStatus").textContent = seg < 0 ? "" : seg >= 3600 ? `${Math.floor(seg / 3600)}:${mmss(seg % 3600).padStart(5, "0")}` : mmss(seg);
  }
  if (fimDescanso) {
    const resta = Math.ceil((fimDescanso - Date.now()) / 1000);
    if (resta <= 0) { pararDescanso(); try { navigator.vibrate?.(300); } catch { /* sem vibração */ } }
    else $("#tDescT").textContent = mmss(resta);
  }
}
setInterval(tique, 1000);
$("#tMais").onclick = () => { fimDescanso += 30000; tique(); };
$("#tPular").onclick = pararDescanso;

async function carregarTreino(textoNovo) {
  const data = treino.hoje();
  const r = await rodar(() => treino.sessao(data, textoNovo));
  if (r === undefined) return;
  sessaoAtual = r;
  if (data !== dataEx) { dataEx = data; atualEx = null; editando = null; pararDescanso(); }
  show($("#tVazio"), !r);
  show($("#tCorpo"), !!r);
  if (!r) { atualEx = null; $("#tData").textContent = tituloData(data); $("#tTit").textContent = "Treino"; $("#tStatus").textContent = ""; return; }
  renderTreino();
}

function renderTreino() {
  const { sessao, analise, exs, anteriores, markdown } = sessaoAtual;
  const feito = sessao.fm.status === "feito";
  const lista = sessao.exercicios;
  if (atualEx == null || !lista[atualEx]) { const k = lista.findIndex((x) => !completo(x)); atualEx = k < 0 ? 0 : k; }
  const i = atualEx, e = lista[i], ex = exs.get(e.id), ant = anteriores[i];
  $("#tData").textContent = `exercício ${i + 1} de ${lista.length}`;
  $("#tTit").textContent = sessao.titulo.split(" · ").at(-1) || "Treino";
  $("#tStatus").textContent = feito ? `feito${analise.duracao != null ? ` · ${analise.duracao} min` : ""}` : "";
  $("#tProg").style.width = `${analise.total ? Math.round(100 * analise.feitos / analise.total) : 0}%`;
  $("#tResumo").textContent = `${analise.feitos} de ${analise.total} exercícios · ${analise.series} séries`;
  $("#tVolume").textContent = `volume ${fmt(analise.volume)} kg`;
  $("#tMd").textContent = markdown;

  const un = alvoDe(e).unidade, unLbl = { reps: "Reps", s: "Seg", min: "Min" }[un];
  const kgTxt = (s) => s?.kg != null ? String(s.kg).replace(".", ",") : "";
  const antTxt = (j) => { const s = ant?.series[j]; return s ? fmtSerie(s).slice(2).replace(/ \| .*/, "") : "—"; };
  const ultima = e.series.at(-1) || ant?.series[0];
  const formSerie = (j, v, extra = "") => `<form class="sl" data-add="${i}"${extra} data-un="${un}"><b class="num">${j + 1}</b><span class="ant num">${esc(antTxt(j))}</span>
      <input inputmode="decimal" name="kg" aria-label="Carga em kg (vazio = peso do corpo)" value="${esc(kgTxt(v))}">
      <input inputmode="numeric" name="reps" aria-label="${unLbl}" required value="${v?.reps ?? ""}">
      <input inputmode="numeric" name="rir" aria-label="Repetições de sobra (RIR)" value="${v?.rir ?? ""}">
      <button class="ck" aria-label="${extra ? "Salvar correção" : "Marcar série como feita"}">${CHECK}</button></form>`;
  const linhas = e.series.map((s, j) => !feito && j === editando ? formSerie(j, s, ` data-serie="${j}"`) + `<button type="button" class="apagar" data-rm="${i}:${j}">Apagar série ${j + 1}</button>` : `<div class="sl ok"${feito ? "" : ` data-ed="${j}"`}><b class="num">${j + 1}</b><span class="ant num">${esc(antTxt(j))}</span>
      <span class="val num">${s.kg != null ? esc(kgTxt(s)) : "PC"}</span><span class="val num">${s.reps}</span><span class="val num">${s.rir ?? "—"}</span>
      ${feito ? `<span class="ck">${CHECK}</span>` : `<button type="button" class="ck lapis" aria-label="Editar série ${j + 1}">${LAPIS}</button>`}</div>`).join("");
  const nova = feito || editando != null ? "" : formSerie(e.series.length, ultima);
  // Séries do alvo que ainda faltam, abaixo da linha ativa.
  const alvoN = alvoDe(e).series || 0;
  const faltam = feito ? "" : Array.from({ length: Math.max(0, alvoN - e.series.length - 1) }, (_, k) => e.series.length + 1 + k)
    .map((j) => `<div class="sl prox"><b class="num">${j + 1}</b><span class="ant num">${esc(antTxt(j))}</span><span class="val">–</span><span class="val">–</span><span class="val">–</span><span class="ck">${CHECK}</span></div>`).join("");
  $("#tEx").innerHTML = `<article class="ex">
    <div class="hd"><div style="min-width:0"><h3>${esc(ex?.nome ?? e.id)}</h3>
      <div class="chips">${ex ? `<span class="tag">${esc(ex.equipamento)}</span>` : ""}<span class="tag">${esc(e.alvo || "sem alvo")}</span>${e.troca ? `<span class="tag w">substituiu ${esc(exs.get(e.troca)?.nome ?? e.troca)}</span>` : ""}</div>
      ${e.nota ? `<div class="mute" style="font-size:12px;margin-top:6px">${esc(e.nota)}</div>` : ""}</div>
      ${feito ? "" : `<button type="button" class="trocar" data-trocar="${i}" aria-label="Substituir exercício">${TROCA}</button>`}</div>
    <div class="sl cab"><span>Série</span><span>Anterior</span><span>kg</span><span>${unLbl}</span><span>RIR</span><span></span></div>
    ${linhas}${nova}${faltam}
    ${feito || !e.series.length ? "" : `<div class="mute" style="font-size:12px">Para editar uma série marcada, toque nela.</div>`}</article>`;

  const todos = lista.map((_, j) => j);
  const depois = [...todos.slice(i + 1), ...todos.slice(0, i)];
  $("#tResta").textContent = `${depois.length} exercício${depois.length === 1 ? "" : "s"}`;
  $("#tSeguir").innerHTML = depois.map((j) => { const x = lista[j], info = exs.get(x.id);
    return `<button type="button" class="seguir" data-ir="${j}"><div><b>${esc(info?.nome ?? x.id)}</b><span>${esc([x.alvo, info?.equipamento].filter(Boolean).join(" · "))}</span></div><span>${completo(x) ? "✓" : `${j + 1}/${lista.length}`}</span></button>`; }).join("");
  const ultimo = i === lista.length - 1;
  show($("#tProximo"), !feito && !ultimo);
  show($("#tConcluir"), !feito);
  $("#tConcluir").classList.toggle("line", !ultimo);
  tique();
}

function irExercicio(j) { atualEx = j; editando = null; pararDescanso(); renderTreino(); window.scrollTo(0, 0); }
$("#tProximo").onclick = () => irExercicio(atualEx + 1);
$("#tSeguir").addEventListener("click", (e) => { const b = e.target.closest("[data-ir]"); if (b) irExercicio(Number(b.dataset.ir)); });

$("#tEx").addEventListener("submit", async (e) => {
  const f = e.target.closest("[data-add]");
  if (!f) return;
  e.preventDefault();
  if (f.dataset.enviando) return;
  const kg = parseNum(f.kg.value), reps = parseNum(f.reps.value), rir = parseNum(f.rir.value);
  if (Number.isNaN(kg) || Number.isNaN(reps) || Number.isNaN(rir) || reps == null) return toast("Confira carga, repetições e RIR.");
  const un = f.dataset.un || "reps";
  f.dataset.enviando = "1";
  const r = await rodar(() => treino.serie(sessaoAtual.data, Number(f.dataset.add), { kg, reps, rir, unidade: un, serie: f.dataset.serie == null ? null : Number(f.dataset.serie) }));
  if (!r) { delete f.dataset.enviando; return; }
  if (r.pendente) toast("Guardado neste aparelho. Sobe quando voltar a conexão.");
  if (f.dataset.serie != null) editando = null;
  else if (un === "reps") { fimDescanso = Date.now() + 180000; show($("#tDesc"), true); }
  await carregarTreino(r.texto);
});

$("#tEx").addEventListener("click", async (e) => {
  const rm = e.target.closest("[data-rm]");
  if (rm) {
    const [i, j] = rm.dataset.rm.split(":").map(Number);
    editando = null;
    const r = await rodar(() => treino.removerSerie(sessaoAtual.data, i, j));
    if (r) carregarTreino(r.texto);
    return;
  }
  const ed = e.target.closest("[data-ed]");
  if (ed) { editando = Number(ed.dataset.ed); renderTreino(); return; }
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
    await carregarTreino(ok.texto);
    toast("Trocado", 6000, { rotulo: "Desfazer", fn: async () => { await rodar(() => treino.trocar(sessaoAtual.data, i, b.dataset.novo, de)); carregarTreino(); } });
  };
  $("#dlgTroca").showModal();
}

$("#tConcluir").onclick = async () => {
  if (!confirm("Concluir o treino de hoje? Depois disso ele não aceita mais séries.")) return;
  const r = await rodar(() => treino.concluir(sessaoAtual.data));
  if (r) { toast("Treino concluído."); carregarTreino(r.texto); }
};

// ------------------------------------------------------------ início do app
if (conexao) { iniciarDados(); ir("hoje"); } else mostrarLogin();

registrarSW("../sw.js", ["./", "index.html", "app.js", "app.css", "motor.js", "servico.js", "modelo.js", "grafico.js", "tema.js", "manifest.webmanifest", "heft-180.png", "heft-192.png", "heft-512.png",
  "../lib/md.js", "../lib/storage.js", "../lib/conexao.js", "../lib/pwa.js"]);
