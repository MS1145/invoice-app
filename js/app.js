/* Invoice Maker: state, storage, routing and views. */
(function () {
  'use strict';

  const { $, $$, esc, pad, uid, todayISO, shortDate, monthYear, parseNum, cleanNum, fmtMoney, fmtQty, lines, debounce } = IA.util;
  const { totals, itemAmount, isBlankItem } = IA.calc;

  const KEY_SETTINGS = 'invoice-maker:settings';
  const KEY_INV = 'invoice-maker:inv:';
  const COLS = ['make', 'model', 'cc', 'yom', 'chassis', 'engine', 'hs', 'qty', 'price'];
  const COL_LABEL = { make: 'Make', model: 'Model', cc: 'CC', yom: 'YOM', chassis: 'Chassis no', engine: 'Engine no', hs: 'HS code', qty: 'Qty', price: 'Unit price' };
  const DEFAULT_TERMS = ['Terms of Delivery', 'Transport Volume', 'Terms of Payment', 'Ocean Freight', 'Country of Origin', 'Partial Shipment', 'Transhipment'];
  const DEFAULT_BANK = ['Bank Name', 'Swift Code', 'Branch Name', 'Address', 'Account Name', 'Account No'];
  const BASE_TITLE = document.title;

  const ICON = {
    copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/></svg>',
  };

  /* ================= data ================= */

  function defaultSettings() {
    return {
      company: { name: '', address: '', contact: '' },
      doc: { title: 'PROFORMA INVOICE', prefix: 'INV', digits: 2, start: 1, currencySymbol: '$', currencyLabel: 'US$' },
      defaults: { invoiceOf: '', shippedFrom: '', paymentTerm: '', description: '', hs: '', terms: DEFAULT_TERMS.map((label) => ({ label, value: '' })) },
      bank: DEFAULT_BANK.map((label) => ({ label, value: '' })),
      signature: { title: 'SIGNATORY COMPANY', image: '' },
    };
  }

  const str = (v) => (v == null ? '' : String(v));
  const kvList = (list) => (Array.isArray(list) ? list.map((r) => ({ label: str(r && r.label), value: str(r && r.value) })) : null);

  function blankItem(hs) {
    return { make: '', model: '', cc: '', yom: '', chassis: '', engine: '', hs: str(hs), qty: '1', price: '' };
  }

  function normalizeSettings(s) {
    const base = defaultSettings();
    s = s && typeof s === 'object' ? s : {};
    const out = {
      company: Object.assign(base.company, s.company),
      doc: Object.assign(base.doc, s.doc),
      defaults: Object.assign(base.defaults, s.defaults),
      bank: kvList(s.bank) || base.bank,
      signature: Object.assign(base.signature, s.signature),
    };
    out.defaults.terms = kvList(out.defaults.terms) || base.defaults.terms;
    return out;
  }

  function normalizeInvoice(inv) {
    inv = inv && typeof inv === 'object' ? inv : {};
    const now = Date.now();
    const out = {
      id: str(inv.id) || uid(),
      number: str(inv.number), date: str(inv.date) || todayISO(),
      buyerName: str(inv.buyerName), buyerAddress: str(inv.buyerAddress),
      invoiceOf: str(inv.invoiceOf), shippedFrom: str(inv.shippedFrom),
      paymentTerm: str(inv.paymentTerm), description: str(inv.description),
      items: (Array.isArray(inv.items) ? inv.items : []).map((it) => {
        const row = blankItem('');
        COLS.forEach((c) => { if (it && it[c] != null) row[c] = str(it[c]); });
        return row;
      }),
      terms: kvList(inv.terms) || [],
      createdAt: +inv.createdAt || now,
      updatedAt: +inv.updatedAt || now,
    };
    if (!out.items.length) out.items.push(blankItem(''));
    return out;
  }

  function load() {
    let settings = null;
    const invoices = [];
    try { settings = JSON.parse(localStorage.getItem(KEY_SETTINGS) || 'null'); } catch (e) { /* ignore */ }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(KEY_INV) === 0) {
        try { invoices.push(normalizeInvoice(JSON.parse(localStorage.getItem(k)))); } catch (e) { /* skip broken entry */ }
      }
    }
    return { settings: normalizeSettings(settings), invoices };
  }

  let db = load();
  let current = null; // the invoice open in the editor/preview
  let isDraft = false; // true until the first edit saves it
  let view = '';
  let customers = new Map();

  /* ================= saving ================= */

  const pending = { settings: false, ids: new Set(), removed: new Set() };

  function flush() {
    try {
      if (pending.settings) localStorage.setItem(KEY_SETTINGS, JSON.stringify(db.settings));
      pending.ids.forEach((id) => {
        const inv = db.invoices.find((i) => i.id === id);
        if (inv) localStorage.setItem(KEY_INV + id, JSON.stringify(inv));
      });
      pending.removed.forEach((id) => localStorage.removeItem(KEY_INV + id));
      pending.settings = false;
      pending.ids.clear();
      pending.removed.clear();
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      toast('Could not save: the browser storage is full. Use a smaller signature image or export a backup and remove old invoices.', 'error');
    }
  }
  const scheduleFlush = debounce(flush, 300);

  function markInvoice(id) { pending.removed.delete(id); pending.ids.add(id); setSaveState('saving'); scheduleFlush(); }
  function markRemoved(id) { pending.ids.delete(id); pending.removed.add(id); setSaveState('saving'); scheduleFlush(); }
  function markSettings() { pending.settings = true; setSaveState('saving'); scheduleFlush(); }

  function setSaveState(state) {
    const el = $('#save-state');
    el.dataset.state = state;
    el.textContent = state === 'saving' ? 'Saving…' : state === 'error' ? 'Not saved' : 'All changes saved';
  }

  window.addEventListener('pagehide', () => scheduleFlush.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) scheduleFlush.flush(); });

  // Keep several open tabs in step (each invoice is stored under its own key).
  window.addEventListener('storage', (e) => {
    if (!e.key) return;
    if (e.key === KEY_SETTINGS) {
      db.settings = load().settings;
    } else if (e.key.indexOf(KEY_INV) === 0) {
      const id = e.key.slice(KEY_INV.length);
      if (current && current.id === id) return; // keep what is being edited here
      db.invoices = db.invoices.filter((i) => i.id !== id);
      if (e.newValue) { try { db.invoices.push(normalizeInvoice(JSON.parse(e.newValue))); } catch (err) { /* ignore */ } }
    } else return;
    if (view === 'list') renderList();
    updateBrand();
  });

  /* ================= numbering ================= */

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function nextNumber() {
    const d = db.settings.doc;
    const prefix = str(d.prefix);
    const re = new RegExp('^' + escapeRe(prefix) + '(\\d+)$', 'i');
    let max = (parseInt(d.start, 10) || 1) - 1;
    db.invoices.forEach((inv) => {
      const m = re.exec(inv.number.trim());
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return prefix + pad(max + 1, Math.min(8, Math.max(1, parseInt(d.digits, 10) || 1)));
  }

  function newInvoice() {
    const d = db.settings.defaults;
    const date = todayISO();
    const fill = (v) => str(v).replace(/\{MONTH\}/gi, monthYear(date));
    return normalizeInvoice({
      id: uid(), number: nextNumber(), date,
      invoiceOf: fill(d.invoiceOf), shippedFrom: fill(d.shippedFrom),
      paymentTerm: fill(d.paymentTerm), description: fill(d.description),
      items: [blankItem(d.hs)],
      terms: d.terms.map((t) => ({ label: t.label, value: fill(t.value) })),
    });
  }

  /* ================= routing ================= */

  function go(path) {
    const url = '#/' + path;
    if (location.hash === url) route();
    else location.hash = url;
  }

  function route() {
    const [name, id] = location.hash.replace(/^#\/?/, '').split('/');
    if (name === 'invoice' || name === 'preview') {
      if (id === 'new') {
        if (!current || !isDraft) { current = newInvoice(); isDraft = true; }
      } else {
        const inv = db.invoices.find((i) => i.id === id);
        if (!inv) { history.replaceState(null, '', '#/invoices'); return route(); }
        if (current !== inv) { current = inv; isDraft = false; }
      }
      return name === 'invoice' ? showEditor() : showPreview();
    }
    if (name === 'settings') return showSettings();
    if (name === 'invoices') return showList();
    history.replaceState(null, '', db.invoices.length ? '#/invoices' : '#/invoice/new');
    route();
  }

  function showView(name) {
    view = name;
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
    $$('.nav-link').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
    document.body.classList.toggle('has-invoice', name === 'editor' || name === 'preview');
    window.scrollTo(0, 0);
  }

  const invoiceUrl = (inv) => '#/invoice/' + (isDraft && inv === current ? 'new' : inv.id);

  /* ================= editor ================= */

  const viewEditor = $('#view-editor');
  const itemsBody = $('#items-body');

  function showEditor() {
    showView('editor');
    $$('[data-field]', viewEditor).forEach((el) => { el.value = current[el.dataset.field] || ''; });
    $('#setup-banner').hidden = !!db.settings.company.name.trim();
    updateCustomers();
    renderItems();
    termsEditor.render();
    updateEditorHead();
    checkNumber();
    syncPrintHost();
  }

  function touch() {
    current.updatedAt = Date.now();
    if (isDraft) {
      isDraft = false;
      db.invoices.push(current);
      history.replaceState(null, '', '#/invoice/' + current.id);
    }
    markInvoice(current.id);
    updateEditorHead();
    syncPrintHostSoon();
  }

  function updateEditorHead() {
    const t = totals(current.items);
    const sym = db.settings.doc.currencySymbol;
    $('#ed-number').textContent = current.number || 'Untitled invoice';
    $('#ed-meta').textContent = [current.buyerName.trim(), shortDate(current.date), `${sym} ${fmtMoney(t.amount)}`]
      .filter(Boolean).join('  ·  ') + (isDraft ? '  ·  not saved until you type' : '');
  }

  function checkNumber() {
    const n = current.number.trim().toLowerCase();
    const clash = !!n && db.invoices.some((i) => i !== current && i.number.trim().toLowerCase() === n);
    $('#number-warn').hidden = !clash;
  }

  function updateCustomers() {
    customers = new Map();
    db.invoices.slice().sort((a, b) => a.updatedAt - b.updatedAt).forEach((i) => {
      const name = i.buyerName.trim();
      if (name) customers.set(name.toUpperCase(), i);
    });
    $('#customers').innerHTML = Array.from(customers.values()).map((i) => `<option value="${esc(i.buyerName.trim())}"></option>`).join('');
  }

  function maybeFillAddress() {
    if (current.buyerAddress.trim()) return;
    const match = customers.get(current.buyerName.trim().toUpperCase());
    if (match && match !== current && match.buyerAddress) {
      current.buyerAddress = match.buyerAddress;
      $('[data-field="buyerAddress"]').value = match.buyerAddress;
    }
  }

  viewEditor.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.field) {
      const f = el.dataset.field;
      current[f] = el.value;
      if (f === 'number') checkNumber();
      if (f === 'buyerName') maybeFillAddress();
      touch();
    } else if (el.dataset.col) {
      const i = +el.closest('tr').dataset.index;
      current.items[i][el.dataset.col] = el.value;
      updateRow(i);
      updateTotals();
      touch();
    }
  });

  // Tidy pasted/typed numbers when leaving a price or qty cell: "$ 1,775.00" -> "1775"
  itemsBody.addEventListener('focusout', (e) => {
    const el = e.target;
    if (el.dataset.col !== 'price' && el.dataset.col !== 'qty') return;
    const cleaned = cleanNum(el.value);
    if (cleaned !== el.value) {
      el.value = cleaned;
      current.items[+el.closest('tr').dataset.index][el.dataset.col] = cleaned;
      touch();
    }
  });

  /* ----- items grid ----- */

  function cellAttrs(c) {
    if (c === 'qty' || c === 'price') return 'inputmode="decimal" class="num"';
    if (c === 'chassis' || c === 'engine') return 'class="mono"';
    return '';
  }

  function renderItems() {
    $$('.cur-label').forEach((el) => { el.textContent = db.settings.doc.currencyLabel; });
    itemsBody.innerHTML = current.items.map((it, i) => `<tr data-index="${i}">
      <td class="col-no">${i + 1}</td>
      ${COLS.map((c) => `<td class="col-${c}"><input data-col="${c}" value="${esc(it[c])}" ${cellAttrs(c)} autocomplete="off" spellcheck="false" aria-label="${COL_LABEL[c]}, row ${i + 1}"></td>`).join('')}
      <td class="col-amount r"><output>${fmtMoney(itemAmount(it))}</output></td>
      <td class="col-actions">
        <button type="button" class="icon-btn" data-row-act="dup" title="Duplicate row" aria-label="Duplicate row ${i + 1}">${ICON.copy}</button>
        <button type="button" class="icon-btn danger" data-row-act="del" title="Delete row" aria-label="Delete row ${i + 1}">${ICON.x}</button>
      </td>
    </tr>`).join('');
    updateTotals();
  }

  function updateRow(i) {
    const tr = itemsBody.children[i];
    if (tr) tr.querySelector('output').textContent = fmtMoney(itemAmount(current.items[i]));
  }

  function updateTotals() {
    const t = totals(current.items);
    $('#tot-qty').textContent = fmtQty(t.qty);
    $('#tot-amount').textContent = `${db.settings.doc.currencySymbol} ${fmtMoney(t.amount)}`;
    $('#items-count').textContent = t.count === 1 ? '1 item' : `${t.count} items`;
  }

  function focusCell(row, col) {
    const el = itemsBody.querySelector(`tr[data-index="${row}"] input[data-col="${col}"]`);
    if (el) { el.focus(); el.select(); }
  }

  function addRow(focusCol) {
    const last = current.items[current.items.length - 1];
    current.items.push(blankItem((last && last.hs) || db.settings.defaults.hs));
    renderItems();
    focusCell(current.items.length - 1, focusCol || 'make');
  }

  itemsBody.addEventListener('click', (e) => {
    const b = e.target.closest('[data-row-act]');
    if (!b) return;
    const i = +b.closest('tr').dataset.index;
    if (b.dataset.rowAct === 'del') {
      current.items.splice(i, 1);
      if (!current.items.length) current.items.push(blankItem(db.settings.defaults.hs));
      renderItems();
    } else {
      current.items.splice(i + 1, 0, Object.assign({}, current.items[i], { chassis: '', engine: '' }));
      renderItems();
      focusCell(i + 1, 'chassis');
    }
    touch();
  });

  itemsBody.addEventListener('keydown', (e) => {
    const el = e.target;
    if (!el.dataset.col || e.altKey || e.ctrlKey || e.metaKey) return;
    const i = +el.closest('tr').dataset.index;
    const col = el.dataset.col;
    if (e.key === 'Enter' || e.key === 'ArrowDown') {
      e.preventDefault();
      if (i < current.items.length - 1) return focusCell(i + 1, col);
      if (e.key === 'Enter' && !isBlankItem(current.items[i])) addRow(col);
    } else if (e.key === 'ArrowUp' && i > 0) {
      e.preventDefault();
      focusCell(i - 1, col);
    }
  });

  // Paste a block copied from Excel: fills cells to the right and rows below.
  itemsBody.addEventListener('paste', (e) => {
    const el = e.target;
    if (!el.dataset.col) return;
    const text = (e.clipboardData || window.clipboardData).getData('text/plain') || '';
    const trimmed = text.replace(/(\r?\n)+$/, '');
    if (!/[\t\n]/.test(trimmed)) return; // a single value: let the browser paste it
    e.preventDefault();
    let rows = trimmed.split(/\r?\n/).map((line) => line.split('\t'));
    const startCol = COLS.indexOf(el.dataset.col);
    const startRow = +el.closest('tr').dataset.index;
    // A block copied from the "No." column onwards: drop the row numbers.
    if (startCol === 0 && rows.every((r) => r.length >= 10 && /^\s*\d+\s*$/.test(r[0]))) rows = rows.map((r) => r.slice(1));
    rows.forEach((r, k) => {
      const idx = startRow + k;
      while (current.items.length <= idx) current.items.push(blankItem(db.settings.defaults.hs));
      r.forEach((cell, j) => {
        const c = COLS[startCol + j];
        if (!c) return;
        const v = cell.trim();
        current.items[idx][c] = c === 'qty' || c === 'price' ? cleanNum(v) : v;
      });
    });
    renderItems();
    touch();
    toast(rows.length === 1 ? 'Pasted 1 row' : `Pasted ${rows.length} rows`);
  });

  /* ----- label/value list editor (terms, bank) ----- */

  function kvEditor(container, getList, onChange) {
    function render() {
      const list = getList();
      container.innerHTML = list.length
        ? list.map((r, i) => `<div class="kv-row" data-index="${i}">
            <input class="kv-label" data-k="label" value="${esc(r.label)}" placeholder="Label" aria-label="Label, line ${i + 1}">
            <input class="kv-value" data-k="value" value="${esc(r.value)}" placeholder="Value" aria-label="Value, line ${i + 1}">
            <button type="button" class="icon-btn danger" data-kv-del title="Remove line" aria-label="Remove line ${i + 1}">${ICON.x}</button>
          </div>`).join('')
        : '<p class="empty-note">No lines yet.</p>';
    }
    container.addEventListener('input', (e) => {
      const row = e.target.closest('.kv-row');
      if (!row || !e.target.dataset.k) return;
      getList()[+row.dataset.index][e.target.dataset.k] = e.target.value;
      onChange();
    });
    container.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kv-del]');
      if (!b) return;
      getList().splice(+b.closest('.kv-row').dataset.index, 1);
      render();
      onChange();
    });
    return {
      render,
      add() {
        getList().push({ label: '', value: '' });
        render();
        onChange();
        const inputs = container.querySelectorAll('.kv-label');
        if (inputs.length) inputs[inputs.length - 1].focus();
      },
    };
  }

  const termsEditor = kvEditor($('#terms-list'), () => current.terms, touch);
  const bankEditor = kvEditor($('#bank-list'), () => db.settings.bank, settingsChanged);
  const defaultTermsEditor = kvEditor($('#default-terms'), () => db.settings.defaults.terms, settingsChanged);

  /* ================= preview & print ================= */

  function showPreview() {
    showView('preview');
    $('#preview-back').setAttribute('href', invoiceUrl(current));
    $('#preview-title').textContent = [current.number, current.buyerName.trim()].filter(Boolean).join(' · ');
    const paper = $('#preview-paper');
    paper.innerHTML = IA.renderInvoiceDoc(current, db.settings);
    $$('img', paper).forEach((img) => img.addEventListener('load', fitPreview));
    fitPreview();
    syncPrintHost();
  }

  function fitPreview() {
    if (view !== 'preview') return;
    const stage = $('#preview-stage');
    const frame = $('#preview-frame');
    const paper = $('#preview-paper');
    paper.style.transform = '';
    const w = paper.offsetWidth;
    const s = Math.min(1, (stage.clientWidth - 24) / w);
    paper.style.transform = s < 1 ? `scale(${s})` : '';
    frame.style.width = w * s + 'px';
    frame.style.height = paper.offsetHeight * s + 'px';
  }
  window.addEventListener('resize', fitPreview);

  // The print copy is kept ready so Ctrl+P works too, with the stamp already loaded.
  function syncPrintHost() {
    if (!current || (view !== 'editor' && view !== 'preview')) return;
    $('#print-host').innerHTML = `<div class="paper">${IA.renderInvoiceDoc(current, db.settings)}</div>`;
  }
  const syncPrintHostSoon = debounce(syncPrintHost, 250);

  const pdfName = (inv) => ['Proforma Invoice', inv.number, inv.buyerName.trim()].filter(Boolean).join(' - ');

  async function printInvoice() {
    syncPrintHost();
    const imgs = $$('#print-host img');
    await Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));
    window.print();
  }

  window.addEventListener('beforeprint', () => {
    if (document.body.classList.contains('has-invoice') && current) {
      syncPrintHostSoon.flush();
      document.title = pdfName(current);
    }
  });
  window.addEventListener('afterprint', () => { document.title = BASE_TITLE; });

  /* ================= list ================= */

  function showList() {
    showView('list');
    renderList();
  }

  function renderList() {
    const q = $('#list-search').value.trim().toLowerCase();
    const sym = db.settings.doc.currencySymbol;
    const all = db.invoices.slice().sort((a, b) =>
      b.date.localeCompare(a.date) || b.number.localeCompare(a.number, undefined, { numeric: true }));
    const shown = all.filter((inv) => !q || [inv.number, inv.buyerName, inv.description, inv.buyerAddress]
      .concat(inv.items.map((it) => [it.make, it.model, it.chassis, it.engine].join(' ')))
      .join(' ').toLowerCase().includes(q));

    $('#list-empty').hidden = all.length > 0;
    $('#list-card').hidden = all.length === 0;
    $('#list-note').hidden = all.length === 0;
    const grand = all.reduce((s, inv) => s + totals(inv.items).amount, 0);
    $('#list-summary').textContent = all.length
      ? `${all.length} invoice${all.length === 1 ? '' : 's'} · ${sym} ${fmtMoney(grand)} in total`
      : '';

    $('#list-body').innerHTML = shown.length
      ? shown.map((inv) => {
          const t = totals(inv.items);
          const place = lines(inv.buyerAddress).slice(-1)[0] || '';
          return `<tr data-id="${esc(inv.id)}">
            <td><a class="inv-link" href="#/invoice/${esc(inv.id)}">${esc(inv.number || 'Untitled')}</a></td>
            <td class="nowrap">${esc(shortDate(inv.date))}</td>
            <td><div class="cell-main">${esc(inv.buyerName || '—')}</div>${place ? `<div class="cell-sub">${esc(place)}</div>` : ''}</td>
            <td class="r">${esc(fmtQty(t.qty))}</td>
            <td class="r nowrap strong">${esc(sym)} ${fmtMoney(t.amount)}</td>
            <td class="r nowrap">
              <a class="icon-btn" href="#/preview/${esc(inv.id)}" title="Preview and print" aria-label="Preview ${esc(inv.number)}">${ICON.print}</a>
              <button type="button" class="icon-btn" data-list-act="dup" title="Duplicate" aria-label="Duplicate ${esc(inv.number)}">${ICON.copy}</button>
              <button type="button" class="icon-btn danger" data-list-act="del" title="Delete" aria-label="Delete ${esc(inv.number)}">${ICON.trash}</button>
            </td>
          </tr>`;
        }).join('')
      : `<tr><td colspan="6" class="no-results">No invoices match “${esc(q)}”.</td></tr>`;
  }

  $('#list-search').addEventListener('input', renderList);
  $('#list-body').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const inv = db.invoices.find((i) => i.id === tr.dataset.id);
    const b = e.target.closest('[data-list-act]');
    if (b) {
      if (b.dataset.listAct === 'dup') duplicate(inv);
      else removeInvoice(inv);
    } else if (!e.target.closest('a, button')) {
      go('invoice/' + inv.id);
    }
  });

  function duplicate(inv) {
    const copy = normalizeInvoice(JSON.parse(JSON.stringify(inv)));
    Object.assign(copy, { id: uid(), number: nextNumber(), date: todayISO(), createdAt: Date.now(), updatedAt: Date.now() });
    db.invoices.push(copy);
    markInvoice(copy.id);
    current = copy;
    isDraft = false;
    go('invoice/' + copy.id);
    toast(`Copied to ${copy.number}. Check the date and items.`);
  }

  async function removeInvoice(inv) {
    const ok = await confirmDialog(`Delete invoice ${inv.number || ''}?`.replace(' ?', '?'), 'This cannot be undone.', 'Delete');
    if (!ok) return;
    const wasDraft = isDraft && inv === current;
    db.invoices = db.invoices.filter((i) => i !== inv);
    if (!wasDraft) markRemoved(inv.id);
    if (current === inv) { current = null; isDraft = false; }
    go('invoices');
    if (!wasDraft) toast('Invoice deleted');
  }

  /* ================= settings ================= */

  const viewSettings = $('#view-settings');

  function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? o : o[k]), obj); }
  function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    keys.reduce((o, k) => o[k], obj)[last] = value;
  }

  function showSettings() {
    showView('settings');
    $$('[data-setting]', viewSettings).forEach((el) => { el.value = str(getPath(db.settings, el.dataset.setting)); });
    bankEditor.render();
    defaultTermsEditor.render();
    renderSignature();
    $('#next-number').textContent = nextNumber();
  }

  function settingsChanged() {
    markSettings();
    updateBrand();
    if (view === 'settings') $('#next-number').textContent = nextNumber();
  }

  viewSettings.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.setting) return;
    const v = el.dataset.type === 'int' ? Math.max(1, parseInt(el.value, 10) || 1) : el.value;
    setPath(db.settings, el.dataset.setting, v);
    settingsChanged();
  });

  function renderSignature() {
    const img = db.settings.signature.image;
    $('#sig-preview').innerHTML = img
      ? `<img src="${esc(img)}" alt="Current stamp and signature">`
      : '<span class="muted">No image yet. Upload a scan or photo of your stamp and signature.</span>';
    $('[data-act="sig-remove"]').hidden = !img;
  }

  $('#sig-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      db.settings.signature.image = await prepareImage(file, $('#sig-clean').checked);
      settingsChanged();
      renderSignature();
      toast('Signature image updated');
    } catch (err) {
      toast('Could not read that image. Try a PNG or JPG file.', 'error');
    }
  });

  function prepareImage(file, clean) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const scale = Math.min(1, 700 / img.naturalWidth);
          const w = Math.max(1, Math.round(img.naturalWidth * scale));
          const h = Math.max(1, Math.round(img.naturalHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          if (clean) removePaper(ctx, w, h);
          resolve(canvas.toDataURL('image/png'));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  /**
   * Make the paper behind a photographed stamp transparent.
   * The paper brightness is estimated per area (photos are often unevenly lit), then
   * pixels close to it fade out while ink (darker or coloured) stays.
   */
  function removePaper(ctx, w, h) {
    const data = ctx.getImageData(0, 0, w, h);
    const p = data.data;
    const lum = (i) => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    const cell = Math.max(16, Math.round(Math.min(w, h) / 6));
    const gw = Math.ceil(w / cell);
    const gh = Math.ceil(h / cell);
    const grid = new Float32Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const vals = [];
        for (let y = gy * cell; y < Math.min(h, (gy + 1) * cell); y += 2) {
          for (let x = gx * cell; x < Math.min(w, (gx + 1) * cell); x += 2) vals.push(lum((y * w + x) * 4));
        }
        vals.sort((a, b) => a - b);
        grid[gy * gw + gx] = vals.length ? vals[Math.floor(vals.length * 0.8)] : 255;
      }
    }
    const bgAt = (x, y) => {
      const fx = Math.min(Math.max(x / cell - 0.5, 0), gw - 1);
      const fy = Math.min(Math.max(y / cell - 0.5, 0), gh - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const x1 = Math.min(x0 + 1, gw - 1), y1 = Math.min(y0 + 1, gh - 1);
      const tx = fx - x0, ty = fy - y0;
      const top = grid[y0 * gw + x0] * (1 - tx) + grid[y0 * gw + x1] * tx;
      const bot = grid[y1 * gw + x0] * (1 - tx) + grid[y1 * gw + x1] * tx;
      return top * (1 - ty) + bot * ty;
    };
    const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const r = p[i], g = p[i + 1], b = p[i + 2];
        const bg = Math.max(1, bgAt(x, y));
        const dark = Math.max(0, (bg - lum(i)) / bg);
        const sat = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
        const a = smooth(0.07, 0.3, Math.max(dark, sat * 0.9));
        if (a > 0 && a < 1) {
          // un-mix the paper colour from edge pixels so the ink stays crisp
          p[i] = Math.max(0, Math.min(255, (r - (1 - a) * bg) / a));
          p[i + 1] = Math.max(0, Math.min(255, (g - (1 - a) * bg) / a));
          p[i + 2] = Math.max(0, Math.min(255, (b - (1 - a) * bg) / a));
        }
        p[i + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(data, 0, 0);
  }

  /* ================= backup ================= */

  function exportBackup() {
    scheduleFlush.flush();
    const data = { app: 'invoice-maker', version: 1, exportedAt: new Date().toISOString(), settings: db.settings, invoices: db.invoices };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `invoices-backup-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Backup downloaded');
  }

  async function importBackup(file) {
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { data = null; }
    if (!data || typeof data !== 'object' || (!data.settings && !Array.isArray(data.invoices))) {
      toast('That file is not an invoice backup.', 'error');
      return;
    }
    const list = Array.isArray(data.invoices) ? data.invoices : [];
    const parts = [];
    if (data.settings) parts.push('your company settings (replacing the current ones)');
    if (list.length) parts.push(`${list.length} invoice${list.length === 1 ? '' : 's'} (an invoice already here is overwritten by its copy in the file; others are kept)`);
    const ok = await confirmDialog('Import this backup?', `This brings in ${parts.join(' and ')}.`, 'Import', false);
    if (!ok) return;
    if (data.settings) { db.settings = normalizeSettings(data.settings); pending.settings = true; }
    list.map(normalizeInvoice).forEach((inv) => {
      db.invoices = db.invoices.filter((i) => i.id !== inv.id);
      db.invoices.push(inv);
      pending.ids.add(inv.id);
    });
    if (isDraft) { current = null; isDraft = false; }
    flush();
    updateBrand();
    toast(list.length ? `Imported ${list.length} invoice${list.length === 1 ? '' : 's'}` : 'Settings imported');
    if (view === 'settings') showSettings();
    else go('invoices');
  }

  async function eraseAll() {
    const ok = await confirmDialog('Erase all data in this browser?', 'Every invoice and all settings will be removed. Export a backup first if you might need them.', 'Erase everything');
    if (!ok) return;
    Object.keys(localStorage).forEach((k) => { if (k === KEY_SETTINGS || k.indexOf(KEY_INV) === 0) localStorage.removeItem(k); });
    pending.settings = false; pending.ids.clear(); pending.removed.clear();
    db = { settings: normalizeSettings(null), invoices: [] };
    current = null;
    isDraft = false;
    updateBrand();
    toast('All data erased');
    go('invoices');
  }

  document.addEventListener('change', (e) => {
    if (e.target.classList.contains('import-input')) {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) importBackup(file);
    }
  });

  /* ================= shared UI ================= */

  function updateBrand() {
    const name = db.settings.company.name.trim();
    $('#brand-name').textContent = name || 'Invoice Maker';
  }

  let toastTimer = null;
  function toast(msg, kind) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast show' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.className = 'toast'; }, kind === 'error' ? 6000 : 2600);
  }

  function confirmDialog(title, body, okLabel, danger = true) {
    const dlg = $('#dlg');
    $('#dlg-title').textContent = title;
    $('#dlg-body').textContent = body;
    const ok = $('#dlg-ok');
    ok.textContent = okLabel || 'OK';
    ok.className = 'btn ' + (danger ? 'danger' : 'primary');
    dlg.returnValue = '';
    dlg.showModal();
    ok.focus();
    return new Promise((resolve) => dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true }));
  }

  const actions = {
    new() { current = newInvoice(); isDraft = true; go('invoice/new'); },
    duplicate() { if (current) duplicate(current); },
    delete() { if (current) removeInvoice(current); },
    preview() { go(isDraft ? 'preview/new' : 'preview/' + current.id); },
    print() { if (current) printInvoice(); },
    'add-row'() { addRow(); },
    'clear-empty'() {
      const before = current.items.length;
      current.items = current.items.filter((it) => !isBlankItem(it));
      if (!current.items.length) current.items.push(blankItem(db.settings.defaults.hs));
      renderItems();
      if (current.items.length !== before) touch();
    },
    'add-term'() { termsEditor.add(); },
    async 'reset-terms'() {
      const ok = await confirmDialog('Reset the terms?', 'The terms on this invoice are replaced with the defaults from Settings.', 'Reset', false);
      if (!ok) return;
      const fill = (v) => str(v).replace(/\{MONTH\}/gi, monthYear(current.date));
      current.terms = db.settings.defaults.terms.map((t) => ({ label: t.label, value: fill(t.value) }));
      termsEditor.render();
      touch();
    },
    'add-bank'() { bankEditor.add(); },
    'add-default-term'() { defaultTermsEditor.add(); },
    'sig-remove'() { db.settings.signature.image = ''; settingsChanged(); renderSignature(); },
    export: exportBackup,
    erase: eraseAll,
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (b && actions[b.dataset.act]) {
      e.preventDefault();
      actions[b.dataset.act](b);
    }
  });

  // Ctrl/Cmd+S: nothing to do (autosave) but don't open the browser's "save page" dialog.
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      scheduleFlush.flush();
      toast('Saved');
    }
  });

  window.addEventListener('hashchange', route);
  setSaveState('saved');
  updateBrand();
  route();
})();
