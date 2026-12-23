// Armazenamento dos arquivos markdown num repositório GitHub (ou na memória, para testes),
// com cache local e fila de operações para quando não houver conexão.
// Genérico: não sabe nada de dieta ou treino. O app registra as operações (texto -> texto).

export class ConflitoErro extends Error {
  constructor(msg = "o arquivo mudou em outro aparelho; recarreguei a versão mais nova") { super(msg); this.name = "ConflitoErro"; }
}
export class SemConexaoErro extends Error {
  constructor(msg = "sem conexão") { super(msg); this.name = "SemConexaoErro"; }
}
export class AuthErro extends Error {
  constructor(msg = "token recusado pelo GitHub (expirado, revogado ou sem acesso ao repositório)") { super(msg); this.name = "AuthErro"; }
}

// ---------------------------------------------------------------- base64 UTF-8

export function paraBase64(texto) {
  const bytes = new TextEncoder().encode(texto);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function deBase64(b64) {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

const caminhoUrl = (path) => path.split("/").map(encodeURIComponent).join("/");

// ---------------------------------------------------------------- GitHub

/**
 * Lê e grava pela API de conteúdo do GitHub. Cada gravação manda o sha da versão lida;
 * se outro aparelho gravou antes, o GitHub recusa (409) e lançamos ConflitoErro.
 */
export class GitHubStorage {
  constructor({ owner, repo, token, branch = "main", apiBase = "https://api.github.com", fetch: f } = {}) {
    if (!owner || !repo || !token) throw new Error("faltam owner, repo ou token");
    Object.assign(this, { owner, repo, token, branch, apiBase: apiBase.replace(/\/$/, "") });
    this._fetch = f || globalThis.fetch.bind(globalThis);
  }

  _url(path) {
    return `${this.apiBase}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/contents/${caminhoUrl(path)}`;
  }

  async _req(url, opts = {}) {
    let r;
    try {
      r = await this._fetch(url, {
        ...opts,
        cache: "no-store",
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${this.token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          ...(opts.body ? { "Content-Type": "application/json" } : {}),
          ...(opts.headers || {}),
        },
      });
    } catch {
      throw new SemConexaoErro();
    }
    if (r.status === 401) throw new AuthErro();
    if (r.status === 403 && r.headers.get("x-ratelimit-remaining") === "0") throw new Error("limite de pedidos do GitHub atingido; tente em alguns minutos");
    if (r.status === 403) throw new AuthErro("o token não tem permissão para este repositório (precisa de Contents: leitura e escrita)");
    if (r.status >= 500) throw new SemConexaoErro(`GitHub indisponível (${r.status})`);
    return r;
  }

  /** Devolve { texto, sha } ou null se o arquivo não existe. */
  async ler(path) {
    const r = await this._req(`${this._url(path)}?ref=${encodeURIComponent(this.branch)}`);
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`erro ${r.status} ao ler ${path}`);
    const j = await r.json();
    if (Array.isArray(j) || j.type !== "file") throw new Error(`${path} não é um arquivo`);
    if (j.content === "" && j.size > 0) throw new Error(`${path} é grande demais para a API (> 1 MB)`);
    return { texto: deBase64(j.content).replace(/\r\n?/g, "\n"), sha: j.sha };
  }

  /** Grava; sha=null só para criar arquivo novo. Devolve o novo sha. */
  async gravar(path, texto, sha, mensagem) {
    const body = { message: mensagem || `atualiza ${path}`, content: paraBase64(texto), branch: this.branch };
    if (sha) body.sha = sha;
    const r = await this._req(this._url(path), { method: "PUT", body: JSON.stringify(body) });
    if (r.status === 409 || r.status === 422) throw new ConflitoErro();
    if (r.status === 404) throw new AuthErro("repositório não encontrado ou sem acesso");
    if (!r.ok) throw new Error(`erro ${r.status} ao gravar ${path}`);
    const j = await r.json();
    return j.content.sha;
  }

  /** Lista os arquivos de uma pasta: [{ nome, path, sha }]. Pasta ausente = []. */
  async listar(dir) {
    const r = await this._req(`${this._url(dir)}?ref=${encodeURIComponent(this.branch)}`);
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(`erro ${r.status} ao listar ${dir}`);
    const j = await r.json();
    if (!Array.isArray(j)) return [];
    return j.filter((e) => e.type === "file").map((e) => ({ nome: e.name, path: e.path, sha: e.sha }));
  }

  /** Confere se o token abre o repositório. */
  async testar() {
    const r = await this._req(`${this.apiBase}/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`);
    if (r.status === 404) throw new AuthErro("repositório não encontrado (ou o token não tem acesso a ele)");
    if (!r.ok) throw new Error(`erro ${r.status} ao abrir o repositório`);
    const j = await r.json();
    if (j.permissions && !j.permissions.push) throw new AuthErro("o token só pode ler; precisa de Contents: leitura e escrita");
    return true;
  }
}

// ---------------------------------------------------------------- memória (testes)

/** Mesma interface do GitHubStorage, guardando tudo num Map. */
export class MemoriaStorage {
  constructor(arquivos = {}) {
    this.arquivos = new Map();
    this.offline = false;
    this.gravacoes = 0;
    this._n = 0;
    for (const [p, t] of Object.entries(arquivos)) this.arquivos.set(p, { texto: t, sha: this._novoSha() });
  }
  _novoSha() { return `sha${++this._n}`; }
  _rede() { if (this.offline) throw new SemConexaoErro(); }
  async ler(path) { this._rede(); const a = this.arquivos.get(path); return a ? { ...a } : null; }
  async gravar(path, texto, sha) {
    this._rede();
    const a = this.arquivos.get(path);
    if ((a && a.sha !== sha) || (!a && sha)) throw new ConflitoErro();
    const novo = { texto, sha: this._novoSha() };
    this.arquivos.set(path, novo);
    this.gravacoes++;
    return novo.sha;
  }
  async listar(dir) {
    this._rede();
    const pre = dir.replace(/\/$/, "") + "/";
    return [...this.arquivos.entries()]
      .filter(([p]) => p.startsWith(pre) && !p.slice(pre.length).includes("/"))
      .map(([p, a]) => ({ nome: p.slice(pre.length), path: p, sha: a.sha }))
      .sort((a, b) => (a.nome < b.nome ? -1 : 1));
  }
  async testar() { this._rede(); return true; }
  /** Simula outro aparelho gravando. */
  externo(path, texto) { this.arquivos.set(path, { texto, sha: this._novoSha() }); }
}

// ---------------------------------------------------------------- cache + fila offline

/** Persistência simples em localStorage (ou um objeto com getItem/setItem/removeItem). */
export class Persistencia {
  constructor(chave, area = globalThis.localStorage) { this.chave = chave; this.area = area; }
  carregar() { try { return JSON.parse(this.area?.getItem(this.chave) || "null"); } catch { return null; } }
  salvar(v) { this.area?.setItem(this.chave, JSON.stringify(v)); }
  apagar() { this.area?.removeItem(this.chave); }
}

/**
 * Envolve um storage remoto. Lê do remoto quando há conexão e guarda cópia local.
 * Escritas são operações registradas pelo app: ops[tipo](textoAtual, args, ctx) -> novoTexto.
 * Sem conexão, a operação entra na fila e é aplicada sobre a cópia local; ao voltar a conexão,
 * cada operação é reaplicada sobre a versão MAIS NOVA do arquivo no GitHub (não sobre a cópia velha).
 * Se o arquivo mudou entre ler e gravar, lê de novo e reaplica uma vez; se ainda assim conflitar,
 * avisa (ConflitoErro) e o app recarrega.
 *
 * ctx dado às operações: { ler(path) -> texto|null } para arquivos de apoio (ex.: tabela de alimentos).
 */
export class StorageOffline {
  constructor({ remoto, ops, persistencia = null, mensagem = (op) => `${op.tipo}: ${op.arquivo}` }) {
    this.remoto = remoto;
    this.ops = ops;
    this.mensagem = mensagem;
    this.p = persistencia;
    const s = this.p?.carregar() || {};
    this.cache = s.cache || {};       // path -> { texto, sha } (versão do remoto)
    this.listas = s.listas || {};     // dir -> [{ nome, path, sha }]
    this.fila = s.fila || [];         // [{ id, tipo, arquivo, args, criado }]
    this.rejeitadas = s.rejeitadas || []; // [{ op, motivo }]
    this.online = true;
    this._ouvintes = new Set();
    this._sync = null;
  }

  _salvar() {
    this.p?.salvar({ cache: this.cache, listas: this.listas, fila: this.fila, rejeitadas: this.rejeitadas });
    this._avisar();
  }

  ouvir(fn) { this._ouvintes.add(fn); return () => this._ouvintes.delete(fn); }
  _avisar() { for (const fn of this._ouvintes) { try { fn(this.estado()); } catch { /* ouvinte com erro não para o app */ } } }
  estado() { return { online: this.online, pendentes: this.fila.length, rejeitadas: this.rejeitadas.slice(), sincronizando: !!this._sync }; }

  _marcarOnline(v) { if (this.online !== v) { this.online = v; this._avisar(); } }

  /** Texto local = versão do remoto em cache + operações da fila ainda não enviadas. */
  async _local(path) {
    let texto = this.cache[path]?.texto ?? null;
    for (const op of this.fila) {
      if (op.arquivo !== path) continue;
      try { texto = await this.ops[op.tipo](texto, op.args, this._ctxLocal()); } catch { /* aparece na sincronização */ }
    }
    return texto;
  }

  _ctxLocal() { return { ler: (p) => this._local(p) }; }
  _ctxRemoto() { return { ler: (p) => this._lerRemoto(p).then((x) => x?.texto ?? null) }; }

  async _lerRemoto(path) {
    const r = await this.remoto.ler(path);
    if (r) this.cache[path] = r; else delete this.cache[path];
    return r;
  }

  /** Lê um arquivo: do GitHub se possível, senão da cópia local. Devolve texto ou null. */
  async ler(path) {
    if (this.fila.length) await this.sincronizar().catch(() => {});
    if (!this.fila.length) {
      try {
        const r = await this._lerRemoto(path);
        this._marcarOnline(true);
        this._salvar();
        return r?.texto ?? null;
      } catch (e) {
        if (!(e instanceof SemConexaoErro)) throw e;
        this._marcarOnline(false);
      }
    }
    return this._local(path);
  }

  /** Lê vários arquivos em paralelo: { path: texto|null }. */
  async lerVarios(paths) {
    const vals = await Promise.all(paths.map((p) => this.ler(p)));
    return Object.fromEntries(paths.map((p, i) => [p, vals[i]]));
  }

  /**
   * Lê arquivos de uma pasta baixando só os que mudaram (compara o sha da lista com o da cópia local).
   * Devolve { nome: texto } dos que existem; texto null = existe, mas não está neste aparelho (sem conexão).
   */
  async lerDaPasta(dir, nomes) {
    if (this.fila.length) await this.sincronizar().catch(() => {});
    const existem = new Set(await this.listar(dir));
    const alvo = nomes.filter((n) => existem.has(n)), pre = dir.replace(/\/$/, "") + "/";
    if (this.online && !this.fila.length) {
      const shas = new Map((this.listas[dir] || []).map((e) => [e.nome, e.sha]));
      const baixar = alvo.filter((n) => !this.cache[pre + n] || this.cache[pre + n].sha !== shas.get(n));
      const um = async () => { while (baixar.length && this.online) await this._lerRemoto(pre + baixar.shift()); };
      try { await Promise.all(Array.from({ length: 6 }, um)); } // 6 por vez, para não disparar dezenas de pedidos juntos
      catch (e) {
        if (!(e instanceof SemConexaoErro)) throw e;
        this._marcarOnline(false);
      }
      this._salvar();
    }
    return Object.fromEntries(await Promise.all(alvo.map(async (n) => [n, await this._local(pre + n)])));
  }

  async listar(dir) {
    if (!this.fila.length) {
      try {
        const l = await this.remoto.listar(dir);
        this.listas[dir] = l;
        this._marcarOnline(true);
        this._salvar();
        return l.map((e) => e.nome);
      } catch (e) {
        if (!(e instanceof SemConexaoErro)) throw e;
        this._marcarOnline(false);
      }
    }
    const nomes = new Set((this.listas[dir] || []).map((e) => e.nome));
    const pre = dir.replace(/\/$/, "") + "/";
    for (const op of this.fila) if (op.arquivo.startsWith(pre)) nomes.add(op.arquivo.slice(pre.length));
    return [...nomes].sort();
  }

  /** Aplica a operação sobre a versão mais nova do remoto e grava (1 nova tentativa se conflitar). */
  async _enviar(op) {
    for (let tentativa = 0; ; tentativa++) {
      const atual = await this._lerRemoto(op.arquivo);
      const novo = await this.ops[op.tipo](atual?.texto ?? null, op.args, this._ctxRemoto());
      if (atual && novo === atual.texto) return atual.texto;
      try {
        const sha = await this.remoto.gravar(op.arquivo, novo, atual?.sha ?? null, this.mensagem(op));
        this.cache[op.arquivo] = { texto: novo, sha };
        const lst = this.listas[op.arquivo.slice(0, op.arquivo.lastIndexOf("/"))];
        const nome = op.arquivo.slice(op.arquivo.lastIndexOf("/") + 1);
        if (lst && !lst.some((e) => e.nome === nome)) { lst.push({ nome, path: op.arquivo, sha }); lst.sort((a, b) => (a.nome < b.nome ? -1 : 1)); }
        return novo;
      } catch (e) {
        if (e instanceof ConflitoErro && tentativa === 0) continue;
        throw e;
      }
    }
  }

  /**
   * Executa uma operação. Valida primeiro na cópia local (erro de regra volta na hora, nada entra na fila).
   * Online: grava no GitHub. Sem conexão: guarda na fila. Devolve { texto, pendente }.
   */
  async executar(tipo, arquivo, args) {
    if (!this.ops[tipo]) throw new Error(`operação desconhecida: ${tipo}`);
    const op = { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, tipo, arquivo, args, criado: new Date().toISOString() };
    if (this.fila.length) await this.sincronizar().catch(() => {});
    if (!this.fila.length) {
      try {
        const texto = await this._enviar(op);
        this._marcarOnline(true);
        this._salvar();
        return { texto, pendente: false };
      } catch (e) {
        if (!(e instanceof SemConexaoErro)) { this._salvar(); throw e; }
        this._marcarOnline(false);
      }
    }
    // sem conexão: valida na cópia local antes de enfileirar
    const texto = await this.ops[tipo](await this._local(arquivo), args, this._ctxLocal());
    this.fila.push(op);
    this._salvar();
    return { texto, pendente: true };
  }

  /**
   * Envia a fila em ordem. Para no primeiro erro de rede. Operação que não cabe mais
   * (ex.: o item foi apagado em outro aparelho) vai para "rejeitadas" e o app avisa.
   */
  sincronizar() {
    if (this._sync) return this._sync;
    this._sync = (async () => {
      this._avisar();
      try {
        while (this.fila.length) {
          const op = this.fila[0];
          try {
            await this._enviar(op);
            this._marcarOnline(true);
          } catch (e) {
            if (e instanceof SemConexaoErro) { this._marcarOnline(false); throw e; }
            if (e instanceof AuthErro || e instanceof ConflitoErro) throw e;
            this.rejeitadas.push({ op, motivo: e.message });
          }
          this.fila.shift();
          this._salvar();
        }
      } finally {
        this._sync = null;
        this._salvar();
      }
    })();
    return this._sync;
  }

  limparRejeitadas() { this.rejeitadas = []; this._salvar(); }

  /** Apaga cache e fila deste aparelho (usado ao sair). */
  apagarTudo() {
    this.cache = {}; this.listas = {}; this.fila = []; this.rejeitadas = [];
    this.p?.apagar();
    this._avisar();
  }
}
