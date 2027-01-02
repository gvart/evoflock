// Dollars as people type them: "2.50", "2,50", "$1,200", "1.200,50". Null when it is no amount.

/** `whole`: for sums that have cents at most, where "1.200" is twelve hundred. For a price, which can have more places, it is 1.2. */
export function amount(s, { whole = false } = {}) {
  let t = String(s ?? '').trim().replace(/^\$\s*|\s*\$$/g, '').replace(/[\s'’](?=\d{3}(\D|$))/g, '')
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(',')), mark = t[last]
  if (/^[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/.test(t) && (whole || mark === ',' || t.indexOf(mark) !== last)) t = t.replace(/[.,]/g, '')
  else if (/^[1-9]\d{0,2}(,\d{3})+\.\d*$|^[1-9]\d{0,2}(\.\d{3})+,\d*$/.test(t)) t = `${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}`
  else t = t.replace(/^(\d*),(\d+)$/, '$1.$2')
  return /^(\d+(\.\d*)?|\.\d+)$/.test(t) ? Number(t) : null
}
