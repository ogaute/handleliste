// Unit tests for the pure helpers. No DOM and no Firebase involved.
import { normName, slug, esc, cmpItems, itemKey } from "../js/util.js";
import { matchItem, lev1, findDupGroups, freeCatId, validateBackup, matchProducts, remaProduct, qtyCount, listTotal } from "../js/logic.js";

export function unit(ok) {
  ok("unit normName strips case, spaces and punctuation", normName(" Kjøtt-Deig 400g! ") === "kjøttdeig400g");
  ok("unit slug", slug("Kjøtt & fisk") === "kjøtt-fisk" && slug("!!!") === "gruppe");
  ok("unit esc", esc(`<a href="x">'&`) === "&lt;a href=&quot;x&quot;&gt;&#39;&amp;" && esc(null) === "");
  ok("unit itemKey", itemKey({ category: "Meieri", text: "Melk " }) === "Meieri|melk");
  const sorted = [{ text: "b", order: 1 }, { text: "c", order: 0 }, { text: "a", order: 1 }].sort(cmpItems).map((x) => x.text).join("");
  ok("unit cmpItems: order, then name", sorted === "cab");

  ok("unit lev1", lev1("tomat", "tomat") && lev1("tomat", "tomater") === false && lev1("tomat", "tomt") && lev1("tomat", "tomar") && !lev1("ab", "ba"));

  const items = [
    { id: "1", text: "Melk", category: "Meieri" },
    { id: "2", text: "Smør", category: "Meieri" },
    { id: "3", text: "Kjøttdeig", category: "Kjøtt" },
    { id: "4", text: "Kjøtdeig", category: "Kjøtt" },
    { id: "5", text: "Melk", category: null, mealId: "dag-0" },
  ];
  const m1 = matchItem("kjøttdeig", items), m2 = matchItem("kokosmelk", items);
  ok("unit matchItem exact", m1?.exact === true && m1.item.id === "3");
  ok("unit matchItem similar is only a hint", m2?.exact === false && m2.item.text === "Melk");
  ok("unit matchItem none / short words", matchItem("koriander", items) === null && matchItem("is", items) === null);

  const dups = findDupGroups(items);
  ok("unit findDupGroups: near-identical names, dinner rows ignored", dups.length === 1 && dups[0].map((i) => i.id).sort().join() === "3,4");

  const used = new Set(["kjøtt-fisk"]);
  ok("unit freeCatId avoids taken ids", freeCatId("Kjøtt/fisk", used) === "kjøtt-fisk-2" && freeCatId("Kjøtt.fisk", used) === "kjøtt-fisk-3" && freeCatId("Brød", used) === "brød");

  const bk = (items2) => ({ collections: { items: items2, categories: [], meals: [], recipes: [] } });
  const good = { id: "a1", data: { text: "Melk", category: "Meieri", needed: false, checked: false, order: 0, createdAt: { __ts: [1, 2] } } };
  ok("unit validateBackup accepts a normal file", validateBackup(bk([good])).length === 0);
  ok("unit validateBackup accepts unsynced timestamp and unknown group", validateBackup(bk([{ id: "a2", data: { text: "x", category: "Finnes ikke", createdAt: null } }])).length === 0);
  ok("unit validateBackup rejects unknown field", validateBackup(bk([{ id: "a3", data: { text: "x", evil: 1 } }])).length === 1);
  ok("unit validateBackup rejects bad id and missing text", validateBackup(bk([{ id: "a/b", data: { text: "x" } }, { id: "ok", data: {} }])).length === 2);
  ok("unit validateBackup accepts price", validateBackup(bk([{ id: "a4", data: { text: "x", price: 12.5 } }, { id: "a5", data: { text: "y", price: null } }])).length === 0);

  ok("unit qtyCount: plain counts multiply, amounts count once", qtyCount("3") === 3 && qtyCount("2 stk") === 2 && qtyCount("2x") === 2
    && qtyCount("400 g") === 1 && qtyCount("2 dl") === 1 && qtyCount("") === 1 && qtyCount(undefined) === 1 && qtyCount("0") === 1);
  const prods = [
    { name: "Bananer Løsvekt", count: 19, price: 26.9 }, { name: "Smoothie Jordbær & Banan", count: 30, price: 40 },
    { name: "Eplejuice 1,5 L", count: 50, price: 30 }, { name: "Epler Grønne", count: 4, price: 29.9 },
    { name: "Rødløk Løsvekt", count: 24, price: 32.9 }, { name: "Tine Revet Ost 370g", count: 9, price: 57.9 },
    { name: "Stratos Bar Melk", count: 2, price: 16.9 }, { name: "Tine Lettmelk 1.75l", count: 80, price: 29.9 },
    { name: "Brød", count: 3, price: 0 },
  ];
  const best = (t) => matchProducts(t, prods)[0]?.name;
  ok("unit matchProducts: name start wins, plurals allowed", best("Banan") === "Bananer Løsvekt" && best("Eple") === "Epler Grønne");
  ok("unit matchProducts: no match inside a word at the start", !matchProducts("Eple", prods).some((p) => p.name.startsWith("Eplejuice")));
  ok("unit matchProducts: spacing and word order", best("Rød Løk") === "Rødløk Løsvekt" && best("Ost revet") === "Tine Revet Ost 370g");
  ok("unit matchProducts: compounds, most bought first", best("Melk") === "Tine Lettmelk 1.75l");
  ok("unit matchProducts: no price or too short means no match", !best("Brød") && !best("ab"));
  ok("unit remaProduct: chosen product, or none", remaProduct({ text: "Melk", remaName: "Stratos Bar Melk" }, prods).price === 16.9
    && remaProduct({ text: "Melk", remaName: "-" }, prods) === null && remaProduct({ text: "Melk", remaName: "Borte" }, prods).price === 29.9);
  const tot = listTotal([{ text: "Banan", qty: "2" }, { text: "Ost", price: 99 }, { text: "Melk", price: 30 }, { text: "Kaffe" }], prods);
  ok("unit listTotal: own price wins, Rema price by match, missing counted", tot.sum === Math.round((26.9 * 2 + 99 + 30) * 100) / 100 && tot.missing === 1);
  ok("unit validateBackup rejects unknown collection", validateBackup({ collections: { users: [] } }).length === 1);
}
