/* Shared helpers: DOM, formatting, parsing and invoice maths. */
(function (global) {
  'use strict';

  const IA = (global.IA = global.IA || {});
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC[c]);

  const pad = (n, width = 2) => String(n).padStart(width, '0');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function parseISO(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
  }

  function ordinal(n) {
    const t = n % 100;
    if (t >= 11 && t <= 13) return n + 'TH';
    return n + (['TH', 'ST', 'ND', 'RD'][n % 10] || 'TH');
  }

  /** "2026-12-07" -> "7TH DEC 2026" (the style used on the printed invoice) */
  function docDate(iso) {
    const p = parseISO(iso);
    return p ? `${ordinal(p.d)} ${MONTHS[p.m - 1]} ${p.y}` : '';
  }

  /** "2026-12-07" -> "7 Dec 2026" (for the app's own lists) */
  function shortDate(iso) {
    const p = parseISO(iso);
    if (!p) return '';
    const mon = MONTHS[p.m - 1];
    return `${p.d} ${mon[0]}${mon.slice(1).toLowerCase()} ${p.y}`;
  }

  /** "2026-12-07" -> "DEC 2026" */
  function monthYear(iso) {
    const p = parseISO(iso);
    return p ? `${MONTHS[p.m - 1]} ${p.y}` : '';
  }

  /** Lenient number parser: "$ 1,775.00" -> 1775, "" -> 0 */
  function parseNum(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    const n = parseFloat(String(v == null ? '' : v).replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? n : 0;
  }

  /** Clean a pasted number for storage: "$ 1,775.00" -> "1775", "1,350.50" -> "1350.5" */
  function cleanNum(v) {
    const s = String(v == null ? '' : v).trim();
    if (!s || s === '-') return '';
    const n = parseFloat(s.replace(/[^0-9.\-]/g, ''));
    return isFinite(n) ? String(n) : s;
  }

  const moneyFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const fmtMoney = (n) => moneyFmt.format(n || 0);
  const fmtQty = (n) => (Number.isInteger(n) ? String(n) : String(+(+n).toFixed(3)));

  /** Split multi-line text into trimmed, non-empty lines */
  const lines = (text) => String(text || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);

  function debounce(fn, ms) {
    let t = null;
    const run = () => { t = null; fn(); };
    const d = () => { clearTimeout(t); t = setTimeout(run, ms); };
    d.flush = () => { if (t) { clearTimeout(t); run(); } };
    return d;
  }

  /* ---------- invoice maths ---------- */

  const ITEM_TEXT_COLS = ['make', 'model', 'cc', 'yom', 'chassis', 'engine', 'price'];

  /** A row is "blank" when nothing identifying has been typed (qty and HS code are prefilled) */
  const isBlankItem = (it) => ITEM_TEXT_COLS.every((k) => !String(it[k] == null ? '' : it[k]).trim());
  const filledItems = (items) => (items || []).filter((it) => !isBlankItem(it));
  const itemAmount = (it) => parseNum(it.qty) * parseNum(it.price);

  function totals(items) {
    return filledItems(items).reduce(
      (t, it) => ({ qty: t.qty + parseNum(it.qty), amount: t.amount + itemAmount(it), count: t.count + 1 }),
      { qty: 0, amount: 0, count: 0 }
    );
  }

  IA.util = {
    $, $$, esc, pad, uid, todayISO, parseISO, docDate, shortDate, monthYear,
    parseNum, cleanNum, fmtMoney, fmtQty, lines, debounce,
  };
  IA.calc = { isBlankItem, filledItems, itemAmount, totals };
})(window);
