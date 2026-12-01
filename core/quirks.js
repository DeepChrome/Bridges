/* Where a word does not do what its ending promises, and which of its forms
 * show it (the owner, 2026-11-30: "a drill mode for irregulars only… all sorts
 * of those funky/unique rules + irregulars. So stuff like the stress moving.
 * Stuff like L being added. Stuff like spelling rules. Stems that change.
 * Stuff like babushka becoming babushek. All of em").
 *
 * Wider than `irregularities` (facts.js), on purpose. That list is what breaks
 * the rules, and it leaves out the classes a rule names (§30az): -овать, a
 * consonant mutation, a fleeting vowel. Those are exactly what a learner gets
 * wrong while knowing the plain pattern, so this drill asks them — each under
 * the rule's own name, never as "irregular".
 *
 * Read off the word's tables like everything in facts.js, never a list. Each
 * quirk is { id, group, label, note, cells }: `cells` are the forms that show
 * it — { table, ri, ci } and, where "genitive plural" would not say what is
 * wanted, an `ask` and the `form` to write. A quirk with no cell is not
 * returned. The moving stress is not here: the stress drill already finds it
 * (questions.js qStressShift) and this drill takes its share from there.
 */

import { fold } from "./util.js";
import { stemChange, irregularities, fleeting } from "./facts.js";

export const QUIRK_GROUPS = [
  { id: "stress", name: "Stress that moves" },
  { id: "stem", name: "Stem changes" },
  { id: "vowel", name: "Vowels that come and go" },
  { id: "spelling", name: "Spelling rules" },
  { id: "noun", name: "Irregular nouns" },
  { id: "verb", name: "Irregular verbs" },
  { id: "comparative", name: "Comparatives" },
];

/* The sound changes Russian really has. `stemChange` calls any swapped last
   consonant a mutation, «е́хать» → «е́ду» among them; that one is another stem. */
const MUTATIONS = new Set(["сш", "зж", "кч", "гж", "хш", "тч", "тщ", "дж", "скщ", "стщ"]);
const SEVEN = "кгхжчшщ";
const HUSH_C = "жчшщц";
const first = (c) => (Array.isArray(c) ? c[0] : c) || "";
const all = (c) => (Array.isArray(c) ? c : [c]).filter(Boolean);
const tbl = (w, re) => ((w && w.t) || []).find((t) => re.test(t.title)) || null;
const rowAt = (t, re) => (t ? t.rows.findIndex((r) => re.test(r[0])) : -1);
const at = (t, ri, ci) => (t && ri >= 0 && t.rows[ri] ? first(t.rows[ri][ci]) : "");
const unself = (f) => fold(f).replace(/(ся|сь)$/, "");
/* A vowel standing between a stem's last two consonants: «бабушк-» →
   «бабушек», «окн-» → «окон», and a ь or й giving way to it («письм-» →
   «писем», «копейк-» → «копеек»). */
function splitBy(stem, form) {
  if (stem.length < 2) return false;
  const a = stem.slice(0, -1), z = stem.slice(-1);
  if (form === a + "о" + z || form === a + "е" + z) return true;
  return /[ьй]$/.test(a) && form === a.slice(0, -1) + "е" + z;
}

function verbQuirks(w, out) {
  const t = tbl(w, /^Present/);
  const past = tbl(w, /^Past/);
  const odd = irregularities(w);
  if (t) {
    const person = [];
    t.rows.forEach((r, ri) => { if (first(r[1]) && fold(first(r[1])) !== fold(w.w)) person.push({ table: t, ri, ci: 1 }); });
    const iYa = rowAt(t, /^я/), iTy = rowAt(t, /^ты/);
    const yaRaw = at(t, iYa, 1), tyRaw = at(t, iTy, 1), theyRaw = at(t, rowAt(t, /^они/), 1);
    const ya = unself(yaRaw), ty = unself(tyRaw);
    const yaCell = iYa >= 0 && yaRaw ? [{ table: t, ri: iYa, ci: 1 }] : [];
    const inf = unself(w.b);
    const sc = stemChange(w);
    // «быть»: one present form for every person is nothing to conjugate.
    const one = new Set(person.map((c) => fold(first(c.table.rows[c.ri][1])))).size < 2;
    const endings = odd.filter((x) => x.kind === "conjugation");
    for (const it of one ? [] : endings) {
      out.push({ id: "endings", group: "verb", label: it.label, note: it.note, cells: person });
    }
    if (one || endings.length) {
      // Said once, as the verb it is.
    } else if (sc && sc.kind === "ova") {
      out.push({ id: "ova", group: "stem", label: "-овать → -у-", note: sc.note, cells: person });
    } else if (sc && sc.kind === "mutation" && MUTATIONS.has(sc.from + sc.to)) {
      out.push({ id: "mutation", group: "stem", label: "Consonant change", note: sc.note, cells: person });
    } else if (sc) {
      out.push({ id: "stem", group: "verb", label: "Different stem",
                 note: `The present is built on another stem: «${yaRaw}», «${tyRaw}».`, cells: person });
    } else if (ya && ty) {
      const yaStem = ya.replace(/[ую]$/, ""), tyStem = ty.replace(/(ишь|ешь)$/, "");
      const infStem = inf.replace(/(тись|ти|ть|чь)$/, "");
      if (/[бпвмф]л$/.test(yaStem) && yaStem.slice(0, -1) === tyStem) {
        out.push({ id: "l", group: "stem", label: "Added л",
                   note: `After б, п, в, м, ф the я form adds л: «${yaRaw}», but «${tyRaw}».`, cells: yaCell });
      } else if (yaStem !== tyStem && /ишь$/.test(ty)) {
        out.push({ id: "ya", group: "stem", label: "Consonant change in я",
                   note: `Only the я form changes its consonant: «${yaRaw}», but «${tyRaw}».`, cells: yaCell });
      } else if (yaStem !== tyStem) {
        out.push({ id: "alternation", group: "stem", label: "Consonant change",
                   note: `The consonant alternates: «${yaRaw}», «${tyRaw}», «${theyRaw}».`, cells: person });
      } else if (/авать$/.test(inf) && !/ва[ую]$/.test(ya)) {
        out.push({ id: "avat", group: "stem", label: "-авать drops -ва-",
                   note: `The present loses -ва-: «${yaRaw}», «${tyRaw}».`, cells: person });
      } else if (yaStem.length === infStem.length + 1 && yaStem.startsWith(infStem)
                 && !"аеёиоуыэюяьй".includes(yaStem.slice(-1))) {
        out.push({ id: "grows", group: "stem", label: `Stem adds ${yaStem.slice(-1)}`,
                   note: `The present adds ${yaStem.slice(-1)} to the stem: «${yaRaw}», «${tyRaw}».`, cells: person });
      }
    }
  }
  if (past) {
    const rows = [];
    past.rows.forEach((r, ri) => { if (first(r[1])) rows.push({ table: past, ri, ci: 1 }); });
    const iHe = rowAt(past, /^он$/);
    const heRaw = at(past, iHe, 1), sheRaw = at(past, rowAt(past, /^она/), 1);
    const irregular = odd.find((x) => x.kind === "past");
    if (irregular) {
      out.push({ id: "past", group: "verb", label: "Irregular past", note: irregular.note, cells: rows });
    } else if (heRaw && !/л$/.test(unself(heRaw))) {
      out.push({ id: "pastl", group: "verb", label: "Past without -л",
                 note: `The он form has no -л: «${heRaw}», but «${sheRaw}».`, cells: [{ table: past, ri: iHe, ci: 1 }] });
    }
  }
}

function nounQuirks(w, out) {
  const t = tbl(w, /Declension/);
  if (!t || w.pl) return;
  const R = (name) => rowAt(t, new RegExp("^" + name));
  const iNom = R("Nominative"), iGen = R("Genitive"), iAcc = R("Accusative"), iIns = R("Instrumental"), iPre = R("Prepositional");
  const nomRaw = at(t, iNom, 1), nom = fold(nomRaw);
  if (!nom) return;
  const cells = (fn) => {
    const list = [];
    t.rows.forEach((r, ri) => { for (const ci of [1, 2]) { const f = first(r[ci]); if (f && fn(fold(f), ri, ci)) list.push({ table: t, ri, ci }); } });
    return list;
  };
  const differs = (f) => f !== nom;
  const odd = irregularities(w);
  const oddPlural = odd.some((x) => x.kind === "plural");
  for (const it of odd) {
    if (it.kind === "plural" && /-а$/.test(it.label)) {
      const pl = fold(at(t, iNom, 2));
      out.push({ id: "plural-a", group: "noun", label: it.label, note: it.note,
                 cells: cells((f, ri, ci) => ci === 2 && f === pl && (ri === iNom || ri === iAcc)) });
    } else if (it.kind === "plural") {
      out.push({ id: "plural", group: "noun", label: it.label, note: it.note, cells: cells((f, ri, ci) => ci === 2) });
    } else if (it.kind === "declension") {
      out.push({ id: "declension", group: "noun", label: it.label, note: it.note, cells: cells(differs) });
    }
  }
  const nomStem = nom.replace(/[аяоеьй]$/, "");
  if (fleeting(w)) {
    out.push({ id: "fleeting", group: "vowel", label: "Fleeting vowel",
               note: `The vowel drops out once there is an ending: «${nomRaw}» → «${at(t, iGen, 1)}».`,
               cells: cells((f, ri, ci) => !f.startsWith(nomStem) && (ci === 1 || !oddPlural)) });
  }
  const genPlRaw = at(t, iGen, 2), genPl = fold(genPlRaw).replace(/ь$/, "");
  if (/[аяое]$/.test(nom) && genPl && splitBy(nom.slice(0, -1), genPl)) {
    out.push({ id: "insert", group: "vowel", label: "Vowel appears",
               note: `With no ending, a vowel splits the last two consonants: «${nomRaw}» → «${genPlRaw}».`,
               cells: cells((f, ri, ci) => ci === 2 && f === fold(genPlRaw) && (ri === iGen || ri === iAcc)) });
  }
  /* The two spelling rules, only where the form is the plain stem plus the
     ending the rule rewrites: an odd plural is somebody else's quirk. */
  const hard = /а$/.test(nom) ? nom.slice(0, -1) : /[бвгджзклмнпрстфхцчшщ]$/.test(nom) ? nom : "";
  const last = hard.slice(-1);
  if (hard && SEVEN.includes(last)) {
    const want = hard + "и";
    const list = cells((f, ri, ci) => f === want && ((ri === iNom && ci === 2) || (ri === iGen && ci === 1 && /а$/.test(nom))));
    if (list.length) {
      out.push({ id: "seven", group: "spelling", label: "и, never ы",
                 note: `After к, г, х, ж, ч, ш, щ write и, never ы: «${first(list[0].table.rows[list[0].ri][list[0].ci])}».`, cells: list });
    }
  }
  if (hard && HUSH_C.includes(last)) {
    const ins = hard + (/а$/.test(nom) ? "ей" : "ем"), gp = hard + "ев";
    const list = cells((f, ri, ci) => (ri === iIns && ci === 1 && f === ins) || (ri === iGen && ci === 2 && f === gp));
    if (list.length) {
      out.push({ id: "hush", group: "spelling", label: "е, not о",
                 note: `After ж, ч, ш, щ, ц an unstressed о is written е: «${first(list[0].table.rows[list[0].ri][list[0].ci])}».`, cells: list });
    }
  }
  /* «в лесу́», «в году́»: a second prepositional for where something is. */
  if (w.g === "m" && iPre >= 0) {
    const loc = all(t.rows[iPre][1]).find((f) => /[ую]́$/.test(String(f).normalize("NFC")));
    const about = all(t.rows[iPre][1]).find((f) => f !== loc);
    if (loc) {
      out.push({ id: "locative", group: "noun", label: "Location in -у",
                 note: about ? `After в or на, saying where: «${loc}». About it: «${about}».`
                             : `After в or на, saying where: «${loc}».`,
                 cells: [{ table: t, ri: iPre, ci: 1, form: loc, ask: "Write it after в or на (where)" }] });
    }
  }
}

function adjectiveQuirks(w, out) {
  const comp = tbl(w, /Comparison/);
  const iC = rowAt(comp, /^Comparative/);
  const raw = at(comp, iC, 1), c = fold(raw);
  const head = fold(w.b).slice(0, 2);
  if (raw && c && !c.startsWith(head)) {
    out.push({ id: "comparative", group: "comparative", label: "Irregular comparative",
               note: `The comparative is another word: «${w.w}» → «${raw}».`,
               cells: [{ table: comp, ri: iC, ci: 1, ask: "Write the comparative" }] });
  } else if (raw && /е$/.test(c) && !/ее$/.test(c)) {
    out.push({ id: "comparative-e", group: "comparative", label: "Comparative in -е",
               note: `A short comparative with a consonant change: «${w.w}» → «${raw}».`,
               cells: [{ table: comp, ri: iC, ci: 1, ask: "Write the comparative" }] });
  }
  const short = tbl(w, /Short form/);
  const iM = rowAt(short, /^m$/);
  const mRaw = at(short, iM, 1);
  const stem = fold(w.b).replace(/(ый|ий|ой)$/, "");
  if (mRaw && stem !== fold(w.b) && splitBy(stem, fold(mRaw))) {
    out.push({ id: "short", group: "vowel", label: "Vowel appears",
               note: `The short form for он splits the last two consonants: «${w.w}» → «${mRaw}».`,
               cells: [{ table: short, ri: iM, ci: 1, ask: "Write the short form for он" }] });
  }
}

/* The quirk a given form of the word shows, if any: what the verdict under
   any answer names (the owner, 2026-11-29: "in the small little answer box,
   there should be a flag for any irregulars or special rules that apply to
   that specific answer that the user can click and review as a pop-up"). */
export function quirkOfForm(w, form) {
  const f = fold(form || "");
  if (!f || !w) return null;
  for (const k of quirks(w)) {
    for (const c of k.cells) {
      const forms = c.form ? [c.form] : all(c.table.rows[c.ri][c.ci]);
      if (forms.some((x) => fold(x) === f)) return { id: k.id, label: k.label, note: k.note };
    }
  }
  return null;
}

const memo = new WeakMap();
export function quirks(w) {
  if (!w || typeof w !== "object") return [];
  if (memo.has(w)) return memo.get(w);
  const out = [];
  if (w.p === "verb") verbQuirks(w, out);
  else if (w.p === "noun") nounQuirks(w, out);
  else if (w.p === "adjective") adjectiveQuirks(w, out);
  const kept = out.filter((q) => q.cells && q.cells.length);
  // Only once the tables are there: a word not yet hydrated has none to read.
  if (w.t) memo.set(w, kept);
  return kept;
}
