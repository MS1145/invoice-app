/* Renders the printable A4 invoice (used by the preview and by printing). */
(function (global) {
  'use strict';

  const IA = global.IA;
  const { esc, docDate, fmtMoney, fmtQty, lines, parseNum } = IA.util;
  const { filledItems, itemAmount, totals } = IA.calc;

  const money = (sym, n) =>
    `<span class="acc"><span class="acc-sym">${esc(sym)}</span><span class="acc-num">${fmtMoney(n)}</span></span>`;

  const withColon = (label) => {
    const l = String(label || '').trim();
    return l && !/:\s*$/.test(l) ? l + ':' : l;
  };

  function kvRows(list) {
    return (list || [])
      .filter((r) => String(r.label || '').trim() || String(r.value || '').trim())
      .map((r) => `<span class="inv-k">${esc(withColon(r.label))}</span><span class="inv-v">${esc(r.value)}</span>`)
      .join('');
  }

  const field = (label, html) =>
    `<div class="inv-field"><div class="inv-label">${esc(label)} :</div><div class="inv-val">${html}</div></div>`;

  IA.renderInvoiceDoc = function (inv, s) {
    const c = s.company;
    const d = s.doc;
    const sig = s.signature;
    const sym = d.currencySymbol;
    const cur = d.currencyLabel;
    const items = filledItems(inv.items);
    const t = totals(inv.items);

    const rows = items.length
      ? items
          .map(
            (it, i) => `<tr>
          <td class="c">${i + 1}</td>
          <td>${esc(it.make)}</td>
          <td>${esc(it.model)}</td>
          <td class="c">${esc(it.cc)}</td>
          <td class="c">${esc(it.yom)}</td>
          <td class="c code">${esc(it.chassis)}</td>
          <td class="c code">${esc(it.engine)}</td>
          <td class="c">${esc(it.hs)}</td>
          <td class="c">${esc(fmtQty(parseNum(it.qty)))}</td>
          <td>${money(sym, parseNum(it.price))}</td>
          <td>${money(sym, itemAmount(it))}</td>
        </tr>`
          )
          .join('')
      : '<tr><td class="c">&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>';

    const kvTerms = kvRows(inv.terms);
    const kvBank = kvRows(s.bank);

    return `<article class="inv">
  <header class="inv-head">
    <h1 class="inv-company">${esc(c.name)}</h1>
    ${lines(c.address).map((l) => `<p class="inv-line">${esc(l)}</p>`).join('')}
    ${lines(c.contact).map((l) => `<p class="inv-line">${esc(l)}</p>`).join('')}
  </header>
  <h2 class="inv-title">${esc(d.title)}</h2>
  <section class="inv-top">
    <div class="inv-fields">
      ${field('Messers', `<strong>${esc(inv.buyerName)}</strong>${lines(inv.buyerAddress).map((l) => `<br>${esc(l)}`).join('')}`)}
    </div>
    <div class="inv-meta">
      <span class="inv-k">Date :</span><span>${esc(docDate(inv.date))}</span>
      <span class="inv-k">P/Invoice No :</span><span>${esc(inv.number)}</span>
    </div>
  </section>
  <section class="inv-fields inv-ship">
    ${inv.invoiceOf ? field('Invoice of', esc(inv.invoiceOf)) : ''}
    ${inv.shippedFrom ? field('Shipped from', esc(inv.shippedFrom)) : ''}
    ${inv.paymentTerm ? field('Payment Term', esc(inv.paymentTerm)) : ''}
  </section>
  ${inv.description ? `<section class="inv-desc"><div class="inv-label">Description :</div><div class="inv-desc-val">${esc(inv.description)}</div></section>` : ''}
  <table class="inv-table">
    <thead><tr>
      <th>No.</th><th>MAKE</th><th>MODEL</th><th>CC</th><th>YOM</th><th>CHASSIS NO</th><th>ENGINE NO</th>
      <th>HS CODE</th><th>Qty</th><th>Unit Price (${esc(cur)})</th><th>Amount (${esc(cur)})</th>
    </tr></thead>
    <tbody>${rows}</tbody>
    <tbody class="inv-total"><tr>
      <td colspan="7" class="inv-blank"></td>
      <th>TOTAL</th><td class="c">${esc(fmtQty(t.qty))}</td><th>TOTAL</th><td>${money(sym, t.amount)}</td>
    </tr></tbody>
  </table>
  <section class="inv-bottom">
    <div class="inv-kv">${kvTerms}</div>
    <div class="inv-kv">${kvBank}</div>
    <div class="inv-sign">
      ${sig.title ? `<div class="inv-sign-title">${esc(sig.title)}</div>` : ''}
      ${sig.image ? `<img src="${esc(sig.image)}" alt="Company stamp and signature">` : '<div class="inv-sign-space"></div>'}
    </div>
  </section>
</article>`;
  };
})(window);
