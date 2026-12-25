import { lerConexao, conectar, sair, criarStore } from "../lib/conexao.js";
import { ConflitoErro, SemConexaoErro, AuthErro } from "../lib/storage.js";
import { registrarSW } from "../lib/pwa.js";
import { MACROS } from "./evolucao.js";
import { Dieta, OPS, mensagemCommit } from "./servico.js";

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const fmt = (x, d = 0) => x == null ? "?" : Number(x).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
const parseNum = (s) => { const v = parseFloat(String(s).replace(",", ".")); return Number.isFinite(v) ? v : null; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const iso = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const hojeISO = () => iso(new Date());
// o dia da dieta só vira às 06:00; antes disso ainda vale o dia anterior
const VIRADA_H = 6;
const diaISO = () => iso(new Date(Date.now() - VIRADA_H * 3600e3));
const agora = () => new Date().toTimeString().slice(0, 5);
const UN = { "100g": "g", "100ml": "ml", un: "un" };
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const VIEWS = ["hoje", "add", "peso", "alim", "arq", "evo"];
const CIRC = 2 * Math.PI * 52;
const ICON_FIRE = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22c4 0 7-3 7-7 0-4-3-6-4-9-2 2-2 4-3 5-1-2-2-3-4-4 0 4-3 6-3 9 0 3 3 6 7 6z"/></svg>';
const ICON_TIP = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--on-acc)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/></svg>';
const ICON_WARN = '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex:none;margin-top:1px"><path d="M12 3 2.5 20h19z"/><path d="M12 10v4M12 17.5v.01"/></svg>';
const ICON_OK = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--on-acc)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

let estado = null, diasComArquivo = new Set(), escolhido = null, modo = "busca", refSel = null, origem = "pesado", view = "hoje";

function toast(t, ms = 3500) { const el = $("#toast"); el.textContent = t; el.classList.remove("hide"); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add("hide"), ms); }

// ------------------------------------------------------------ dados: GitHub com cópia local e fila offline
// As rotas /api/... continuam as mesmas do servidor Python, mas são resolvidas aqui (servico.js).
let conexao = lerConexao(), store = null, dieta = null;

function iniciarDados() {
  pedirArmazenamentoPersistente();
  store = criarStore(conexao, { app: "dieta", ops: OPS, mensagem: mensagemCommit });
  dieta = new Dieta(store);
  store.ouvir(mostrarSync);
  mostrarSync(store.estado());
  $("#avatar").textContent = conexao.owner[0].toUpperCase();
  $("#tituloApp").textContent = conexao.owner;
  $("#conInfo").textContent = `Repositório ${conexao.owner}/${conexao.repo}. Token guardado só neste navegador.`;
}

async function api(path, body) {
  const u = new URL(path, "http://app.local");
  try {
    return body ? await dieta.post(u.pathname, body) : await dieta.get(u.pathname, Object.fromEntries(u.searchParams));
  } catch (e) {
    if (e instanceof AuthErro) { toast(e.message, 6000); }
    if (e instanceof ConflitoErro) { setTimeout(() => estado && carregar(estado.data), 0); }
    throw e;
  }
}

function mostrarSync(s) {
  const el = $("#sync");
  let txt, cls = "sync";
  if (s.sincronizando) txt = "enviando…";
  else if (!s.online && s.pendentes) { txt = `sem conexão · ${s.pendentes}`; cls += " off"; }
  else if (!s.online) { txt = "sem conexão"; cls += " off"; }
  else if (s.pendentes) { txt = `${s.pendentes} a enviar`; cls += " off"; }
  else txt = "salvo";
  if (s.rejeitadas.length) { txt = `${s.rejeitadas.length} não aplicada${s.rejeitadas.length > 1 ? "s" : ""}`; cls = "sync err"; }
  el.textContent = txt;
  el.className = cls;
  el.title = s.rejeitadas.length ? s.rejeitadas.map((r) => `${r.op.tipo} ${r.op.args?.data || ""}: ${r.motivo}`).join("\n") : "Sincronizar agora";
}

async function sincronizarAgora() {
  const s = store.estado();
  if (s.rejeitadas.length) {
    alert("Estas alterações feitas sem conexão não puderam ser aplicadas (o arquivo mudou em outro aparelho):\n\n" +
      s.rejeitadas.map((r) => `• ${r.op.tipo} ${r.op.args?.data || ""}: ${r.motivo}`).join("\n") + "\n\nConfira o dia e refaça se precisar.");
    store.limparRejeitadas();
  }
  try { await store.sincronizar(); dieta.esquecerContexto(); if (estado) await carregar(estado.data); }
  catch (e) { toast(e instanceof SemConexaoErro ? "Ainda sem conexão. As alterações ficam guardadas neste aparelho." : e.message); }
}
$("#sync").onclick = sincronizarAgora;
$("#sincronizar").onclick = sincronizarAgora;
window.addEventListener("online", () => store && sincronizarAgora());
window.addEventListener("offline", () => store && mostrarSync({ ...store.estado(), online: false }));

$("#sair").onclick = async () => {
  const p = store?.estado().pendentes || 0;
  const aviso = p ? `\n\nAtenção: ${p} alteração(ões) feitas sem conexão ainda não foram enviadas e serão perdidas.` : "";
  if (!confirm("Sair e apagar deste aparelho o token e a cópia local dos dados?" + aviso)) return;
  await sair();
  conexao = null; store = null; dieta = null; estado = null;
  mostrarLogin();
  toast("Token e dados locais apagados deste aparelho.");
};

// Pede ao navegador para não apagar os dados deste site (token, cópia local, fila) ao liberar espaço.
function pedirArmazenamentoPersistente() {
  try { navigator.storage?.persist?.(); } catch { /* navegador sem suporte */ }
}

// Navegador embutido de outro app (WhatsApp, Instagram, Facebook...) apaga os dados ao fechar.
const NAVEGADOR_EMBUTIDO = /; wv\)|FBAN|FBAV|Instagram|WhatsApp|Line\/|GSA\//.test(navigator.userAgent);

function mostrarLogin() {
  show($("#lAvisoEmbutido"), NAVEGADOR_EMBUTIDO);
  document.body.classList.add("login-mode");
  VIEWS.forEach((t) => show($("#v-" + t), false));
  show($("#v-login"), true);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  show($("#lApiBox"), local);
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
    show($("#v-login"), false);
    iniciarDados();
    ir("hoje");
    carregar(diaISO());
  } catch (err) {
    toast(err instanceof SemConexaoErro ? "Sem conexão com o GitHub." : err.message, 6000);
  } finally { btn.disabled = false; btn.textContent = "Conectar"; }
});

const show = (el, on) => el.classList.toggle("hide", !on);

// ------------------------------------------------------------ navegação
function ir(v) {
  view = v;
  VIEWS.forEach((t) => show($("#v-" + t), t === v));
  $$("nav.tabs button").forEach((b) => b.dataset.go === (v === "evo" ? "hoje" : v) ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
  window.scrollTo(0, 0);
  if (v === "peso") carregarPeso();
  if (v === "alim") carregarAlim();
  if (v === "evo") carregarEvo();
  if (v === "add") prepararAdd();
}
document.addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) ir(b.dataset.go); });

// ------------------------------------------------------------ dia
async function carregar(data) {
  $("#data").value = data;
  try {
    const [s, dias] = await Promise.all([api("/api/dia?data=" + data), api("/api/dias")]);
    diasComArquivo = new Set(dias);
    render(s);
    if (!s.existe) mostrarVariantes();
  } catch (e) { toast(e.message); }
}

function semana(data) {
  const d = new Date(data + "T12:00"), ini = new Date(d); ini.setDate(d.getDate() - d.getDay());
  $("#mesLbl").textContent = MESES[d.getMonth()][0].toUpperCase() + MESES[d.getMonth()].slice(1) + " " + d.getFullYear();
  const hoje = diaISO();
  $("#semana").innerHTML = Array.from({ length: 7 }, (_, i) => {
    const x = new Date(ini); x.setDate(ini.getDate() + i); const k = iso(x);
    const cls = ["day", k === data ? "sel" : "", diasComArquivo.has(k) ? "has" : "", k === hoje ? "today" : ""].join(" ");
    return `<button class="${cls}" data-dia="${k}" ${k === data ? 'aria-current="date"' : ""} aria-label="${DIAS[x.getDay()]} ${x.getDate()}"><span>${"DSTQQSS"[i]}</span><b>${String(x.getDate()).padStart(2, "0")}</b><i></i></button>`;
  }).join("");
}

function render(s) {
  estado = s;
  const d = new Date(s.data + "T12:00");
  const h = new Date().getHours();
  $("#saud").textContent = h < 12 ? "Bom dia!" : h < 18 ? "Boa tarde!" : "Boa noite!";
  if (s.nome) { $("#tituloApp").textContent = s.nome; $("#avatar").textContent = s.nome[0].toUpperCase(); }
  semana(s.data);
  show($("#vazio"), !s.existe);
  show($("#dia"), s.existe); show($("#dia2"), s.existe); show($("#avisos"), s.existe);
  $("#vazioTit").textContent = `${DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1)}, ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} sem registro`;
  $("#md").textContent = s.markdown || "Sem arquivo para este dia.";
  if (!s.existe) { $("#fechInfo").textContent = "Dia sem arquivo."; return; }
  const a = s.analise, c = a.consumido, p = a.projetado;
  const temPlano = a.refeicoes.some((m) => m.plano);

  $("#diaLbl").textContent = `${DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1)}, ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  $("#kc").textContent = fmt(c.kcal);
  $("#falta").innerHTML = a.falta.kcal >= 0 ? `de ${fmt(a.meta_kcal)} kcal · <b>faltam ${fmt(a.falta.kcal)}</b>` : `de ${fmt(a.meta_kcal)} kcal · <b>passou ${fmt(-a.falta.kcal)}</b>`;
  void $("#ringSvg").getBoundingClientRect(); // fixa o ponto de partida: sem isto, donut e barras não animam ao sair do display:none
  const fc = c.kcal / a.meta_kcal, fp = p.kcal / a.meta_kcal;
  $("#rCons").setAttribute("stroke-dasharray", `${Math.min(fc, 1) * CIRC} ${CIRC}`);
  $("#rProj").setAttribute("stroke-dasharray", `${temPlano ? Math.min(fp, 1) * CIRC : 0} ${CIRC}`);
  $("#pct").textContent = Math.round(fc * 100) + "%";
  $("#pctProj").textContent = temPlano ? Math.round(fp * 100) + "% c/ plano" : "da meta";
  $("#ringSvg").setAttribute("aria-label", `${Math.round(fc * 100)}% da meta consumida` + (temPlano ? `; ${Math.round(fp * 100)}% com o plano` : ""));

  $("#mp").innerHTML = `${fmt(c.p)}<small> /${fmt(a.piso_proteina)} g</small>`;
  $("#barP .cons").style.width = Math.min(100, 100 * c.p / a.piso_proteina) + "%";
  $("#barP .proj").style.width = temPlano ? Math.min(100, 100 * p.p / a.piso_proteina) + "%" : "0";
  $("#mpx").textContent = temPlano ? `piso · proj. ${fmt(p.p)}` : "piso";
  $("#mc").innerHTML = `${fmt(c.c)}<small> g</small>`;
  const pw = (v, max) => Math.min(100, 100 * v / max) + "%";
  $("#barC .cons").style.width = pw(c.c, 450);
  $("#barC .proj").style.width = temPlano ? pw(p.c, 450) : "0";
  $("#mcx").textContent = temPlano ? `ajuste · proj. ${fmt(p.c)}` : "é o ajuste";
  $("#mg").innerHTML = `${fmt(c.g)}<small> g</small>`;
  const gmax = s.limites?.gordura_max || 120;
  $("#barG .cons").style.width = pw(c.g, gmax);
  $("#barG .proj").style.width = temPlano ? pw(p.g, gmax) : "0";
  $("#mgx").textContent = (s.limites ? `${fmt(s.limites.gordura_min)} a ${fmt(gmax)} g` : "") + (temPlano ? ` · proj. ${fmt(p.g)}` : "");

  // Selo do mínimo do dia: conta só o que já foi comido.
  const mm = s.metas || {};
  for (const [k, min, u = "g"] of [["kcal", mm.kcal_min, "kcal"], ["p", a.piso_proteina], ["c", mm.carbo_min], ["g", mm.gordura_min]]) {
    const el = $("#selo-" + k);
    show(el, min != null);
    if (min == null) continue;
    const ok = c[k] >= min, txt = ok ? `Mínimo de ${fmt(min)} ${u} atingido` : `Mínimo de ${fmt(min)} ${u} ainda não atingido: faltam ${fmt(min - c[k])} ${u}`;
    el.className = "selo " + (ok ? "ok" : "falta");
    el.textContent = ok ? "✓" : "!";
    el.title = txt; el.setAttribute("aria-label", txt);
  }
  let av = "";
  a.erros.forEach((t) => av += `<div class="note e">${ICON_WARN}<div>${esc(t)}</div></div>`);
  if (a.sugestao.length) av += `<div class="tip"><div class="ic">${ICON_TIP}</div><div style="display:flex;flex-direction:column;gap:4px"><div class="lbl">Sugestão opcional</div>${a.sugestao.map((t) => `<div style="font-size:14px">${esc(t.replace(/^Opcional: /, ""))}</div>`).join("")}</div></div>`;
  a.alertas.forEach((t) => av += `<div class="note w">${ICON_WARN}<div>${esc(t)}</div></div>`);
  $("#avisos").innerHTML = av;

  const comidas = a.refeicoes.filter((m) => !m.plano).length, planos = a.refeicoes.length - comidas;
  $("#contRef").textContent = `${comidas} comida${comidas === 1 ? "" : "s"} · ${planos} no plano`;
  $("#refeicoes").innerHTML = emOrdem(a.refeicoes).map((m) => `
    <article class="meal ${m.plano ? "plan" : ""}">
      <div class="hd">
        <div style="min-width:0"><div class="mute" style="font-size:12px">${m.plano ? "Plano" : esc(m.hora || "—")}</div><h3>${esc(m.nome)}</h3><button class="ed-ref" data-edref="${m.idx}" aria-label="Editar refeição ${esc(m.nome)}">Editar refeição</button></div>
        ${m.plano ? `<button class="pill dark" data-comi="${m.idx}">Comi</button>` : `<span class="kc num">${ICON_FIRE}${fmt(m.total.kcal)} kcal</span>`}
      </div>
      <div class="mac num">${m.plano ? fmt(m.total.kcal) + " kcal · " : ""}${fmt(m.total.p)} P · ${fmt(m.total.c)} C · ${fmt(m.total.g)} G</div>
      ${m.itens.map((it, i) => `
        <div class="item" data-item="${m.idx}:${i}" role="button" tabindex="0" aria-label="Editar ou excluir ${esc(it.nome)}">
          <div style="min-width:0">
            <div><span class="n">${esc(it.nome)}</span>${it.status === "marca" ? ' <span class="tag w">marca?</span>' : ""}</div>
            ${it.erro ? `<div class="chips"><span class="tag e">${esc(it.erro)}</span></div>` : `
            <div class="chips">
              <span class="q num">${fmt(it.qtd, it.qtd % 1 ? 1 : 0)} ${esc(it.unidade)}</span>
              ${it.unidade === "un" ? '<span class="tag">unidade</span>' : `<button class="tag ${it.origem_qtd === "pesado" ? "ok" : "w"}" data-orig="${m.idx}:${i}" aria-label="Trocar entre pesado e estimado">${esc(it.origem_qtd)}</button>`}
              <span class="tag ${it.origem_valor === "rótulo" ? "ok" : it.origem_valor === "estimado" ? "w" : ""}">${esc(it.origem_valor)}</span>
              ${it.faltando.length ? `<span class="tag w">sem ${esc(it.faltando.join(", ").toUpperCase())}</span>` : ""}
            </div>`}
          </div>
          <div class="num" style="text-align:right;font-size:14px;font-weight:700">${fmt(it.kcal)}<div class="mute" style="font-weight:500;font-size:12px">${fmt(it.p, 1)} P</div></div>
        </div>`).join("")}
      ${m.notas.length ? `<div class="mute" style="font-size:13px;padding:6px 0">${m.notas.map(esc).join("<br>")}</div>` : ""}
    </article>`).join("");

  $("#fechInfo").textContent = a.fechamento
    ? `Fechado: ${a.fechamento.texto}` + (a.fechamento.dkcal && Math.abs(a.fechamento.dkcal) >= 1 ? ` · recalculado ${a.fechamento.dkcal > 0 ? "+" : ""}${fmt(a.fechamento.dkcal)} kcal` : "")
    : "Dia ainda não fechado. O fechamento grava os totais; se um valor mudar depois, a diferença aparece aqui.";
}

async function acao(path, extra) {
  try {
    const s = await api(path, { data: estado.data, ...extra });
    render(s); diasComArquivo.add(estado.data); semana(estado.data);
    if (s.pendente) toast("Sem conexão: salvo neste aparelho. Envio ao GitHub quando a conexão voltar.", 5000);
    return true;
  } catch (e) {
    toast(e instanceof ConflitoErro ? "Este dia mudou em outro aparelho. Recarreguei a versão mais nova; confira e refaça." : e.message, 6000);
    return false;
  }
}

$("#semana").addEventListener("click", (e) => { const b = e.target.closest("[data-dia]"); if (b) carregar(b.dataset.dia); });
const mover = (n) => { const d = new Date($("#data").value + "T12:00"); d.setDate(d.getDate() + n); carregar(iso(d)); };
$("#semAnt").onclick = () => mover(-7);
$("#semProx").onclick = () => mover(7);
$("#data").onchange = () => $("#data").value && carregar($("#data").value);
$("#irHoje").onclick = () => carregar(diaISO());

let refEd = null;
function abrirRefeicao(idx) {
  const m = estado.analise.refeicoes.find((x) => x.idx === idx); if (!m) return;
  refEd = idx;
  $("#rfNome").value = m.nome;
  $("#rfHora").value = /^\d\d:\d\d$/.test(m.hora || "") ? m.hora : "";
  $("#rfComi").checked = !m.plano;
  $("#dlgRef").showModal();
}
$("#rfCancelar").onclick = () => $("#dlgRef").close();
$("#rfSalvar").onclick = async () => {
  const ok = await acao("/api/refeicao", { idx: refEd, nome: $("#rfNome").value, hora: $("#rfHora").value, plano: !$("#rfComi").checked });
  if (ok) $("#dlgRef").close();
};
$("#rfExcluir").onclick = async () => {
  if (!confirm("Excluir a refeição inteira, com todos os itens?")) return;
  if (await acao("/api/refeicao", { idx: refEd, acao: "excluir" })) $("#dlgRef").close();
};
$("#refeicoes").addEventListener("keydown", (e) => {
  if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-item]")) { e.preventDefault(); e.target.click(); }
});
$("#refeicoes").addEventListener("click", (e) => {
  const er = e.target.closest("[data-edref]"); if (er) { abrirRefeicao(+er.dataset.edref); return; }
  const b = e.target.closest("button");
  if (!b) { const l = e.target.closest("[data-item]"); if (l) { const [idx, item] = l.dataset.item.split(":").map(Number); abrirEdicao(idx, item); } return; }
  if (b.dataset.comi) {
    const h = prompt("Hora em que comeu (HH:MM):", agora());
    if (h !== null) acao("/api/comi", { idx: +b.dataset.comi, hora: h });
  } else if (b.dataset.rm) {
    const [idx, item] = b.dataset.rm.split(":").map(Number);
    if (confirm("Remover este item?")) acao("/api/remover", { idx, item });
  } else if (b.dataset.qtd) {
    const [idx, item] = b.dataset.qtd.split(":").map(Number);
    const v = prompt("Nova quantidade (vale só para esta refeição):", b.textContent.trim().split(" ")[0]);
    const n = v == null ? null : parseNum(v);
    if (n != null && n >= 0) acao("/api/qtd", { idx, item, qtd: n });
  } else if (b.dataset.ed) {
    const [idx, item] = b.dataset.ed.split(":").map(Number);
    abrirEdicao(idx, item);
  } else if (b.dataset.orig) {
    const [idx, item] = b.dataset.orig.split(":").map(Number);
    acao("/api/origem", { idx, item, origem: b.textContent.trim() === "pesado" ? "estimado" : "pesado" });
  }
});
// Botões de variante vêm de padrao.md (seção "# Variantes"), nada fixo no código.
$("#vazio").addEventListener("click", (e) => {
  const b = e.target.closest("[data-novo]"); if (!b) return;
  const t = b.dataset.novo;
  acao("/api/novo", t === "vazio" ? { vazio: true } : t === "padrao" ? {} : { variantes: [b.dataset.var] });
});
async function mostrarVariantes() {
  try {
    const vs = await api("/api/variantes");
    $("#variantes").innerHTML = vs.map((v) => `<button class="pill line" data-novo="variante" data-var="${esc(v)}">${esc(v)}</button>`).join("")
      + '<button class="pill line" data-novo="vazio">Dia vazio</button>';
  } catch { /* sem variantes: fica só "Dia vazio" */ }
}
$("#fechar").onclick = () => estado?.existe ? confirm("Gravar o fechamento do dia com os totais atuais?") && acao("/api/fechar", {}) : toast("Este dia ainda não tem arquivo.");

// ------------------------------------------------------------ adicionar
function prepararAdd() {
  if (!estado?.existe) { toast("Crie o dia primeiro."); ir("hoje"); return; }
  const d = new Date(estado.data + "T12:00");
  $("#addDia").textContent = `${DIAS[d.getDay()][0].toUpperCase() + DIAS[d.getDay()].slice(1)}, ${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  const refs = estado.analise.refeicoes;
  if (refSel === null || (refSel !== "nova" && !refs.some((m) => m.idx === refSel))) {
    const comidas = refs.filter((m) => !m.plano);
    refSel = comidas.length ? comidas.at(-1).idx : "nova";
  }
  $("#refChips").innerHTML = refs.map((m) => `<button class="chip" data-ref="${m.idx}" aria-pressed="${refSel === m.idx}">${esc((m.plano ? "Plano: " : "") + m.nome)}</button>`).join("")
    + `<button class="chip" data-ref="nova" aria-pressed="${refSel === "nova"}">+ Nova</button>`;
  show($("#novaRefBox"), refSel === "nova");
  if (!$("#ahora").value) $("#ahora").value = agora();
  previa();
}
$("#refChips").addEventListener("click", (e) => {
  const b = e.target.closest("[data-ref]"); if (!b) return;
  refSel = b.dataset.ref === "nova" ? "nova" : +b.dataset.ref;
  prepararAdd();
});

let buscaT;
$("#busca").addEventListener("input", () => {
  clearTimeout(buscaT);
  escolhido = null; previa();
  const q = $("#busca").value.trim();
  if (!q) { show($("#resultados"), false); return; }
  buscaT = setTimeout(async () => {
    const lista = await api("/api/alimentos?q=" + encodeURIComponent(q));
    const tag = (f) => f.status === "pendente" ? '<span class="tag e">pendente</span>' : f.status === "marca" ? '<span class="tag w">marca?</span>' : `<span class="tag ${f.origem === "rótulo" ? "ok" : ""}">${esc(f.origem)}</span>`;
    $("#resultados").innerHTML = lista.slice(0, 8).map((f, i) => `
      <button class="res" data-i="${i}" ${f.status === "pendente" ? "disabled" : ""}>
        <span class="ic"></span>
        <span class="t"><b>${esc(f.nome)}</b><span class="num">${f.status === "pendente" ? "sem fonte: mande o rótulo ou cite a tabela" : `${fmt(f.kcal)} kcal · ${fmt(f.p, 1)} g P por ${f.base === "un" ? "unidade" : f.base.replace("100", "100 ")}`}</span></span>
        ${tag(f)}
      </button>`).join("") || '<div class="mute" style="padding:12px;font-size:14px">Nada encontrado. Toque em “Cadastrar alimento novo” abaixo (com fonte da TBCA ou do rótulo).</div>';
    show($("#resultados"), true);
    $$("#resultados .res").forEach((b) => b.onclick = () => {
      escolhido = lista[+b.dataset.i];
      $$("#resultados .res").forEach((x) => { x.classList.toggle("sel", x === b); x.querySelector(".ic").innerHTML = x === b ? ICON_OK : ""; });
      const un = UN[escolhido.base];
      $("#aun").textContent = un;
      if (un === "un" && !parseNum($("#aqtd").value)) $("#aqtd").value = "1";
      origemUI();
      previa();
    });
  }, 150);
});

function unidadeAtual() { return modo === "avulso" ? ($("#vbase").value === "un" ? "un" : "g") : (escolhido ? UN[escolhido.base] : "g"); }
function origemUI() {
  const un = unidadeAtual() === "un";
  show($("#origBox"), !un);
  $$("#origBox button").forEach((b) => b.setAttribute("aria-checked", b.dataset.o === origem));
}
$("#origBox").addEventListener("click", (e) => { const b = e.target.closest("[data-o]"); if (b) { origem = b.dataset.o; origemUI(); } });

function linhaAtual() {
  const q = parseNum($("#aqtd").value);
  if (!q || q <= 0) return null;
  const un = unidadeAtual(), oq = un === "un" ? "unidade" : origem;
  if (modo === "busca") {
    if (!escolhido) return null;
    const f = un === "un" ? q : q / 100;
    return { linha: `${escolhido.id} | ${q} ${un} | ${oq}`, v: [escolhido.kcal, escolhido.p, escolhido.c, escolhido.g].map((x) => x == null ? null : x * f) };
  }
  const nome = $("#vnome").value.trim().replace(/\|/g, "/"), fonte = $("#vfonte").value.trim().replace(/\|/g, "/");
  const v = ["#vk", "#vp", "#vc", "#vg"].map((s) => $(s).value.trim());
  if (!nome || !fonte || parseNum(v[0]) == null) return null;
  const base = $("#vbase").value, f = un === "un" ? q : q / 100;
  return { linha: `@${nome} | ${q} ${un} | ${oq} | ${base === "un" ? "porun" : "por100g"}=${v.join(";")} | origem=${$("#vorig").value} | fonte=${fonte}`,
           v: v.map((x) => parseNum(x) == null ? null : parseNum(x) * f) };
}
// Lista: vários alimentos montados aqui e gravados de uma vez na mesma refeição.
let cesta = [];
function nomeAtual() { return modo === "busca" ? escolhido?.nome : $("#vnome").value.trim(); }
function limparEscolha() {
  $("#aqtd").value = ""; $("#busca").value = ""; show($("#resultados"), false); escolhido = null;
  ["#vnome", "#vk", "#vp", "#vc", "#vg", "#vfonte"].forEach((s) => $(s).value = "");
  $("#aun").textContent = unidadeAtual(); origemUI();
}
function renderCesta() {
  show($("#cesta"), cesta.length > 0);
  if (!cesta.length) { $("#cesta").innerHTML = ""; return; }
  const tot = cesta.reduce((a, c) => a.map((x, i) => x + (c.v[i] || 0)), [0, 0, 0, 0]);
  $("#cesta").innerHTML = `<div class="mute" style="font-size:12px;padding:6px 0">Na lista (${cesta.length})</div>` + cesta.map((c, i) => `
    <div class="item" style="grid-template-columns:1fr auto auto">
      <div style="min-width:0"><div class="n">${esc(c.nome)}</div><div class="mute num" style="font-size:12px">${esc(c.qtd)}</div></div>
      <div class="num" style="font-weight:700;font-size:14px">${fmt(c.v[0] || 0)} kcal</div>
      <button class="x" data-tira="${i}" aria-label="Tirar ${esc(c.nome)} da lista"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
    </div>`).join("") + `<div class="mute num" style="font-size:12px;padding:8px 0">Total da lista: ${fmt(tot[0])} kcal · ${fmt(tot[1], 1)} P · ${fmt(tot[2], 1)} C · ${fmt(tot[3], 1)} G</div>`;
}
$("#cesta").addEventListener("click", (e) => { const b = e.target.closest("[data-tira]"); if (b) { cesta.splice(+b.dataset.tira, 1); renderCesta(); previa(); } });
$("#cestaAdd").onclick = () => {
  const l = linhaAtual(); if (!l) return;
  cesta.push({ ...l, nome: nomeAtual(), qtd: `${$("#aqtd").value} ${unidadeAtual()}` });
  limparEscolha(); renderCesta(); previa();
  setModo("busca"); $("#busca").focus();
};

function previa() {
  const l = linhaAtual();
  $("#addBtn").disabled = !l && !cesta.length;
  $("#cestaAdd").disabled = !l;
  const tiles = $$("#previa b");
  tiles.forEach((b, i) => b.textContent = l ? (l.v[i] == null ? "?" : fmt(l.v[i], i ? 1 : 0)) : "–");
  $("#previaMsg").textContent = l ? "" : modo === "avulso" ? "Avulso exige nome, kcal e fonte." : escolhido ? "Informe a quantidade." : "Busque e escolha um alimento.";
  const refs = estado?.analise?.refeicoes || [];
  const alvo = refSel === "nova" ? ($("#anome").value.trim() || "nova refeição") : (refs.find((m) => m.idx === refSel)?.nome || "");
  const n = cesta.length + (l ? 1 : 0);
  $("#addBtn").textContent = (n > 1 ? `Adicionar ${n} itens` : "Adicionar") + (alvo ? ` em ${alvo}` : "");
  if (!l && cesta.length) $("#previaMsg").textContent = "Pode adicionar a lista ou escolher mais um alimento.";
}
["#aqtd", "#vnome", "#vk", "#vp", "#vc", "#vg", "#vfonte", "#anome"].forEach((s) => $(s).addEventListener("input", previa));
$("#vbase").addEventListener("change", () => { $("#aun").textContent = unidadeAtual(); origemUI(); previa(); });
const passo = () => unidadeAtual() === "un" ? 1 : 10;
$("#mais").onclick = () => { $("#aqtd").value = Math.max(0, (parseNum($("#aqtd").value) || 0) + passo()); previa(); };
$("#menos").onclick = () => { $("#aqtd").value = Math.max(0, (parseNum($("#aqtd").value) || 0) - passo()); previa(); };

function setModo(m) {
  modo = m;
  show($("#boxBusca"), m === "busca"); show($("#boxAvulso"), m === "avulso");
  $("#modoBusca").setAttribute("aria-selected", m === "busca"); $("#modoAvulso").setAttribute("aria-selected", m === "avulso");
  $("#aun").textContent = unidadeAtual(); origemUI(); previa();
}
$("#modoBusca").onclick = () => setModo("busca");
$("#modoAvulso").onclick = () => setModo("avulso");

$("#addBtn").onclick = async () => {
  const l = linhaAtual();
  const linhas = cesta.map((c) => c.linha).concat(l ? [l.linha] : []);
  if (!linhas.length) return;
  const refeicao = refSel === "nova" ? $("#anome").value.trim() : refSel;
  if (refSel === "nova" && !refeicao) { toast("Dê um nome à refeição."); return; }
  const btn = $("#addBtn"); btn.disabled = true;
  const ok = linhas.length === 1
    ? await acao("/api/item", { refeicao, linha: linhas[0], hora: $("#ahora").value, plano: $("#aplano").checked })
    : await acao("/api/itens", { refeicao, linhas, hora: $("#ahora").value, plano: $("#aplano").checked });
  btn.disabled = false;
  if (!ok) { previa(); return; }
  const n = linhas.length;
  toast((store.estado().pendentes ? "Salvo neste aparelho; envio quando a conexão voltar. " : "") + (n > 1 ? `${n} itens adicionados.` : "Adicionado."), 4500);
  if (refSel === "nova") { const m = estado.analise.refeicoes.at(-1); refSel = m ? m.idx : null; $("#anome").value = ""; }
  cesta = []; renderCesta(); limparEscolha();
  ir("hoje");
};

// ------------------------------------------------------------ detalhe dos macros
const MACRO = {
  kcal: { nome: "Calorias", u: "kcal", d: 0 }, p: { nome: "Proteína", u: "g", d: 1 },
  c: { nome: "Carboidrato", u: "g", d: 1 }, g: { nome: "Gordura", u: "g", d: 1 },
};
// comidas em ordem de horário; o que ainda está no plano vem depois, na ordem do dia
function emOrdem(refeicoes) {
  // antes da virada (06:00) é madrugada: ainda fecha o dia, então vai para o fim
  const tarde = (h) => (h ? h.padStart(5, "0").replace(/^0[0-5]/, (x) => String(24 + +x)) : "99:99");
  const ordem = (m) => (m.plano ? "2" : "1" + tarde(m.hora));
  return [...refeicoes].sort((x, y) => (x.plano && y.plano ? 0 : ordem(x).localeCompare(ordem(y))));
}
function abrirMacro(k) {
  const s = estado; if (!s?.existe) return;
  const a = s.analise, m = s.metas || {}, { nome, u, d } = MACRO[k], c = a.consumido[k], pj = a.projetado[k];
  const [min, alvoMin, alvoMax, max] = {
    kcal: [m.kcal_min, m.kcal_alvo_min, m.kcal_alvo_max, m.kcal_max],
    p: [m.piso_proteina, m.piso_proteina, m.proteina_alvo_max, m.teto_proteina_ref],
    c: [m.carbo_min, m.carbo_alvo_min, m.carbo_alvo_max, null],
    g: [m.gordura_min, m.gordura_alvo_min, m.gordura_alvo_max, m.gordura_max],
  }[k];
  const q = (v) => `${fmt(v, d)} ${u}`, temPlano = a.refeicoes.some((r) => r.plano);
  const situacao = (v) => {
    if (alvoMin != null && v < alvoMin) return `faltam ${q(alvoMin - v)} para o alvo`;
    if (max != null && v > max) return `${q(v - max)} acima do máximo`;
    if (alvoMax != null && v > alvoMax) return `${q(v - alvoMax)} acima do alvo`;
    return "dentro do alvo";
  };
  const cartao = (rot, v) => `<div><small>${rot}</small><b class="num">${q(v)}</b><span>${situacao(v)}</span></div>`;

  // barra: comido (escuro), plano (lima), faixa do alvo (âmbar) e risco no mínimo
  const escala = Math.max(c, pj, alvoMax || 0, max || 0) || 1, pc = (v) => Math.max(0, Math.min(100, v / escala * 100)).toFixed(1);
  const barra = `<div class="det-bar" role="img" aria-label="Comido ${q(c)}, previsto ${q(pj)}${min != null ? `, mínimo ${q(min)}` : ""}">
      ${alvoMin != null && alvoMax != null ? `<i class="alvo" style="left:${pc(alvoMin)}%;width:${(pc(alvoMax) - pc(alvoMin)).toFixed(1)}%"></i>` : ""}
      ${temPlano ? `<i class="plano" style="width:${pc(pj)}%"></i>` : ""}<i class="comido" style="width:${pc(c)}%"></i>
      ${min != null ? `<i class="min" style="left:${pc(min)}%"></i>` : ""}</div>
    <div class="det-leg"><span><i class="comido"></i>comido</span>${temPlano ? '<span><i class="plano"></i>plano</span>' : ""}<span><i class="min"></i>mínimo</span><span><i class="alvo"></i>alvo</span></div>`;

  const v = (x) => (x != null ? q(x) : "–");
  const alvoTxt = alvoMin != null && alvoMax != null ? `${fmt(alvoMin)} a ${fmt(alvoMax)} ${u}` : "–";
  const metas = `<table class="det-metas num" aria-label="Metas por dia"><thead><tr><th scope="col">Mínimo</th><th scope="col">Alvo</th><th scope="col">Máximo</th></tr></thead>
    <tbody><tr><td>${v(min)}</td><td>${alvoTxt}</td><td>${max != null ? q(max) : "sem teto"}</td></tr></tbody></table>`;

  const refs = emOrdem(a.refeicoes).filter((r) => (r.total?.[k] || 0) > 0);
  const maior = Math.max(0, ...refs.map((r) => r.total[k])) || 1;
  const tabela = refs.length ? `<table class="det-ref num" aria-label="${nome} por refeição"><thead><tr><th scope="col">Refeição</th><th scope="col"><span class="sr">Proporção</span></th><th scope="col">${k === "kcal" ? "kcal" : nome.slice(0, 5) === "Carbo" ? "Carbo" : nome}</th></tr></thead>
    <tbody>${refs.map((r) => `<tr class="${r.plano ? "plano" : ""}"><th scope="row">${esc(r.nome)}<small>${r.plano ? "plano" : esc(r.hora || "—")}</small></th><td><i style="width:${(r.total[k] / maior * 100).toFixed(0)}%"></i></td><td>${q(r.total[k])}</td></tr>`).join("")}</tbody></table>` : "";

  const kcalDia = `${fmt(a.meta_kcal)}${m.kcal_alvo_min != null ? `, faixa ${fmt(m.kcal_alvo_min)} a ${fmt(m.kcal_alvo_max)}` : ""}`;
  const nota = {
    kcal: `Meta do dia: ${kcalDia} kcal.`,
    p: `Mínimo absoluto: ${fmt(m.piso_absoluto_proteina)} g. O teto não é limite de segurança: só evita pagar caro por proteína além do necessário.`,
    c: `Carboidrato é o macro que fecha as calorias do dia (${kcalDia} kcal).`,
    g: "",
  }[k];
  $("#mcTit").textContent = nome + " hoje";
  $("#mcCorpo").innerHTML = `<div class="cmp-cards">${cartao("Já comi", c)}${temPlano ? cartao("Com o plano do dia", pj) : ""}</div>${barra}${metas}${tabela}`
    + (nota ? `<p class="mute" style="margin:0;font-size:12px">${esc(nota)}</p>` : "");
  $("#dlgMacro").showModal();
}
$$("[data-macro]").forEach((el) => {
  el.addEventListener("click", () => abrirMacro(el.dataset.macro));
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); abrirMacro(el.dataset.macro); } });
});
$("#mcFechar").onclick = () => $("#dlgMacro").close();
$("#dlgMacro").addEventListener("click", (e) => { if (e.target === $("#dlgMacro")) $("#dlgMacro").close(); });

// ------------------------------------------------------------ peso
let pesagens = [], pesoEd = null;
function abrirPeso(i) {
  const p = pesagens[i]; if (!p) return;
  pesoEd = { i, antes: { data: p.data, kg: p.kg } };
  $("#epData").value = p.data; $("#epKg").value = String(p.kg).replace(".", ",");
  $("#epVal").checked = p.valida; $("#epNota").value = p.nota;
  $("#dlgPeso").showModal();
}
document.addEventListener("click", (e) => { const l = e.target.closest("[data-peso]"); if (l) abrirPeso(+l.dataset.peso); });
document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("[data-peso]")) { e.preventDefault(); abrirPeso(+e.target.dataset.peso); } });
async function salvarPeso(corpo, msg) {
  try { await carregarPeso(await api("/api/peso-editar", { ...pesoEd, ...corpo })); $("#dlgPeso").close(); toast(msg); }
  catch (e) { toast(e.message); }
}
$("#epSalvar").onclick = () => {
  const kg = parseNum($("#epKg").value);
  if (!kg || kg < 30 || kg > 250) { toast("Peso inválido."); return; }
  salvarPeso({ data: $("#epData").value, kg, valida: $("#epVal").checked, nota: $("#epNota").value }, "Pesagem corrigida.");
};
$("#epExcluir").onclick = () => { if (confirm("Excluir esta pesagem?")) salvarPeso({ excluir: true }, "Pesagem excluída."); };
$("#epCancelar").onclick = () => $("#dlgPeso").close();

// Gráfico do peso: a animação espera o gráfico aparecer na tela.
const verPeso = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.remove("espera"); verPeso.unobserve(e.target); } }), { threshold: .4 });

async function carregarPeso(r) {
  if (!r) $$(".peso-svg").forEach((s) => s.classList.add("parado")); // o gráfico antigo não anima de novo enquanto o novo carrega
  try { r = r || await api("/api/peso"); } catch (e) { toast(e.message); return; }
  const ult = r.validas.at(-1);
  $("#pKg").textContent = ult ? fmt(ult[1], 1) : "–";
  $("#pUlt").textContent = ult ? `Última pesagem válida · ${ult[0].split("-").reverse().slice(0, 2).join("/")}` : "Sem pesagem válida";
  $("#imc").textContent = r.imc ? fmt(r.imc, 1) : "–";
  const okMeta = ult && r.meta_min && r.meta_max;
  show($("#metaBox"), !!okMeta);
  if (okMeta) {
    const kg = ult[1], lo = Math.min(kg, r.meta_min) - 2, hi = Math.max(kg, r.meta_max) + 1, pos = (x) => 100 * (x - lo) / (hi - lo);
    $("#mbA").textContent = fmt(kg, 1) + " kg";
    $("#mbB").textContent = `meta ${fmt(r.meta_min)} a ${fmt(r.meta_max)} kg`;
    $("#mbZone").style.left = pos(r.meta_min) + "%"; $("#mbZone").style.right = (100 - pos(r.meta_max)) + "%";
    $("#mbDot").style.left = pos(kg) + "%";
    $("#mbTxt").textContent = kg < r.meta_min ? `Faltam ${fmt(r.meta_min - kg, 1)} kg até o início da faixa` : kg <= r.meta_max ? "Dentro da faixa da meta" : "Acima da faixa da meta";
  }
  const alerta = /desatualizada|Sem pesagem|não ajustar/i.test(r.decisao);
  $("#decisao").className = "note " + (alerta ? "w" : "ok");
  $("#decisao").innerHTML = ICON_WARN + `<div>${esc(r.decisao)}</div>`;
  // semanas: pesagens válidas dos últimos 28 dias, até 4
  const lim = iso(Date.now() - 27 * 864e5);
  const rec = r.validas.filter(([d]) => d >= lim).slice(-4);
  $("#slotTxt").textContent = `${rec.length} de 4 semanas`;
  $("#slots").innerHTML = Array.from({ length: 4 }, (_, i) => rec[i]
    ? `<div class="slot on"><b class="num">${fmt(rec[i][1], 1)}</b>${rec[i][0].split("-").reverse().slice(0, 2).join("/")}</div>`
    : `<div class="slot">sem ${i + 1}</div>`).join("");
  pesagens = r.pesagens;
  const hist = r.pesagens.map((p, i) => [p, i]).reverse().map(([p, i]) => `
    <div class="item" style="grid-template-columns:1fr auto auto;cursor:pointer" data-peso="${i}" role="button" tabindex="0" aria-label="Editar ou excluir pesagem">
      <div><div class="n">${esc(p.data.split("-").reverse().join("/"))}</div><div class="mute" style="font-size:12px">${esc(p.nota)}</div></div>
      <div class="num" style="font-weight:700">${fmt(p.kg, 1)} kg</div>
      <span class="tag ${p.valida ? "ok" : "w"}">${p.valida ? "válida" : "não vale"}</span>
    </div>`).join("") || '<div class="mute">Nenhuma pesagem.</div>';
  $$(".plist").forEach((el) => el.innerHTML = hist);
  verPeso.disconnect();
  $$(".pgraf").forEach((el) => { el.innerHTML = graficoPeso(r); const s = el.querySelector("svg"); if (s) verPeso.observe(s); });
  perfil(r, ult);
}


// Gráfico de linha das pesagens válidas (aparece com 2 ou mais). Eixo X proporcional às datas.
function graficoPeso(r) {
  const v = r.validas;
  if (v.length < 2) return "";
  const W = 400, H = 190, L = 34, R = 8, T = 10, B = 24;
  const t = (d) => Date.parse(d + "T12:00:00Z");
  const t0 = t(v[0][0]), t1 = t(v.at(-1)[0]);
  const kgs = v.map((p) => p[1]).concat(r.meta_min ? [r.meta_min] : [], r.meta_max ? [r.meta_max] : []);
  const lo = Math.floor(Math.min(...kgs) - 1), hi = Math.ceil(Math.max(...kgs) + 1);
  const x = (d) => L + (W - L - R) * (t(d) - t0) / (t1 - t0);
  const y = (kg) => T + (H - T - B) * (hi - kg) / (hi - lo);
  const passo = hi - lo > 12 ? 4 : hi - lo > 6 ? 2 : 1;
  let g = "";
  for (let k = Math.ceil(lo / passo) * passo; k <= hi; k += passo)
    g += `<line x1="${L}" x2="${W - R}" y1="${y(k)}" y2="${y(k)}" stroke="var(--line)"/><text x="${L - 6}" y="${y(k) + 4}" text-anchor="end" font-size="13" fill="var(--mute)">${k}</text>`;
  const faixa = r.meta_min && r.meta_max ? `<rect x="${L}" width="${W - L - R}" y="${y(r.meta_max)}" height="${y(r.meta_min) - y(r.meta_max)}" fill="var(--lime-soft)"/><text x="${W - R - 4}" y="${y(r.meta_max) + 13}" text-anchor="end" font-size="13" fill="var(--on-soft)">meta</text>` : "";
  const pts = v.map(([d, kg]) => `${x(d).toFixed(1)},${y(kg).toFixed(1)}`).join(" ");
  const dm = (d) => d.split("-").reverse().slice(0, 2).join("/");
  // --t: parte da linha já desenhada ao chegar em cada ponto, de 0 a 1
  let soma = 0;
  const ate = v.map(([d, kg], i) => soma += i ? Math.hypot(x(d) - x(v[i - 1][0]), y(kg) - y(v[i - 1][1])) : 0);
  const marcas = v.map(([d, kg], i) => `<circle class="ponto" style="--t:${soma ? ate[i] / soma : 0}" cx="${x(d)}" cy="${y(kg)}" r="4" fill="var(--green)"/>`).join("");
  // área de toque: cada ponto responde até a metade do caminho para o vizinho
  const xs = v.map(([d]) => x(d));
  const toques = v.map(([d, kg], i) => {
    const a = i ? (xs[i - 1] + xs[i]) / 2 : L, b = i < v.length - 1 ? (xs[i] + xs[i + 1]) / 2 : W - R;
    const ant = i ? kg - v[i - 1][1] : null;
    const txt = `${d.split("-").reverse().join("/")}: ${fmt(kg, 1)} kg` + (ant == null ? "" : ` (${ant > 0 ? "+" : ""}${fmt(ant, 1)} kg desde a anterior)`);
    return `<rect class="toque" x="${a}" y="${T}" width="${Math.max(1, b - a)}" height="${H - T - B}" data-det="${esc(txt)}" role="button" tabindex="${i === v.length - 1 ? 0 : -1}" aria-label="${esc(txt)}"/>`;
  }).join("");
  const eixo = `<text x="${L}" y="${H - 8}" font-size="13" fill="var(--mute)">${dm(v[0][0])}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" font-size="13" fill="var(--mute)">${dm(v.at(-1)[0])}</text>`;
  const varia = v.at(-1)[1] - v[0][1];
  return `<svg class="peso-svg espera" viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Evolução do peso: de ${fmt(v[0][1], 1)} kg em ${dm(v[0][0])} a ${fmt(v.at(-1)[1], 1)} kg em ${dm(v.at(-1)[0])}">${faixa}${g}<polyline class="traco" pathLength="1" points="${pts}" fill="none" stroke="var(--green)" stroke-width="2.5" stroke-linejoin="round"/>${marcas}${eixo}${toques}</svg>
    <div class="ev-det" aria-live="polite">Toque no gráfico para ver cada pesagem.</div>
    <div class="mute" style="font-size:12px;margin:2px 0 8px">Só pesagens válidas. Variação no período: ${varia > 0 ? "+" : ""}${fmt(varia, 1)} kg.</div>`;
}

// Gráficos (peso e evolução): setas andam entre os pontos; Enter ou espaço escolhe.
document.addEventListener("keydown", (e) => {
  const t = e.target; if (!t.matches?.(".toque")) return;
  const todosT = [...t.parentNode.querySelectorAll(".toque")], i = todosT.indexOf(t);
  const vai = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: todosT.length - 1 }[e.key];
  if (vai != null) { e.preventDefault(); const n = todosT[vai]; if (n) { t.setAttribute("tabindex", -1); n.setAttribute("tabindex", 0); n.focus(); } }
  else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); t.dispatchEvent(new MouseEvent("click", { bubbles: true })); }
});
document.addEventListener("click", (e) => {
  const t = e.target.closest?.(".toque[data-det]"); if (!t) return;
  t.parentNode.querySelectorAll(".toque").forEach((x) => x.classList.toggle("sel", x === t));
  t.closest(".pgraf").querySelector(".ev-det").textContent = t.dataset.det;
});

// ------------------------------------------------------------ evolução
const evo = { n: 7, k: "kcal", linhas: false, sel: null, r: null, vez: 0 };
const ddmm = (d) => d.split("-").reverse().slice(0, 2).join("/");
const rotuloBarra = (b) => b.ini === b.fim ? `${DIAS[new Date(b.ini + "T12:00").getDay()]}, ${ddmm(b.ini)}` : `${ddmm(b.ini)} a ${ddmm(b.fim)}`;

const semTotal = (b) => b.ini === b.fim && evo.r.incompletos.includes(b.ini) ? "registro incompleto" : "sem registro";

async function carregarEvo() {
  const vez = ++evo.vez;
  $$("#evPeriodo button").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.n === evo.n));
  $("#evFrase").textContent = "Carregando…";
  $("#v-evo").setAttribute("aria-busy", "true");
  try {
    const r = await api(`/api/evolucao?n=${evo.n}`);
    if (vez !== evo.vez) return; // trocou de período enquanto carregava
    evo.r = r; evo.sel = null;
    renderEvo();
  } catch (e) {
    if (vez !== evo.vez) return;
    evo.r = null;
    ["#evGraf", "#evDet", "#evTab", "#evLeg"].forEach((s) => $(s).textContent = "");
    show($("#evFalta"), false); show($("#evAviso"), false);
    $("#evFrase").textContent = "Não foi possível carregar a evolução."; toast(e.message);
  } finally { if (vez === evo.vez) $("#v-evo").removeAttribute("aria-busy"); }
}

function renderEvo() {
  const { r, k } = evo; if (!r) return;
  const m = r.macros[k], { nome, u } = MACROS[k];
  $$("#evMacro button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.k === k));
  $("#evFrase").textContent = r.frases[k];
  $("#evLeg").textContent = (r.porSemana ? "Média por dia, a cada 7 dias" : "Total por dia") + (m.min != null ? ` · tracejado: mínimo de ${fmt(m.min)} ${u}` : "");
  $("#evTipo").textContent = evo.linhas ? "Ver em barras" : "Ver em linhas";
  $("#evFalta").textContent = r.falta; $("#evFalta").className = "note " + (r.falta.startsWith("Todos") ? "ok" : "w"); show($("#evFalta"), !!r.falta);
  const lista = (ds) => ds.slice(0, 5).map(ddmm).join(", ") + (ds.length > 5 ? ` e mais ${ds.length - 5}` : "");
  const av = [];
  if (r.naoBaixados.length) av.push(`Sem conexão: faltam neste aparelho ${lista(r.naoBaixados)}.`);
  if (r.comErro.length) av.push(`Fora da conta por erro no registro: ${lista(r.comErro)}.`);
  const inc = r.incompletos.length;
  if (inc) av.push(`${inc} dia${inc === 1 ? "" : "s"} fora da conta por registro incompleto, sem as calorias de tudo que foi comido (${lista(r.incompletos)}).`);
  $("#evAviso").textContent = av.join(" "); show($("#evAviso"), av.length > 0);
  $("#evGraf").innerHTML = graficoEvo(r, k);
  detalheEvo();
  $("#evTab").innerHTML = `<table class="det-ref ev-tab num" aria-label="Totais por período"><thead><tr><th scope="col">${r.porSemana ? "Semana" : "Dia"}</th><th scope="col">kcal</th><th scope="col">P</th><th scope="col">C</th><th scope="col">G</th></tr></thead><tbody>`
    + [...r.barras].reverse().map((b) => `<tr><th scope="row">${r.porSemana ? rotuloBarra(b) : ddmm(b.ini)}</th>${b.total ? ["kcal", "p", "c", "g"].map((x) => `<td>${fmt(b.total[x])}</td>`).join("") : `<td colspan="4" class="mute">${semTotal(b)}</td>`}</tr>`).join("") + "</tbody></table>";
}

function graficoEvo(r, k) {
  const { min } = r.macros[k], { nome, u } = MACROS[k], bs = r.barras, W = 400, H = 210, L = 40, R = 6, T = 12, B = 24;
  const max = Math.max(min || 0, ...bs.map((b) => b.total?.[k] || 0)) || 1;
  const base = 10 ** Math.floor(Math.log10(max / 4)), passo = [1, 2, 2.5, 5, 10].map((f) => f * base).find((p) => max / p <= 4), topo = Math.ceil(max / passo) * passo;
  const y = (v) => T + (H - T - B) * (1 - v / topo), slot = (W - L - R) / bs.length, cx = (i) => L + slot * (i + .5), lb = Math.min(28, slot * .7);
  let s = "";
  for (let i = 0; i <= Math.round(topo / passo); i++) s += `<line class="grade" x1="${L}" x2="${W - R}" y1="${y(i * passo)}" y2="${y(i * passo)}"/><text x="${L - 6}" y="${y(i * passo) + 4}" text-anchor="end">${fmt(i * passo, passo % 1 ? 1 : 0)}</text>`;
  const ini = Math.max(0, bs.findIndex((b) => b.total)), nAnim = bs.length - ini, t = (i) => (i - ini) / nAnim; // animação começa no primeiro dia com registro
  const cada = Math.ceil(bs.length / 7), abaixo = (b) => min != null && b.total[k] < min;
  bs.forEach((b, i) => {
    if ((bs.length - 1 - i) % cada === 0) s += `<text x="${cx(i)}" y="${H - 6}" text-anchor="middle">${ddmm(b.fim)}</text>`;
    if (!b.total) return;
    const v = b.total[k], cls = abaixo(b) ? "abaixo" : "ok";
    if (evo.linhas) {
      if (bs[i - 1]?.total) s += `<line class="traco" pathLength="1" style="--t:${t(i - 1)}" x1="${cx(i - 1)}" y1="${y(bs[i - 1].total[k])}" x2="${cx(i)}" y2="${y(v)}"/>`; // dia vazio interrompe a linha
    } else s += `<rect class="barra ${cls}" style="--t:${t(i)}" x="${cx(i) - lb / 2}" y="${y(v)}" width="${lb}" height="${y(0) - y(v)}" rx="${Math.min(4, lb / 3)}"/>`;
  });
  if (evo.linhas) bs.forEach((b, i) => { if (b.total) s += `<circle class="barra ${abaixo(b) ? "abaixo" : "ok"}" style="--t:${t(i)}" cx="${cx(i)}" cy="${y(b.total[k])}" r="${slot < 20 ? 3.5 : 5}"/>`; });
  if (min != null) s += `<line class="minimo" x1="${L}" x2="${W - R}" y1="${y(min)}" y2="${y(min)}"/>`;
  s += bs.map((b, i) => `<rect class="toque" data-ev="${i}" x="${L + slot * i}" y="${T}" width="${slot}" height="${H - T - B}" role="button" tabindex="${i === bs.length - 1 ? 0 : -1}" aria-label="${rotuloBarra(b)}: ${b.total ? `${fmt(b.total[k])} ${u}${abaixo(b) ? ", abaixo do mínimo" : ""}` : semTotal(b)}"/>`).join("");
  return `<svg class="ev-svg num" style="--n:${nAnim}" viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Gráfico de ${nome}, últimos ${r.n} dias. Use as setas para andar.">${s}</svg>`;
}

function detalheEvo() {
  const b = evo.r?.barras[evo.sel], el = $("#evDet");
  $$("#evGraf .toque").forEach((t) => t.classList.toggle("sel", +t.dataset.ev === evo.sel));
  if (!b) { el.textContent = "Toque no gráfico para ver os números."; return; }
  const um = b.ini === b.fim, t = b.total;
  el.innerHTML = `<div style="min-width:0"><b>${rotuloBarra(b)}</b><div class="num">${t ? `${fmt(t.kcal)} kcal · ${fmt(t.p)} P · ${fmt(t.c)} C · ${fmt(t.g)} G` : semTotal(b)}</div>${um || !t ? "" : `<div>média de ${b.registrados} dia${b.registrados === 1 ? "" : "s"} registrado${b.registrados === 1 ? "" : "s"}</div>`}</div>`
    + (um ? `<button class="pill line" data-abre="${b.ini}">Abrir dia</button>` : "");
}
$("#evPeriodo").addEventListener("click", (e) => { const b = e.target.closest("[data-n]"); if (b) { evo.n = +b.dataset.n; carregarEvo(); } });
$("#evMacro").addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) { evo.k = b.dataset.k; renderEvo(); } });
$("#evTipo").onclick = () => { evo.linhas = !evo.linhas; renderEvo(); };
$("#evGraf").addEventListener("click", (e) => { const t = e.target.closest("[data-ev]"); if (t) { evo.sel = +t.dataset.ev; detalheEvo(); } });
$("#evDet").addEventListener("click", (e) => { const b = e.target.closest("[data-abre]"); if (b) { ir("hoje"); carregar(b.dataset.abre); } });

// ------------------------------------------------------------ dados para o IMC
const classeImc = (v) => v < 18.5 ? "abaixo do peso" : v < 25 ? "faixa normal" : v < 30 ? "sobrepeso" : "obesidade";
function perfil(r, ult) {
  if (r.altura_m && document.activeElement !== $("#fAlt")) $("#fAlt").value = fmt(r.altura_m, 2);
  if (r.nascimento && document.activeElement !== $("#fNasc")) $("#fNasc").value = r.nascimento;
  $("#fIdade").textContent = r.idade != null ? `${r.idade} anos` : "idade ?";
  const h = r.altura_m;
  $("#fImc").textContent = ult && h ? fmt(ult[1] / h / h, 1) : "–";
  $("#fClasse").textContent = ult && h ? classeImc(ult[1] / h / h) : "sem pesagem";
  if (h && r.meta_min && r.meta_max) {
    $("#fImcMeta").textContent = `${fmt(r.meta_min / h / h, 1)} a ${fmt(r.meta_max / h / h, 1)}`;
    $("#fMetaKg").textContent = `${fmt(r.meta_min)} a ${fmt(r.meta_max)} kg`;
  }
  $("#fRef").textContent = ult
    ? `Peso usado: ${fmt(ult[1], 1)} kg de ${ult[0].split("-").reverse().join("/")}` + (r.dias_desde > 10 ? `, há ${r.dias_desde} dias. Não é recente: pese em jejum para atualizar o IMC.` : ".")
    : "Sem pesagem válida: o IMC aparece depois da primeira.";
}
$("#fSalvar").onclick = async () => {
  const alt = parseNum($("#fAlt").value);
  if (!alt || alt < 1 || alt > 2.5) { toast("Altura em metros, ex.: 1,75."); return; }
  if (!$("#fNasc").value) { toast("Informe a data de nascimento."); return; }
  try { await carregarPeso(await api("/api/perfil", { data: hojeISO(), altura_m: alt, nascimento: $("#fNasc").value })); toast("Dados salvos."); }
  catch (e) { toast(e.message); }
};

// ------------------------------------------------------------ alimento novo (fonte obrigatória; TBCA ou rótulo)
$("#abrirNovo").onclick = () => {
  const box = $("#boxNovo"); const abrir = box.classList.contains("hide");
  show(box, abrir);
  if (abrir) { $("#nNome").value = $("#busca").value.trim(); $("#nNome").focus(); }
};
$("#salvarNovo").onclick = async () => {
  const v = (id) => $(id).value.trim();
  if (!v("#nNome") || !v("#nk") || !v("#nFonte")) { toast("Nome, kcal e fonte são obrigatórios."); return; }
  const btn = $("#salvarNovo"); btn.disabled = true;
  try {
    const f = await api("/api/alimento", { nome: v("#nNome"), base: $("#nBase").value, origem: $("#nOrig").value, fonte: v("#nFonte"),
      kcal: v("#nk"), p: v("#np"), c: v("#nc"), g: v("#ng") });
    toast(store.estado().pendentes ? "Cadastrado neste aparelho; envio quando a conexão voltar." : `Cadastrado: ${f.nome}.`, 4500);
    ["#nNome", "#nk", "#np", "#nc", "#ng", "#nFonte"].forEach((s) => $(s).value = "");
    show($("#boxNovo"), false);
    escolhido = f; $("#busca").value = f.nome; show($("#resultados"), false);
    $("#aun").textContent = UN[f.base]; if (f.base === "un" && !parseNum($("#aqtd").value)) $("#aqtd").value = "1";
    origemUI(); previa(); $("#aqtd").focus();
  } catch (e) { toast(e.message, 6000); }
  finally { btn.disabled = false; }
};

// PC: Enter na busca escolhe o primeiro resultado; Enter na quantidade adiciona
$("#busca").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); setTimeout(() => $("#resultados .res:not(:disabled)")?.click(), 200); $("#aqtd").focus(); } });
$("#aqtd").addEventListener("keydown", (e) => { if (e.key === "Enter" && !$("#addBtn").disabled) $("#addBtn").click(); });
$("#padd").onclick = async () => {
  const kg = parseNum($("#pkg").value);
  if (!kg || kg < 30 || kg > 250) { toast("Peso inválido."); return; }
  $("#padd").disabled = true;
  try { await carregarPeso(await api("/api/peso", { data: $("#pdata").value, kg, valida: $("#pval").checked, nota: $("#pnota").value })); $("#pkg").value = ""; $("#pnota").value = ""; toast("Pesagem salva."); }
  catch (e) { toast(e.message); }
  $("#padd").disabled = false;
};

// ------------------------------------------------------------ editar item (alimento e quantidade)
let edAlvo = null, edNovo = null, edLista = [];
async function abrirEdicao(idx, item) {
  const m = estado.analise.refeicoes.find((r) => r.idx === idx); const it = m?.itens[item];
  if (!it) return;
  edAlvo = { idx, item, it }; edNovo = null;
  $("#edAtual").textContent = `${m.nome}: ${it.nome}`;
  $("#edBusca").value = ""; show($("#edRes"), false);
  $("#edQtd").value = it.erro ? "" : String(it.qtd).replace(".", ",");
  $("#edUn").textContent = it.unidade || "g";
  const av = it.avulso;
  show($("#edVals"), !!av);
  if (av) {
    $("#edBase").textContent = av.base === "un" ? "por unidade" : "por 100 g";
    $("#edFonte").textContent = av.fonte || "";
    [["#evk", "kcal"], ["#evp", "p"], ["#evc", "c"], ["#evg", "g"]].forEach(([sel, k]) => { $(sel).value = av[k] == null ? "" : String(av[k]).replace(".", ","); });
  }
  show($("#edComp"), false); show($("#edMac"), true);
  edMacros();
  $("#dlgEd").returnValue = ""; $("#dlgEd").showModal();
  if (!todos.length) try { todos = await api("/api/alimentos"); } catch {}
}
// Macros do item na quantidade digitada (ou do alimento escolhido na troca).
// Quantidade do alimento novo que iguala o item atual no que foi escolhido (arredonda para cima).
let edFoco = "kcal";
function edEquivalente() {
  const it = edAlvo.it, alvo = it[edFoco], x = edNovo[edFoco];
  if ((it.faltando || []).includes(edFoco) || !(alvo > 0) || !(x > 0)) return null;
  const q = alvo * (edNovo.base === "un" ? 1 : 100) / x;
  return edNovo.base === "un" ? Math.ceil(q * 10 - 1e-9) / 10 : Math.ceil(q - 1e-9);
}
function edAplicarEquivalente() {
  const q = edEquivalente();
  if (q != null) $("#edQtd").value = String(q).replace(".", ",");
  else if (UN[edNovo.base] !== edAlvo.it.unidade) $("#edQtd").value = "";
  edMacros();
}
$("#edIgual").addEventListener("click", (e) => {
  const b = e.target.closest("[data-k]"); if (!b || !edNovo) return;
  edFoco = b.dataset.k; edAplicarEquivalente();
});
function edComparar(novo) {
  const it = edAlvo?.it, trocando = !!(edNovo && it && edNovo.id !== it.ref);
  show($("#edComp"), trocando); show($("#edMac"), !trocando);
  if (!trocando) return;
  const q = parseNum($("#edQtd").value), un = UN[edNovo.base], nomes = { kcal: "as mesmas calorias", p: "a mesma proteína", c: "o mesmo carboidrato", g: "a mesma gordura" };
  $$("#edIgual button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.k === edFoco));
  const curto = (n) => n.split(/[\s,]+/)[0];
  $("#edTroca").innerHTML = `<div class="cmp-cards">
    <div><small>Sai</small><b class="num">${fmt(it.qtd, 1)} ${esc(it.unidade)}</b><span>${esc(it.nome)}</span></div>
    <span aria-hidden="true">→</span>
    <div><small>Entra</small><b class="num">${q == null ? "?" : fmt(q, 1)} ${un}</b><span>${esc(edNovo.nome)}</span></div></div>`;
  const linhas = [["Calorias", "kcal", "kcal", 0], ["Proteína", "p", "g", 1], ["Carbo", "c", "g", 1], ["Gordura", "g", "g", 1]].map(([rot, k, u, d], i) => {
    const x = (it.faltando || []).includes(k) ? null : it[k], y = novo[i];
    let chip = "?";
    if (x != null && y != null) {
      const dif = y - x, igual = Math.abs(dif) < (d ? 0.3 : 3);
      chip = igual ? '<span class="chip-d ig">igual</span>' : `<span class="chip-d ${dif > 0 ? "up" : "dn"}">${dif > 0 ? "▲" : "▼"} ${fmt(Math.abs(dif), d)}</span>`;
    }
    return `<tr><th scope="row">${rot} <span class="u">${u}</span></th><td>${x == null ? "?" : fmt(x, d)}</td><td>${y == null ? "?" : fmt(y, d)}</td><td>${chip}</td></tr>`;
  }).join("");
  $("#edTab").innerHTML = `<thead><tr><th scope="col">Nutriente</th><th scope="col">${esc(curto(it.nome))}</th><th scope="col">${esc(curto(edNovo.nome))}</th><th scope="col">Diferença</th></tr></thead><tbody>${linhas}</tbody>`;
  $("#edNota").textContent = edEquivalente() == null
    ? `Não dá para igualar: um dos dois não tem esse valor. Digite a quantidade.`
    : `Quantidade sugerida para dar ${nomes[edFoco]}. Você ainda pode mudar antes de salvar.`;
}
function edMacros() {
  if (!edAlvo) return;
  const q = parseNum($("#edQtd").value), it = edAlvo.it, K = ["kcal", "p", "c", "g"];
  let v = K.map(() => null);
  if (q != null && q >= 0) {
    if (edNovo && edNovo.id !== it.ref) v = K.map((k) => edNovo[k] == null ? null : edNovo[k] * q / (edNovo.base === "un" ? 1 : 100));
    else if (it.avulso) {
      const inp = { kcal: "#evk", p: "#evp", c: "#evc", g: "#evg" };
      v = K.map((k) => { const x = parseNum($(inp[k]).value); return x == null ? null : x * q / (it.avulso.base === "un" ? 1 : 100); });
    } else if (it.qtd > 0 && !it.erro) v = K.map((k) => (it.faltando || []).includes(k) ? null : it[k] * q / it.qtd);
  }
  $$("#edMac b").forEach((b, i) => b.textContent = v[i] == null ? "?" : fmt(v[i], i ? 1 : 0));
  edComparar(v);
}
["#edQtd", "#evk", "#evp", "#evc", "#evg"].forEach((s) => $(s).addEventListener("input", edMacros));
$("#edBusca").addEventListener("input", () => {
  const n = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = n($("#edBusca").value.trim());
  if (!q) { show($("#edRes"), false); return; }
  edLista = todos.filter((f) => f.status !== "pendente" && n(f.nome + " " + f.id).includes(q)).slice(0, 6);
  $("#edRes").innerHTML = edLista.length ? edLista.map((f, i) => `<button type="button" class="res ${edNovo?.id === f.id ? "sel" : ""}" data-i="${i}"><span class="t"><b>${esc(f.nome)}</b><span>${fmt(f.kcal)} kcal por ${f.base === "un" ? "unidade" : f.base.replace("100", "100 ")}</span></span></button>`).join("")
    : '<div class="mute" style="padding:8px;font-size:13px">Nada encontrado. Cadastre em Alimentos.</div>';
  show($("#edRes"), true);
});
$("#edRes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-i]"); if (!b) return;
  edNovo = edLista[+b.dataset.i];
  $("#edBusca").value = edNovo.nome; show($("#edRes"), false);
  $("#edUn").textContent = UN[edNovo.base];
  // Carboidrato e proteína: já escolhe o que faz sentido igualar.
  edFoco = edAlvo.it.p > 0 && edAlvo.it.p * 4 / edAlvo.it.kcal >= 0.3 ? "p" : "kcal";
  if (edNovo.id !== edAlvo.it.ref) edAplicarEquivalente();
  else { $("#edQtd").value = String(edAlvo.it.qtd).replace(".", ","); edMacros(); }
});
$("#dlgEd").addEventListener("close", async () => {
  if ($("#dlgEd").returnValue !== "ok" || !edAlvo) return;
  const q = parseNum($("#edQtd").value);
  if (q == null || q < 0) { toast("Quantidade inválida."); return; }
  const { idx, item } = edAlvo;
  if (edNovo && edNovo.id !== edAlvo.it.ref) await acao("/api/trocar", { idx, item, ref: edNovo.id, qtd: q });
  else {
    const av = edAlvo.it.avulso;
    if (av) {
      const v = { kcal: parseNum($("#evk").value), p: parseNum($("#evp").value), c: parseNum($("#evc").value), g: parseNum($("#evg").value) };
      if (v.kcal == null) { toast("kcal é obrigatório."); return; }
      if (["kcal", "p", "c", "g"].some((k) => (v[k] ?? null) !== (av[k] ?? null)) && !(await acao("/api/valores", { idx, item, valores: v }))) return;
    }
    if (q !== edAlvo.it.qtd) await acao("/api/qtd", { idx, item, qtd: q });
  }
});
$("#edExcluir").onclick = () => {
  if (!edAlvo || !confirm(`Excluir "${edAlvo.it.nome}"?`)) return;
  const { idx, item } = edAlvo;
  $("#dlgEd").close("cancel");
  acao("/api/remover", { idx, item });
};
$("#edCancelar").onclick = () => $("#dlgEd").close("cancel");
$("#alimNovo").onclick = () => { ir("add"); show($("#boxNovo"), true); $("#nNome").focus(); };

// ------------------------------------------------------------ alimentos
let todos = [];
async function carregarAlim() { try { todos = await api("/api/alimentos"); filtrar(); } catch (e) { toast(e.message); } }
function filtrar() {
  const n = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const q = n($("#abusca").value);
  $("#alist").innerHTML = todos.filter((f) => n(f.nome + " " + f.id).includes(q)).map((f) => `
    <div class="card" style="padding:14px 16px;display:flex;flex-direction:column;gap:6px">
      <div class="row between" style="align-items:flex-start"><b style="font-size:15px">${esc(f.nome)}</b>
        <span class="tag ${f.status === "ok" ? "ok" : f.status === "marca" ? "w" : "e"}">${f.status === "marca" ? "marca?" : esc(f.status)}</span></div>
      <div class="num" style="font-size:14px">${fmt(f.kcal)} kcal · ${fmt(f.p, 1)} P · ${fmt(f.c, 1)} C · ${fmt(f.g, 1)} G <span class="mute">por ${f.base === "un" ? "unidade" : f.base.replace("100", "100 ")}</span></div>
      <div class="mute" style="font-size:12px">${esc(f.origem)} · ${esc(f.fonte)} · <code>${esc(f.id)}</code></div>
    </div>`).join("");
}
$("#abusca").addEventListener("input", filtrar);

// ------------------------------------------------------------ trocas (calculadas pelo motor com o catálogo)
let tAlvo = null, tLista = [];
const segAlim = (trocasOn) => {
  $("#segTrocas").setAttribute("aria-selected", trocasOn); $("#segLista").setAttribute("aria-selected", !trocasOn);
  show($("#boxTrocas"), trocasOn); show($("#boxLista"), !trocasOn);
};
$("#segTrocas").onclick = () => segAlim(true);
$("#segLista").onclick = () => segAlim(false);
const nrm = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
$("#tBusca").addEventListener("input", () => {
  const q = nrm($("#tBusca").value.trim());
  if (!q) { show($("#tRes"), false); return; }
  const pal = q.split(/\s+/);
  tLista = todos.filter((f) => f.status !== "pendente" && pal.every((w) => nrm(f.nome + " " + f.id).includes(w))).slice(0, 6);
  $("#tRes").innerHTML = tLista.length ? tLista.map((f, i) => `<button type="button" class="res" data-i="${i}"><span class="t"><b>${esc(f.nome)}</b><span>${fmt(f.kcal)} kcal · ${fmt(f.p, 1)} P por ${f.base === "un" ? "unidade" : f.base.replace("100", "100 ")}</span></span></button>`).join("")
    : '<div class="mute" style="padding:8px;font-size:13px">Nada encontrado. Cadastre em "Adicionar › Cadastrar alimento novo".</div>';
  show($("#tRes"), true);
});
$("#tRes").addEventListener("click", (e) => {
  const b = e.target.closest("[data-i]"); if (!b) return;
  tAlvo = tLista[+b.dataset.i];
  $("#tBusca").value = tAlvo.nome; show($("#tRes"), false);
  const un = UN[tAlvo.base]; $("#tUn").textContent = un;
  if (un === "un") $("#tQtd").value = "1"; else if (!parseNum($("#tQtd").value) || $("#tUn").dataset.un === "un") $("#tQtd").value = "100";
  $("#tUn").dataset.un = un;
  calcTrocas();
});
["#tQtd", "#tFoco"].forEach((s) => $(s).addEventListener(s === "#tQtd" ? "input" : "change", () => tAlvo && calcTrocas()));
async function calcTrocas() {
  const q = parseNum($("#tQtd").value);
  if (!q || q <= 0) { $("#tOut").innerHTML = ""; return; }
  let r;
  try { r = await api(`/api/trocas?ref=${encodeURIComponent(tAlvo.id)}&qtd=${q}&foco=${$("#tFoco").value}`); }
  catch (e) { $("#tOut").innerHTML = `<div class="note w">${ICON_WARN}<div>${esc(e.message)}</div></div>`; return; }
  const o = r.origem, fp = r.foco === "p";
  const q1 = (x) => `${fmt(x.qtd, x.unidade === "un" ? 1 : 0)} ${x.unidade}`;
  const sinal = (d) => Math.abs(d) < 0.5 ? "igual" : `${d > 0 ? "+" : "−"}${fmt(Math.abs(d))} kcal`;
  $("#tOut").innerHTML = `
    <div class="card" style="display:flex;flex-direction:column;gap:6px">
      <div class="mute" style="font-size:12px">Trocando por ${fp ? "proteína" : "calorias"}</div>
      <b>${q1(o)} de ${esc(o.nome)}</b>
      <div class="num" style="font-size:14px">${fmt(o.kcal)} kcal · ${fmt(o.p, 1)} P · ${fmt(o.c, 1)} C · ${fmt(o.g, 1)} G</div>
    </div>
    ${r.lista.length ? `<div class="card" style="padding:6px 16px">${r.lista.map((l) => `
      <div class="item" style="grid-template-columns:1fr auto">
        <div style="min-width:0"><div class="n">${esc(l.nome)}${l.status === "marca" ? ' <span class="tag w">marca?</span>' : ""}</div>
          <div class="mute num" style="font-size:12px">${fmt(l.p, 1)} P · ${fmt(l.c, 1)} C · ${fmt(l.g, 1)} G${l.faltando.length ? ` · sem ${esc(l.faltando.join(", ").toUpperCase())}` : ""}</div></div>
        <div class="num" style="text-align:right"><b>${q1(l)}</b><div class="mute" style="font-size:12px">${fmt(l.kcal)} kcal · ${sinal(l.dkcal)}</div></div>
      </div>`).join("")}</div>` : '<div class="mute">Nenhum alimento cadastrado do mesmo tipo.</div>'}
    <p class="mute" style="font-size:12px;margin:0 4px">Quantidades arredondadas para cima. Lembre das regras de metas.md (ex.: no máximo 1 ovo inteiro + 2 claras por refeição).</p>`;
}

// ------------------------------------------------------------ aparência (tema.js já aplicou o tema antes da tela aparecer)
const marcarTema = () => $$("#tema button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.temaOp === temaDieta.ler()));
$("#tema").addEventListener("click", (e) => { const b = e.target.closest("[data-tema-op]"); if (b) { temaDieta.escolher(b.dataset.temaOp); marcarTema(); } });
marcarTema();
// Botão do topo: mostra o sol no escuro e a lua no claro (o CSS escolhe qual).
const SVG_TEMA = 'aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
$$(".tema-btn").forEach((b) => {
  b.innerHTML = `<svg class="sol" ${SVG_TEMA}><circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4"/></svg><svg class="lua" ${SVG_TEMA}><path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.2 8.2 0 1 0 10.2 10.2z"/></svg>`;
  b.onclick = () => { temaDieta.escolher(document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro"); marcarTema(); };
});

$("#pdata").value = hojeISO();
registrarSW("../sw.js", ["./", "index.html", "app.js", "app.css", "tema.js", "motor.js", "servico.js", "evolucao.js", "manifest.webmanifest", "bouffe-180.png", "bouffe-192.png", "bouffe-512.png",
  "../lib/md.js", "../lib/storage.js", "../lib/conexao.js", "../lib/pwa.js"]);
if (conexao) { iniciarDados(); carregar(diaISO()); } else mostrarLogin();
