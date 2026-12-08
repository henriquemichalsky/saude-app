// Lê uma pasta de dados do disco para o formato de caminhos do repositório saude-dados.
// Aceita o layout novo (perfil.md + dieta/...) e o antigo do dieta-treino (tudo na raiz).
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

// Como o read_text do Python: CRLF e CR viram LF.
const lf = (t) => t.replace(/\r\n?/g, "\n");

export function carregarPasta(dir) {
  const arquivos = {};
  const novo = existsSync(join(dir, "dieta", "metas.md"));
  const base = novo ? join(dir, "dieta") : dir;
  if (novo && existsSync(join(dir, "perfil.md"))) arquivos["perfil.md"] = lf(readFileSync(join(dir, "perfil.md"), "utf8"));
  for (const f of ["alimentos.md", "catalogo-locais.md", "padrao.md", "metas.md", "pesos.md"]) {
    if (existsSync(join(base, f))) arquivos[`dieta/${f}`] = lf(readFileSync(join(base, f), "utf8"));
  }
  const dias = join(base, "dias");
  if (existsSync(dias)) {
    for (const f of readdirSync(dias)) if (f.endsWith(".md")) arquivos[`dieta/dias/${f}`] = lf(readFileSync(join(dias, f), "utf8"));
  }
  return { arquivos, layout: novo ? "novo" : "antigo" };
}
