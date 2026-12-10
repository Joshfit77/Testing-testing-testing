/**
 * Reading a word table safely.
 *
 * Many tables in this app are plain objects keyed by a word ({ children: "child" }), and the word often comes from
 * outside: a member's question, a model's answer, stored text, a web address. `table[word]` on its own is not safe for
 * such a word. Every plain object also answers to a handful of names it inherits from the language itself
 * ("constructor", "toString", "valueOf", "hasOwnProperty", "__proto__" and a few more), so `table["constructor"]`
 * returns a function where the code expects "no entry", and what follows throws or quietly goes wrong
 * (`word in table` has the same fault). The question "Was Jesus a constructor or a carpenter?" once stopped the
 * Scripture search this way.
 *
 * ownEntry looks only at what the table itself holds. Use it wherever the key is not one of the table's own keys by
 * construction. For every word the table does hold, and for every ordinary word it does not, the result is exactly
 * what `table[word]` gives. The same goes for tables read from a JSON file.
 */

/** The table's own entry for `key`, or undefined when the table itself holds no such key. */
export function ownEntry<V>(table: Readonly<Record<string, V>>, key: string): V | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}
