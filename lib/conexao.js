// Conexão com o repositório de dados: token por aparelho, guardado só no localStorage deste navegador.
// Comum a todos os apps (dieta, treino): todos leem o mesmo repositório com o mesmo token.
import { GitHubStorage, StorageOffline, Persistencia } from "./storage.js";

const CHAVE = "saude.conexao";
const PREFIXO = "saude.";

export function lerConexao(area = globalThis.localStorage) {
  try {
    const c = JSON.parse(area?.getItem(CHAVE) || "null");
    return c && c.owner && c.repo && c.token ? c : null;
  } catch { return null; }
}

/** Testa o token no GitHub e, se abrir o repositório com escrita, guarda neste aparelho. */
export async function conectar({ owner, repo, token, apiBase }, area = globalThis.localStorage) {
  const c = { owner: owner.trim(), repo: repo.trim(), token: token.trim(), branch: "main" };
  if (apiBase && apiBase !== "https://api.github.com") c.apiBase = apiBase.trim();
  if (!/^[A-Za-z0-9-]+$/.test(c.owner)) throw new Error("usuário inválido");
  if (!/^[A-Za-z0-9._-]+$/.test(c.repo)) throw new Error("repositório inválido");
  if (!c.token) throw new Error("cole o token");
  await new GitHubStorage(c).testar();
  area.setItem(CHAVE, JSON.stringify(c));
  return c;
}

/** "Sair e apagar token": remove token, cópias locais e fila de todos os apps deste site. */
export async function sair(area = globalThis.localStorage) {
  for (let i = area.length - 1; i >= 0; i--) {
    const k = area.key(i);
    if (k && k.startsWith(PREFIXO)) area.removeItem(k);
  }
}

/** Monta o armazenamento com cache local e fila offline para um app. */
export function criarStore(conexao, { app, ops, mensagem, area = globalThis.localStorage }) {
  return new StorageOffline({
    remoto: new GitHubStorage(conexao),
    ops,
    mensagem,
    persistencia: new Persistencia(`${PREFIXO}dados.${app}.${conexao.owner}/${conexao.repo}`, area),
  });
}
