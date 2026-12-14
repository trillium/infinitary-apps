/**
 * Three-way merge of one flat translation catalog (a JSON object of key to a string or a plural object) by key.
 * A key either side added stays. A key both sides changed takes upstream's value. A key one
 * side changed and the other left alone takes the changed value. A key the fork deleted goes
 * unless upstream changed it. A key upstream deleted stays, because the fork's own code may
 * still read it and a catalog cannot say; it is listed in `keptDeleted` for the reviewer.
 *
 * The result keeps upstream's key order, then appends the keys only the fork has in the
 * fork's order, then sorts all of them when upstream's file is sorted, so a file that was
 * sorted stays sorted.
 */
/** @returns {{text: string, keptDeleted: string[]}} */
export function mergeCatalog(baseText, oursText, theirsText) {
  const base = baseText === null ? {} : JSON.parse(baseText);
  const ours = JSON.parse(oursText);
  const theirs = JSON.parse(theirsText);
  // A plural message is an object ({plural, one, other}), so values compare by content.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const merged = {};
  const keptDeleted = [];
  const order = [...Object.keys(theirs), ...Object.keys(ours).filter((k) => !(k in theirs))];
  for (const key of order) {
    const inBase = key in base;
    const inOurs = key in ours;
    const inTheirs = key in theirs;
    if (inOurs && inTheirs) {
      if (same(ours[key], theirs[key])) merged[key] = theirs[key];
      else if (inBase && same(ours[key], base[key])) merged[key] = theirs[key];
      else if (inBase && same(theirs[key], base[key])) merged[key] = ours[key];
      else merged[key] = theirs[key];
    } else if (inTheirs) {
      // The fork deleted it: keep it only when upstream changed it since the base.
      if (!inBase || !same(theirs[key], base[key])) merged[key] = theirs[key];
    } else {
      merged[key] = ours[key];
      if (inBase && same(ours[key], base[key])) keptDeleted.push(key);
    }
  }
  const keys = Object.keys(merged);
  const sorted = [...keys].sort(compareKeys);
  const upstreamSorted = Object.keys(theirs).every((k, i, all) => i === 0 || compareKeys(all[i - 1], k) <= 0);
  const final = upstreamSorted ? sorted : keys;
  const out = {};
  for (const k of final) out[k] = merged[k];
  return { text: `${JSON.stringify(out, null, 2)}\n`, keptDeleted };
}

function compareKeys(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}
