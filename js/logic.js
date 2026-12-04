// Pure logic that is easy to get wrong: matching, duplicate detection and backup validation.
// Everything here takes its data as arguments, so tests/ can exercise it without a browser session.
// Returns {item, exact}. Only an exact match may replace the ingredient; a similar item
// ("melk" inside "kokosmelk") is just a hint for which category to suggest.
import { $, slug, normName } from "./util.js";

export function matchItem(text, items) {
  const n = normName(text);
  if (!n) return null;
  const cands = items.filter((i) => !i.mealId && i.category);
  const exact = cands.find((i) => normName(i.text) === n);
  if (exact) return { item: exact, exact: true };
  let best = null;
  cands.forEach((i) => {
    const x = normName(i.text);
    if (x.length >= 4 && n.length >= 4 && (n.includes(x) || x.includes(n)) && (!best || x.length > normName(best.text).length)) best = i;
  });
  return best ? { item: best, exact: false } : null;
}
export function lev1(a, b) {   // true if edit distance <= 1
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}
export function findDupGroups(items) {
  const list = items.filter((i) => !i.mealId && i.category).map((i) => ({ it: i, n: normName(i.text) })).filter((x) => x.n);
  const parent = list.map((_, i) => i);
  const find = (x) => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const x = list[a].n, y = list[b].n;
    if (x === y || (x.length >= 4 && y.length >= 4 && lev1(x, y))) parent[find(a)] = find(b);
  }
  const groups = new Map();
  list.forEach((x, i) => { const r = find(i); (groups.get(r) || groups.set(r, []).get(r)).push(x.it); });
  return [...groups.values()].filter((g) => g.length > 1);
}
// "Kjøtt & fisk" and "Kjøtt/fisk" give the same slug; never reuse an id that belongs to another group.
export function freeCatId(name, used) {
  let id = slug(name);
  for (let k = 2; used.has(id); k++) id = slug(name) + "-" + k;
  used.add(id);
  return id;
}
// ---------- prices ----------
// Our item names are short ("Melk"), Rema's are long ("Tine Lettmelk 0.5% 1.75l"). A product matches an item when
//  0) its name starts with the item name, ending at a word break (plural endings allowed: Banan -> Bananer Løsvekt,
//     Rød Løk -> Rødløk Løsvekt, but not Eple -> Eplejuice), or
//  1) every word of the item is a word in it, or the end of a compound word (Ost revet -> Tine Revet Ost, Melk -> Lettmelk).
// Group 0 comes first, then the product bought most often.
const SUF = ["", "er", "r", "e", "ene", "en", "et"];
const words = (t) => String(t || "").toLocaleLowerCase("nb").split(/[^a-z0-9æøå]+/).filter(Boolean);
const wordHit = (q, w) => SUF.some((x) => w === q + x || (q.length >= 4 && w.endsWith(q + x) && w.length - (q + x).length >= 3));
let prepFor = null, prep = [], memo = new Map(), byName = new Map();
function prepare(products) {
  if (prepFor === products) return;
  prepFor = products; memo = new Map(); byName = new Map();
  prep = products.filter((p) => p.name && p.price > 0).map((p) => {
    const ws = words(p.name), ends = new Set();
    let n = 0;
    ws.forEach((w) => { n += w.length; ends.add(n); });
    if (!byName.has(normName(p.name))) byName.set(normName(p.name), p);
    return { p, ws, s: ws.join(""), ends };
  });
}
// Rema products (with a price) that match the item name, best first.
export function matchProducts(text, products) {
  prepare(products);
  const qw = words(text), q = qw.join("");
  if (q.length < 3) return [];
  if (memo.has(q)) return memo.get(q);
  const hits = [];
  prep.forEach((x) => {
    if (SUF.some((s) => x.s.startsWith(q + s) && x.ends.has(q.length + s.length))) hits.push([0, x.p]);
    else if (qw.every((w) => w.length >= 3 && x.ws.some((pw) => wordHit(w, pw)))) hits.push([1, x.p]);
  });
  const out = hits.sort((a, b) => a[0] - b[0] || (b[1].count || 0) - (a[1].count || 0)).map((h) => h[1]);
  memo.set(q, out);
  return out;
}
export const productByName = (name, products) => { prepare(products); return byName.get(normName(name || "")) || null; };
// The Rema product an item's price comes from. remaName: a product chosen in Rediger, "-" = none, empty = best match.
export function remaProduct(it, products) {
  if (it.remaName === "-") return null;
  return (it.remaName && productByName(it.remaName, products)) || matchProducts(it.text, products)[0] || null;
}
export const priceOf = (it, products) => (it.price > 0 ? it.price : remaProduct(it, products)?.price ?? null);
// Only a plain count multiplies the price ("2", "3 stk", "2x"); "400 g" or "2 dl" counts as one.
export function qtyCount(q) {
  const m = String(q ?? "").trim().match(/^(\d+)\s*(stk|pk|x)?\.?$/i);
  return m && +m[1] > 0 ? +m[1] : 1;
}
// {sum, missing}: total for the given items and how many of them have no known price.
export function listTotal(list, products) {
  let sum = 0, missing = 0;
  list.forEach((it) => { const p = priceOf(it, products); if (p == null) missing++; else sum += p * qtyCount(it.qty); });
  return { sum: Math.round(sum * 100) / 100, missing };
}
export const kr = (n) => n.toLocaleString("nb-NO", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " kr";
export const BACKUP_COLS = ["items", "categories", "meals", "recipes"];
export const BK = {
  str: (n) => (v) => typeof v === "string" && v.length <= n,
  num: (v) => Number.isFinite(v),
  bool: (v) => typeof v === "boolean",
  ts: (v) => v?.__ts && v.__ts.length === 2 && v.__ts.every(Number.isInteger),
};
export const bkOpt = (f) => (v) => v == null || f(v);
export const bkIng = (v) => typeof v === "string" ? v.length <= 300
  : v && typeof v === "object" && BK.str(300)(v.text) && (v.category == null || BK.str(100)(v.category)) && (v.qty == null || BK.str(100)(v.qty));
export const BK_SCHEMA = {
  items: { req: ["text"], f: { text: BK.str(300), category: bkOpt(BK.str(100)), needed: BK.bool, checked: BK.bool, order: BK.num, qty: BK.str(100), price: bkOpt(BK.num), priceFromRema: BK.bool, remaName: bkOpt(BK.str(300)),
    mealId: BK.str(100), mealName: BK.str(300), mealCategory: bkOpt(BK.str(100)), day: BK.num, addedBy: BK.str(100), createdAt: bkOpt(BK.ts) } },
  categories: { req: ["name"], f: { name: BK.str(100), order: BK.num } },
  meals: { req: ["name", "day"], f: { name: BK.str(300), day: (v) => Number.isInteger(v) && v >= 0 && v <= 6, planned: BK.bool, recipeId: bkOpt(BK.str(100)),
    ingredients: (v) => Array.isArray(v) && v.length <= 300 && v.every(bkIng) } },
  recipes: { req: ["name"], f: { name: BK.str(300), recipe: BK.str(50000), source: BK.str(2000), createdAt: bkOpt(BK.ts),
    ingredients: (v) => Array.isArray(v) && v.length <= 300 && v.every(bkIng) } },
};
// Returns a list of problems (empty = file is safe to restore). Nothing is written before this passes.
export function validateBackup(j) {
  const errs = [];
  const add = (m) => { if (errs.length < 12) errs.push(m); };
  if (!j || typeof j.collections !== "object" || Array.isArray(j.collections)) return ["Mangler «collections»."];
  Object.keys(j.collections).forEach((c) => { if (!BACKUP_COLS.includes(c)) add(`Ukjent samling «${c}».`); });
  let total = 0;
  for (const c of BACKUP_COLS) {
    const list = j.collections[c] ?? [];
    if (!Array.isArray(list)) { add(`«${c}» er ikke en liste.`); continue; }
    total += list.length;
    const sc = BK_SCHEMA[c], seen = new Set();
    list.forEach((d, n) => {
      const at = `${c} #${n + 1}`;
      if (!d || typeof d.id !== "string" || !/^[A-Za-z0-9æøåÆØÅ_-]{1,64}$/.test(d.id)) return add(`${at}: ugyldig id.`);
      if (seen.has(d.id)) add(`${at}: id «${d.id}» finnes to ganger.`);
      seen.add(d.id);
      const data = d.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return add(`${at}: mangler data.`);
      sc.req.forEach((k) => { if (data[k] === undefined) add(`${at}: mangler «${k}».`); });
      Object.entries(data).forEach(([k, v]) => {
        if (!sc.f[k]) add(`${at}: ukjent felt «${k}».`);
        else if (!sc.f[k](v)) add(`${at}: ugyldig verdi i «${k}».`);
      });
    });
  }
  if (total > 20000) add("For mange dokumenter (maks 20000).");
  return errs;
}
