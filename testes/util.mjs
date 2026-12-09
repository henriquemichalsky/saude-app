// Ajudas dos testes.
import { carregarPasta } from "../ferramentas/pasta.mjs";
import { fileURLToPath } from "node:url";

export const DADOS = fileURLToPath(new URL("./dados/", import.meta.url));
export const fixture = () => carregarPasta(DADOS).arquivos;

/** localStorage de mentira (mesma interface). */
export class AreaFalsa {
  constructor() { this.m = new Map(); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}

/** Campos que só o app JS tem (não existem no dieta.py); ficam fora da paridade. */
const SO_JS = new Set(["avulso"]);

/** Compara estruturas; números com tolerância. Devolve lista de diferenças. */
export function diferencas(x, y, p = "$", out = []) {
  if (typeof x === "number" && typeof y === "number") { if (Math.abs(x - y) > 1e-9) out.push(`${p}: ${x} != ${y}`); return out; }
  if (Array.isArray(x) && Array.isArray(y)) {
    if (x.length !== y.length) out.push(`${p}: tamanho ${x.length} != ${y.length}`);
    for (let i = 0; i < Math.min(x.length, y.length); i++) diferencas(x[i], y[i], `${p}[${i}]`, out);
    return out;
  }
  if (x && y && typeof x === "object" && typeof y === "object") {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      if (SO_JS.has(k)) continue;
      if (!(k in x) || !(k in y)) out.push(`${p}.${k}: falta de um lado`);
      else diferencas(x[k], y[k], `${p}.${k}`, out);
    }
    return out;
  }
  if (x !== y) out.push(`${p}: ${JSON.stringify(x)} != ${JSON.stringify(y)}`);
  return out;
}
