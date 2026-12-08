/* Renders the printable A4 purchase order. */
(function (global) {
  'use strict';

  const IA = global.IA;
  const { esc, fmtMoney, fmtQty, lines, parseNum, parseISO } = IA.util;
  const { filledItems, itemAmount, totals } = IA.calc;
  const { money, kvRows, letterhead, amountInWords } = IA.doc;

  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /** "2026-12-08" -> "08 December 2026" */
  function longDate(iso) {
    const p = parseISO(iso);
    return p ? `${String(p.d).padStart(2, '0')} ${MONTHS[p.m - 1]} ${p.y}` : '';
  }

  function party(title, name, address, contact) {
    return `<div class="po-party">
      <h3 class="po-bar">${esc(title)}</h3>
      ${name ? `<div class="po-party-name">${esc(name)}</div>` : ''}
      ${lines(address).concat(lines(contact)).map((l) => `<div>${esc(l)}</div>`).join('')}
    </div>`;
  }

  /** Notes are typed one per line; {PO} and {PI} are filled in, and lines needing an empty {PI} are left out. */
  function noteLines(po) {
    return lines(po.notes)
      .filter((l) => !/\{PI\}/i.test(l) || po.piRef.trim())
      .map((l) => l.replace(/^\d+[.)]\s*/, '')
        .replace(/\{PO\}/gi, po.number.trim())
        .replace(/\{PI\}/gi, po.piRef.trim()));
  }

  IA.renderPoDoc = function (po, s) {
    const d = s.doc;
    const sym = d.currencySymbol;
    const cur = d.currencyLabel;
    const items = filledItems(po.items);
    const t = totals(po.items);
    const currency = [d.currencyName, cur ? `(${cur})` : ''].filter(Boolean).join(' ');
    const notes = noteLines(po);
    const sig = s.signature;

    const rows = items.length
      ? items.map((it, i) => `<tr>
          <td class="c">${i + 1}</td>
          <td>${esc(it.make)}</td>
          <td>${esc(it.model)}</td>
          <td class="c">${esc(it.cc)}</td>
          <td class="c">${esc(it.yom)}</td>
          <td class="code">${esc(it.chassis)}</td>
          <td class="code">${esc(it.engine)}</td>
          <td class="c">${esc(it.hs)}</td>
          <td class="c">${esc(fmtQty(parseNum(it.qty)))}</td>
          <td class="r">${fmtMoney(parseNum(it.price))}</td>
          <td class="r">${fmtMoney(itemAmount(it))}</td>
        </tr>`).join('')
      : '<tr><td class="c">&nbsp;</td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td><td></td></tr>';

    const meta = [
      ['PO Number', po.number],
      ['PO Date', longDate(po.date)],
      ['Proforma Invoice Ref.', po.piRef],
      ['Currency', currency],
    ].filter((r) => String(r[1] || '').trim());

    return `<article class="inv po">
  <div class="po-top">
    ${letterhead(s)}
  </div>
  <div class="po-titlerow">
    <h1 class="po-title">${esc(s.po.title || 'PURCHASE ORDER')}</h1>
    <div class="po-meta">${meta.map((r) => `<span class="inv-k">${esc(r[0])}</span><span>${esc(r[1])}</span>`).join('')}</div>
  </div>
  <section class="po-parties">
    ${party('SUPPLIER / VENDOR', po.supplierName, po.supplierAddress, po.supplierContact)}
    ${party('BUYER / SHIP TO', po.shipToName, po.shipToAddress, po.shipToContact)}
  </section>
  <table class="po-table">
    <thead><tr>
      <th>No.</th><th>Make</th><th>Model</th><th>CC</th><th>YOM</th><th>Chassis No.</th><th>Engine No.</th>
      <th>HS Code</th><th>Qty</th><th>Unit Price (${esc(cur)})</th><th>Amount (${esc(cur)})</th>
    </tr></thead>
    <tbody>${rows}</tbody>
    <tbody class="po-total"><tr>
      <td colspan="8" class="r">TOTAL</td>
      <td class="c">${esc(fmtQty(t.qty))}</td>
      <td class="r">${esc(cur)}</td>
      <td class="r">${esc(cur)} ${fmtMoney(t.amount)}</td>
    </tr></tbody>
  </table>
  ${d.currencyName ? `<p class="po-words">Amount in words: ${esc(amountInWords(t.amount, d.currencyName))}</p>` : ''}
  <section class="po-bottom">
    <div>
      <h3 class="po-bar">TERMS &amp; CONDITIONS</h3>
      <div class="inv-kv po-kv">${kvRows(po.terms, false)}</div>
    </div>
    <div>
      <h3 class="po-bar">SUPPLIER'S BANK DETAILS (for L/C)</h3>
      <div class="inv-kv po-kv">${kvRows(po.bank, false)}</div>
    </div>
  </section>
  <section class="po-foot">
    <div class="po-notes">
      ${notes.length ? `<div class="po-notes-title">Notes:</div><ol>${notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ol>` : ''}
    </div>
    <div class="po-sign">
      ${sig.image
        ? `<img src="${esc(sig.image)}" alt="Stamp and signature">`
        : `<div class="po-sign-for">For ${esc(s.company.name)}</div><div class="po-sign-space"></div>`}
      <div class="po-sign-line">${esc(s.po.signTitle || 'Authorised Signatory')}</div>
    </div>
  </section>
</article>`;
  };

  IA.util.longDate = longDate;
})(window);
