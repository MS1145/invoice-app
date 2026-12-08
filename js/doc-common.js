/* Pieces shared by the printed invoice and purchase order. */
(function (global) {
  'use strict';

  const IA = global.IA;
  const { esc, fmtMoney, lines } = IA.util;

  const money = (sym, n) =>
    `<span class="acc"><span class="acc-sym">${esc(sym)}</span><span class="acc-num">${fmtMoney(n)}</span></span>`;

  const withColon = (label) => {
    const l = String(label || '').trim();
    return l && !/:\s*$/.test(l) ? l + ':' : l;
  };

  /** label/value pairs for a two-column grid; empty pairs are skipped */
  function kvRows(list, colon = true) {
    return (list || [])
      .filter((r) => String(r.label || '').trim() || String(r.value || '').trim())
      .map((r) => `<span class="inv-k">${esc(colon ? withColon(r.label) : r.label)}</span><span class="inv-v">${esc(r.value)}</span>`)
      .join('');
  }

  const contactLines = (c) => [
    ...lines(c.address),
    c.phone ? `Tel: ${c.phone}` : '',
    c.email ? `Email: ${c.email}` : '',
  ].filter(Boolean);

  /** Company header in the style of the letterhead: logo left, details right, gradient rule */
  function letterhead(s) {
    const c = s.company;
    const brand = c.logo
      ? `<img class="lh-logo" src="${esc(c.logo)}" alt="${esc(c.name)}">`
      : `<div class="lh-name">${esc(c.name)}</div>`;
    return `<header class="lh">
      ${brand}
      <div class="lh-info">
        ${contactLines(c).map((l) => `<div>${esc(l)}</div>`).join('')}
        ${c.gst ? `<div class="lh-gst">GST number: ${esc(c.gst)}</div>` : ''}
      </div>
    </header>
    <div class="lh-rule"></div>`;
  }

  /* ---------- amount in words ---------- */

  const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve',
    'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const SCALES = ['', 'Thousand', 'Million', 'Billion', 'Trillion'];

  const under100 = (n) => (n < 20 ? ONES[n] : TENS[Math.floor(n / 10)] + (n % 10 ? '-' + ONES[n % 10] : ''));

  function under1000(n) {
    const h = Math.floor(n / 100), r = n % 100;
    return [h ? ONES[h] + ' Hundred' : '', h && r ? 'and' : '', r ? under100(r) : ''].filter(Boolean).join(' ');
  }

  /** 30025 -> "Thirty Thousand and Twenty-Five" (British style "and") */
  function intToWords(n) {
    n = Math.floor(Math.abs(n));
    if (n === 0) return 'Zero';
    const groups = [];
    for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) groups.push({ v: n % 1000, i });
    const parts = [];
    groups.reverse().forEach((g, k) => {
      if (!g.v) return;
      let w = under1000(g.v);
      // "Thirty Thousand and Twenty-Five": last group below 100 after a larger group
      if (g.i === 0 && g.v < 100 && k > 0 && parts.length) w = 'and ' + w;
      parts.push(w + (SCALES[g.i] ? ' ' + SCALES[g.i] : ''));
    });
    return parts.join(' ');
  }

  /** 30025.5 -> "US Dollars Thirty Thousand and Twenty-Five and Cents Fifty Only" */
  function amountInWords(amount, currencyName) {
    const cents = Math.round(Math.abs(amount) * 100);
    const whole = Math.floor(cents / 100), frac = cents % 100;
    const name = String(currencyName || '').trim();
    return [name, intToWords(whole), frac ? 'and Cents ' + intToWords(frac) : '', 'Only'].filter(Boolean).join(' ');
  }

  IA.doc = { money, kvRows, withColon, letterhead, contactLines, intToWords, amountInWords };
})(window);
