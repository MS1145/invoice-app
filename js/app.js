/* Invoices & purchase orders: state, storage, routing and views. */
(function () {
  'use strict';

  const { $, $$, esc, pad, uid, todayISO, shortDate, monthYear, docDate, cleanNum, fmtMoney, fmtQty, lines, debounce } = IA.util;
  const { totals, itemAmount, isBlankItem } = IA.calc;

  const KEY_SETTINGS = 'invoice-maker:settings';
  const KEY_DOC = 'invoice-maker:inv:'; // every invoice and purchase order is stored under its own key
  const COLS = ['make', 'model', 'cc', 'yom', 'chassis', 'engine', 'hs', 'qty', 'price'];
  const COL_LABEL = { make: 'Make', model: 'Model', cc: 'CC', yom: 'YOM', chassis: 'Chassis no', engine: 'Engine no', hs: 'HS code', qty: 'Qty', price: 'Unit price' };
  const DEFAULT_TERMS = ['Terms of Delivery', 'Transport Volume', 'Terms of Payment', 'Ocean Freight', 'Country of Origin', 'Partial Shipment', 'Transhipment'];
  const DEFAULT_PO_TERMS = ['Goods', 'Shipped from', 'Terms of Delivery', 'Transport Volume', 'Terms of Payment', 'Ocean Freight', 'Country of Origin', 'Partial Shipment', 'Transhipment'];
  const DEFAULT_BANK = ['Bank Name', 'Swift Code', 'Branch Name', 'Address', 'Account Name', 'Account No'];
  const DEFAULT_PO_NOTES = [
    'Please quote the PO number on the commercial invoice, packing list, bill of lading and all shipping documents.',
    'Chassis and engine numbers of the goods supplied must match those listed above exactly.',
    'Prices and terms are as per Supplier Proforma Invoice No. {PI}.',
  ].join('\n');
  const BASE_TITLE = document.title;

  const KIND = {
    invoice: { name: 'invoice', title: 'Proforma invoice', list: 'Invoices', all: 'All invoices', route: 'invoices', party: 'Messers', no: 'Invoice No', pdf: 'Proforma Invoice' },
    po: { name: 'purchase order', title: 'Purchase order', list: 'Purchase orders', all: 'All purchase orders', route: 'pos', party: 'Supplier', no: 'PO Number', pdf: 'Purchase Order' },
  };

  const ICON = {
    copy: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>',
    trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    x: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    print: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/></svg>',
  };

  /* ================= data ================= */

  const str = (v) => (v == null ? '' : String(v));
  const kvList = (list) => (Array.isArray(list) ? list.map((r) => ({ label: str(r && r.label), value: str(r && r.value) })) : null);
  const blankKv = (labels) => labels.map((label) => ({ label, value: '' }));
  const clone = (v) => JSON.parse(JSON.stringify(v));

  function defaultSettings() {
    return {
      company: { name: '', address: '', phone: '', email: '', gst: '', logo: '' },
      doc: { title: 'PROFORMA INVOICE', prefix: 'INV', digits: 2, start: 1, currencySymbol: '$', currencyLabel: 'US$', currencyName: 'US Dollars' },
      po: { title: 'PURCHASE ORDER', prefix: 'PO-{DATE}-', digits: 3, start: 1, signTitle: 'Authorised Signatory', terms: blankKv(DEFAULT_PO_TERMS), notes: DEFAULT_PO_NOTES },
      defaults: { invoiceOf: '', shippedFrom: '', paymentTerm: '', description: '', hs: '', terms: blankKv(DEFAULT_TERMS) },
      bank: blankKv(DEFAULT_BANK),
      signature: { title: 'SIGNATORY COMPANY', image: '' },
    };
  }

  function blankItem(hs) {
    return { make: '', model: '', cc: '', yom: '', chassis: '', engine: '', hs: str(hs), qty: '1', price: '' };
  }

  function normalizeSettings(s) {
    const base = defaultSettings();
    s = s && typeof s === 'object' ? s : {};
    const out = {
      company: Object.assign(base.company, s.company),
      doc: Object.assign(base.doc, s.doc),
      po: Object.assign(base.po, s.po),
      defaults: Object.assign(base.defaults, s.defaults),
      bank: kvList(s.bank) || base.bank,
      signature: Object.assign(base.signature, s.signature),
    };
    // older backups kept the phone line as "contact"
    if (!out.company.phone && out.company.contact) out.company.phone = str(out.company.contact).replace(/^\s*TEL\s*:\s*/i, '').trim();
    delete out.company.contact;
    out.defaults.terms = kvList(out.defaults.terms) || base.defaults.terms;
    out.po.terms = kvList(out.po.terms) || base.po.terms;
    return out;
  }

  const TEXT_FIELDS = ['number', 'buyerName', 'buyerAddress', 'invoiceOf', 'shippedFrom', 'paymentTerm', 'description',
    'piRef', 'supplierName', 'supplierAddress', 'supplierContact', 'shipToName', 'shipToAddress', 'shipToContact', 'notes'];

  function normalizeRecord(r) {
    r = r && typeof r === 'object' ? r : {};
    const now = Date.now();
    const out = { id: str(r.id) || uid(), type: r.type === 'po' ? 'po' : 'invoice', date: str(r.date) || todayISO() };
    TEXT_FIELDS.forEach((f) => { out[f] = str(r[f]); });
    out.items = (Array.isArray(r.items) ? r.items : []).map((it) => {
      const row = blankItem('');
      COLS.forEach((c) => { if (it && it[c] != null) row[c] = str(it[c]); });
      return row;
    });
    if (!out.items.length) out.items.push(blankItem(''));
    out.terms = kvList(r.terms) || [];
    out.bank = kvList(r.bank) || [];
    out.createdAt = +r.createdAt || now;
    out.updatedAt = +r.updatedAt || now;
    return out;
  }

  function load() {
    let settings = null;
    const records = [];
    try { settings = JSON.parse(localStorage.getItem(KEY_SETTINGS) || 'null'); } catch (e) { /* ignore */ }
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(KEY_DOC) === 0) {
        try { records.push(normalizeRecord(JSON.parse(localStorage.getItem(k)))); } catch (e) { /* skip broken entry */ }
      }
    }
    return { settings: normalizeSettings(settings), records };
  }

  let db = load();
  let current = null; // the document open in the editor/preview
  let isDraft = false; // true until the first edit saves it
  let view = '';
  let section = 'invoice'; // which list the user is working in
  let parties = new Map();

  const ofType = (type) => db.records.filter((r) => r.type === type);
  const partyName = (r) => (r.type === 'po' ? r.supplierName : r.buyerName);

  /* ================= saving ================= */

  const pending = { settings: false, ids: new Set(), removed: new Set() };

  function flush() {
    try {
      if (pending.settings) localStorage.setItem(KEY_SETTINGS, JSON.stringify(db.settings));
      pending.ids.forEach((id) => {
        const rec = db.records.find((r) => r.id === id);
        if (rec) localStorage.setItem(KEY_DOC + id, JSON.stringify(rec));
      });
      pending.removed.forEach((id) => localStorage.removeItem(KEY_DOC + id));
      pending.settings = false;
      pending.ids.clear();
      pending.removed.clear();
      setSaveState('saved');
    } catch (e) {
      setSaveState('error');
      toast('Could not save: the browser storage is full. Use smaller logo/stamp images, or export a backup and remove old documents.', 'error');
    }
  }
  const scheduleFlush = debounce(flush, 300);

  function markRecord(id) { pending.removed.delete(id); pending.ids.add(id); setSaveState('saving'); scheduleFlush(); }
  function markRemoved(id) { pending.ids.delete(id); pending.removed.add(id); setSaveState('saving'); scheduleFlush(); }
  function markSettings() { pending.settings = true; setSaveState('saving'); scheduleFlush(); }

  function setSaveState(state) {
    const el = $('#save-state');
    el.dataset.state = state;
    el.textContent = state === 'saving' ? 'Saving…' : state === 'error' ? 'Not saved' : 'All changes saved';
  }

  window.addEventListener('pagehide', () => scheduleFlush.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) scheduleFlush.flush(); });

  // Keep several open tabs in step.
  window.addEventListener('storage', (e) => {
    if (!e.key) return;
    if (e.key === KEY_SETTINGS) {
      db.settings = load().settings;
    } else if (e.key.indexOf(KEY_DOC) === 0) {
      const id = e.key.slice(KEY_DOC.length);
      if (current && current.id === id) return; // keep what is being edited here
      db.records = db.records.filter((r) => r.id !== id);
      if (e.newValue) { try { db.records.push(normalizeRecord(JSON.parse(e.newValue))); } catch (err) { /* ignore */ } }
    } else return;
    if (view === 'list') renderList();
    updateBrand();
  });

  /* ================= numbering ================= */

  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function nextNumber(type, date) {
    const cfg = type === 'po' ? db.settings.po : db.settings.doc;
    const prefix = str(cfg.prefix).replace(/\{DATE\}/gi, str(date || todayISO()).replace(/-/g, ''));
    const re = new RegExp('^' + escapeRe(prefix) + '(\\d+)$', 'i');
    let max = (parseInt(cfg.start, 10) || 1) - 1;
    ofType(type).forEach((r) => {
      const m = re.exec(r.number.trim());
      if (m) max = Math.max(max, parseInt(m[1], 10));
    });
    return prefix + pad(max + 1, Math.min(8, Math.max(1, parseInt(cfg.digits, 10) || 1)));
  }

  /** "Tel: …" and "Email: …" on separate lines, for the buyer / ship-to block */
  const companyContact = (c) => [c.phone ? 'Tel: ' + c.phone : '', c.email ? 'Email: ' + c.email : ''].filter(Boolean).join(String.fromCharCode(10));

  const fillTokens = (v, date) => str(v).replace(/\{MONTH\}/gi, monthYear(date));

  function newRecord(type) {
    const s = db.settings;
    const date = todayISO();
    if (type === 'po') {
      const c = s.company;
      return normalizeRecord({
        id: uid(), type: 'po', number: nextNumber('po', date), date,
        shipToName: c.name, shipToAddress: c.address,
        shipToContact: companyContact(c),
        items: [blankItem(s.defaults.hs)],
        terms: s.po.terms.map((t) => ({ label: t.label, value: fillTokens(t.value, date) })),
        bank: blankKv(DEFAULT_BANK),
        notes: s.po.notes,
      });
    }
    const d = s.defaults;
    return normalizeRecord({
      id: uid(), type: 'invoice', number: nextNumber('invoice', date), date,
      invoiceOf: fillTokens(d.invoiceOf, date), shippedFrom: fillTokens(d.shippedFrom, date),
      paymentTerm: fillTokens(d.paymentTerm, date), description: fillTokens(d.description, date),
      items: [blankItem(d.hs)],
      terms: d.terms.map((t) => ({ label: t.label, value: fillTokens(t.value, date) })),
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
    if (name === 'invoice' || name === 'po' || name === 'preview') {
      if (id === 'new') {
        const type = name === 'preview' ? (current && current.type) || 'invoice' : name;
        if (!current || !isDraft || current.type !== type) { current = newRecord(type); isDraft = true; }
      } else {
        const rec = db.records.find((r) => r.id === id);
        if (!rec) { history.replaceState(null, '', '#/' + KIND[section].route); return route(); }
        if (current !== rec) { current = rec; isDraft = false; }
      }
      section = current.type;
      return name === 'preview' ? showPreview() : showEditor();
    }
    if (name === 'settings') return showSettings();
    if (name === 'invoices' || name === 'pos') { section = name === 'pos' ? 'po' : 'invoice'; return showList(); }
    history.replaceState(null, '', db.records.length ? '#/invoices' : '#/invoice/new');
    route();
  }

  function showView(name) {
    view = name;
    $$('.view').forEach((v) => { v.hidden = v.id !== 'view-' + name; });
    $$('.nav-link').forEach((a) => a.classList.toggle('active', name === 'settings' ? a.dataset.nav === 'settings' : a.dataset.nav === section));
    $$('.new-label').forEach((el) => { el.textContent = 'New ' + KIND[section].name; });
    document.body.classList.toggle('has-doc', name === 'editor' || name === 'preview');
    window.scrollTo(0, 0);
  }

  const editUrl = (rec) => `#/${rec.type}/${isDraft && rec === current ? 'new' : rec.id}`;

  /* ================= editor ================= */

  const viewEditor = $('#view-editor');
  const itemsBody = $('#items-body');

  function showEditor() {
    showView('editor');
    const k = KIND[current.type];
    $$('[data-for]', viewEditor).forEach((el) => { el.hidden = el.dataset.for !== current.type; });
    $$('[data-field]', viewEditor).forEach((el) => { el.value = current[el.dataset.field] || ''; });
    $('#setup-banner').hidden = !!db.settings.company.name.trim();
    $('#ed-kind').textContent = k.title;
    $('#back-link').setAttribute('href', '#/' + k.route);
    $('#back-label').textContent = k.all;
    $('#terms-title').textContent = current.type === 'po' ? 'Terms & conditions' : 'Shipping & payment terms';
    updateParties();
    renderItems();
    termsEditor.render();
    if (current.type === 'po') poBankEditor.render();
    updateEditorHead();
    checkNumber();
    syncPrintHost();
  }

  function touch() {
    current.updatedAt = Date.now();
    if (isDraft) {
      isDraft = false;
      db.records.push(current);
      history.replaceState(null, '', `#/${current.type}/${current.id}`);
    }
    markRecord(current.id);
    updateEditorHead();
    syncPrintHostSoon();
  }

  function updateEditorHead() {
    const t = totals(current.items);
    const sym = db.settings.doc.currencySymbol;
    $('#ed-number').textContent = current.number || 'Untitled ' + KIND[current.type].name;
    $('#ed-meta').textContent = [partyName(current).trim(), shortDate(current.date), `${sym} ${fmtMoney(t.amount)}`]
      .filter(Boolean).join('  ·  ') + (isDraft ? '  ·  not saved until you type' : '');
  }

  function checkNumber() {
    const n = current.number.trim().toLowerCase();
    const clash = !!n && ofType(current.type).some((r) => r !== current && r.number.trim().toLowerCase() === n);
    $$('.number-warn').forEach((el) => { el.hidden = !clash; });
  }

  /* ----- remembered buyers, suppliers and ship-to parties ----- */

  function updateParties() {
    parties = new Map();
    const put = (name, info) => {
      const key = str(name).trim().toUpperCase();
      if (!key) return;
      const prev = parties.get(key) || {};
      parties.set(key, {
        name: str(name).trim(),
        address: info.address || prev.address || '',
        contact: info.contact || prev.contact || '',
        bank: info.bank && info.bank.some((b) => b.value.trim()) ? info.bank : prev.bank,
      });
    };
    db.records.slice().sort((a, b) => a.updatedAt - b.updatedAt).forEach((r) => {
      if (r === current) return;
      if (r.type === 'po') {
        put(r.supplierName, { address: r.supplierAddress, contact: r.supplierContact, bank: r.bank });
        put(r.shipToName, { address: r.shipToAddress, contact: r.shipToContact });
      } else {
        put(r.buyerName, { address: r.buyerAddress });
      }
    });
    const c = db.settings.company;
    if (c.name.trim() && !parties.has(c.name.trim().toUpperCase())) {
      put(c.name, { address: c.address, contact: companyContact(c) });
    }
    $('#parties').innerHTML = Array.from(parties.values()).map((p) => `<option value="${esc(p.name)}"></option>`).join('');
  }

  const AUTOFILL = {
    buyerName: { address: 'buyerAddress' },
    supplierName: { address: 'supplierAddress', contact: 'supplierContact', bank: true },
    shipToName: { address: 'shipToAddress', contact: 'shipToContact' },
  };

  /** Typing a name used before fills in the empty address, contact and (for suppliers) bank details. */
  function autofill(field) {
    const spec = AUTOFILL[field];
    const match = spec && parties.get(current[field].trim().toUpperCase());
    if (!match) return;
    ['address', 'contact'].forEach((k) => {
      const f = spec[k];
      if (f && !current[f].trim() && match[k]) {
        current[f] = match[k];
        $(`#view-editor [data-for="${current.type}"] [data-field="${f}"]`).value = match[k];
      }
    });
    if (spec.bank && match.bank && !current.bank.some((b) => b.value.trim())) {
      current.bank = clone(match.bank);
      poBankEditor.render();
    }
  }

  viewEditor.addEventListener('input', (e) => {
    const el = e.target;
    if (el.dataset.field) {
      const f = el.dataset.field;
      current[f] = el.value;
      if (f === 'number') checkNumber();
      if (AUTOFILL[f]) autofill(f);
      touch();
    } else if (el.dataset.col) {
      const i = +el.closest('tr').dataset.index;
      current.items[i][el.dataset.col] = el.value;
      updateRow(i);
      updateTotals();
      touch();
    }
  });

  // Tidy typed/pasted numbers when leaving a price or qty cell: "$ 1,775.00" -> "1775"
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

  /* ----- label/value list editor (terms, bank details) ----- */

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
  const poBankEditor = kvEditor($('#po-bank-list'), () => current.bank, touch);
  const bankEditor = kvEditor($('#bank-list'), () => db.settings.bank, settingsChanged);
  const defaultTermsEditor = kvEditor($('#default-terms'), () => db.settings.defaults.terms, settingsChanged);
  const poDefaultTermsEditor = kvEditor($('#po-default-terms'), () => db.settings.po.terms, settingsChanged);

  /* ================= preview & print ================= */

  const renderDoc = (rec) => (rec.type === 'po' ? IA.renderPoDoc(rec, db.settings) : IA.renderInvoiceDoc(rec, db.settings));

  function showPreview() {
    showView('preview');
    $('#preview-back').setAttribute('href', editUrl(current));
    $('#preview-title').textContent = [KIND[current.type].title, current.number, partyName(current).trim()].filter(Boolean).join(' · ');
    const paper = $('#preview-paper');
    paper.innerHTML = renderDoc(current);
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

  // The print copy is kept ready so Ctrl+P works too, with images already loaded.
  function syncPrintHost() {
    if (!current || (view !== 'editor' && view !== 'preview')) return;
    $('#print-host').innerHTML = `<div class="paper">${renderDoc(current)}</div>`;
  }
  const syncPrintHostSoon = debounce(syncPrintHost, 250);

  const pdfName = (rec) => [KIND[rec.type].pdf, rec.number, partyName(rec).trim()].filter(Boolean).join(' - ');

  async function printDoc() {
    syncPrintHost();
    const imgs = $$('#print-host img');
    await Promise.all(imgs.map((img) => (img.decode ? img.decode().catch(() => {}) : Promise.resolve())));
    window.print();
  }

  window.addEventListener('beforeprint', () => {
    if (document.body.classList.contains('has-doc') && current) {
      syncPrintHostSoon.flush();
      document.title = pdfName(current);
    }
  });
  window.addEventListener('afterprint', () => { document.title = BASE_TITLE; });

  /* ================= lists ================= */

  function showList() {
    showView('list');
    renderList();
  }

  function renderList() {
    const k = KIND[section];
    const q = $('#list-search').value.trim().toLowerCase();
    const sym = db.settings.doc.currencySymbol;
    const all = ofType(section).sort((a, b) =>
      b.date.localeCompare(a.date) || b.number.localeCompare(a.number, undefined, { numeric: true }));
    const shown = all.filter((r) => !q || [r.number, r.buyerName, r.supplierName, r.shipToName, r.piRef, r.description, r.buyerAddress, r.supplierAddress]
      .concat(r.items.map((it) => [it.make, it.model, it.chassis, it.engine].join(' ')))
      .join(' ').toLowerCase().includes(q));

    $('#list-title').textContent = k.list;
    $('#list-col-no').textContent = k.no;
    $('#list-col-party').textContent = k.party;
    $('#list-empty-title').textContent = `No ${k.list.toLowerCase()} yet`;
    $('#list-empty').hidden = all.length > 0;
    $('#list-card').hidden = all.length === 0;
    $('#list-note').hidden = all.length === 0;
    const grand = all.reduce((s, r) => s + totals(r.items).amount, 0);
    $('#list-summary').textContent = all.length
      ? `${all.length} ${all.length === 1 ? k.name : k.list.toLowerCase()} · ${sym} ${fmtMoney(grand)} in total`
      : '';

    $('#list-body').innerHTML = shown.length
      ? shown.map((r) => {
          const t = totals(r.items);
          const place = lines(r.type === 'po' ? r.supplierAddress : r.buyerAddress).slice(-1)[0] || '';
          return `<tr data-id="${esc(r.id)}">
            <td><a class="inv-link" href="#/${r.type}/${esc(r.id)}">${esc(r.number || 'Untitled')}</a></td>
            <td class="nowrap">${esc(shortDate(r.date))}</td>
            <td><div class="cell-main">${esc(partyName(r) || '—')}</div>${place ? `<div class="cell-sub">${esc(place)}</div>` : ''}</td>
            <td class="r">${esc(fmtQty(t.qty))}</td>
            <td class="r nowrap strong">${esc(sym)} ${fmtMoney(t.amount)}</td>
            <td class="r nowrap">
              <a class="icon-btn" href="#/preview/${esc(r.id)}" title="Preview and print" aria-label="Preview ${esc(r.number)}">${ICON.print}</a>
              <button type="button" class="icon-btn" data-list-act="dup" title="Duplicate" aria-label="Duplicate ${esc(r.number)}">${ICON.copy}</button>
              <button type="button" class="icon-btn danger" data-list-act="del" title="Delete" aria-label="Delete ${esc(r.number)}">${ICON.trash}</button>
            </td>
          </tr>`;
        }).join('')
      : `<tr><td colspan="6" class="no-results">Nothing matches “${esc(q)}”.</td></tr>`;
  }

  $('#list-search').addEventListener('input', renderList);
  $('#list-body').addEventListener('click', (e) => {
    const tr = e.target.closest('tr[data-id]');
    if (!tr) return;
    const rec = db.records.find((r) => r.id === tr.dataset.id);
    const b = e.target.closest('[data-list-act]');
    if (b) {
      if (b.dataset.listAct === 'dup') duplicate(rec);
      else removeRecord(rec);
    } else if (!e.target.closest('a, button')) {
      go(`${rec.type}/${rec.id}`);
    }
  });

  function openNew(rec, message) {
    db.records.push(rec);
    markRecord(rec.id);
    current = rec;
    isDraft = false;
    go(`${rec.type}/${rec.id}`);
    toast(message);
  }

  function duplicate(rec) {
    const date = todayISO();
    const copy = normalizeRecord(Object.assign(clone(rec), {
      id: uid(), number: nextNumber(rec.type, date), date, createdAt: Date.now(), updatedAt: Date.now(),
    }));
    openNew(copy, `Copied to ${copy.number}. Check the date and items.`);
  }

  function makePoFromInvoice(inv) {
    const po = newRecord('po');
    po.items = clone(inv.items);
    const n = totals(po.items).count;
    openNew(po, `Purchase order ${po.number} created with ${n} item${n === 1 ? '' : 's'} from ${inv.number || 'the invoice'}. Add the supplier and check the prices.`);
  }

  async function removeRecord(rec) {
    const ok = await confirmDialog(`Delete ${KIND[rec.type].name} ${rec.number || ''}`.trim() + '?', 'This cannot be undone.', 'Delete');
    if (!ok) return;
    const wasDraft = isDraft && rec === current;
    db.records = db.records.filter((r) => r !== rec);
    if (!wasDraft) markRemoved(rec.id);
    if (current === rec) { current = null; isDraft = false; }
    section = rec.type;
    go(KIND[rec.type].route);
    if (!wasDraft) toast(`${KIND[rec.type].title} deleted`);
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
    poDefaultTermsEditor.render();
    renderImages();
    updateNextNumbers();
  }

  function updateNextNumbers() {
    $('#next-invoice').textContent = nextNumber('invoice');
    $('#next-po').textContent = nextNumber('po');
  }

  function settingsChanged() {
    markSettings();
    updateBrand();
    if (view === 'settings') updateNextNumbers();
  }

  viewSettings.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.setting) return;
    const v = el.dataset.type === 'int' ? Math.max(1, parseInt(el.value, 10) || 1) : el.value;
    setPath(db.settings, el.dataset.setting, v);
    settingsChanged();
  });

  function renderImages() {
    const sig = db.settings.signature.image;
    $('#sig-preview').innerHTML = sig
      ? `<img src="${esc(sig)}" alt="Current stamp and signature">`
      : '<span class="muted">No image yet. Upload a scan or photo of your stamp and signature.</span>';
    $('[data-act="sig-remove"]').hidden = !sig;
    const logo = db.settings.company.logo;
    $('#logo-preview').innerHTML = logo
      ? `<img src="${esc(logo)}" alt="Current logo">`
      : '<span class="muted">No logo: the company name is printed instead.</span>';
    $('[data-act="logo-remove"]').hidden = !logo;
  }

  async function handleUpload(input, apply, clean, maxWidth, done) {
    const file = input.files[0];
    input.value = '';
    if (!file) return;
    try {
      apply(await prepareImage(file, clean, maxWidth));
      settingsChanged();
      renderImages();
      toast(done);
    } catch (err) {
      toast('Could not read that image. Try a PNG or JPG file.', 'error');
    }
  }

  $('#sig-file').addEventListener('change', (e) =>
    handleUpload(e.target, (url) => { db.settings.signature.image = url; }, $('#sig-clean').checked, 700, 'Signature image updated'));
  $('#logo-file').addEventListener('change', (e) =>
    handleUpload(e.target, (url) => { db.settings.company.logo = url; }, false, 600, 'Logo updated'));

  function prepareImage(file, clean, maxWidth) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const scale = Math.min(1, maxWidth / img.naturalWidth);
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
    const data = { app: 'invoice-maker', version: 2, exportedAt: new Date().toISOString(), settings: db.settings, invoices: db.records };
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
      toast('That file is not a backup from this app.', 'error');
      return;
    }
    const list = Array.isArray(data.invoices) ? data.invoices : [];
    const parts = [];
    if (data.settings) parts.push('your company settings (replacing the current ones)');
    if (list.length) parts.push(`${list.length} document${list.length === 1 ? '' : 's'} (a document already here is overwritten by its copy in the file; others are kept)`);
    const ok = await confirmDialog('Import this backup?', `This brings in ${parts.join(' and ')}.`, 'Import', false);
    if (!ok) return;
    if (data.settings) { db.settings = normalizeSettings(data.settings); pending.settings = true; }
    list.map(normalizeRecord).forEach((rec) => {
      db.records = db.records.filter((r) => r.id !== rec.id);
      db.records.push(rec);
      pending.ids.add(rec.id);
    });
    if (isDraft) { current = null; isDraft = false; }
    flush();
    updateBrand();
    toast(list.length ? `Imported ${list.length} document${list.length === 1 ? '' : 's'}` : 'Settings imported');
    if (view === 'settings') showSettings();
    else go(KIND[section].route);
  }

  async function eraseAll() {
    const ok = await confirmDialog('Erase all data in this browser?', 'Every invoice, purchase order and all settings will be removed. Export a backup first if you might need them.', 'Erase everything');
    if (!ok) return;
    Object.keys(localStorage).forEach((k) => { if (k === KEY_SETTINGS || k.indexOf(KEY_DOC) === 0) localStorage.removeItem(k); });
    pending.settings = false; pending.ids.clear(); pending.removed.clear();
    db = { settings: normalizeSettings(null), records: [] };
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
    toastTimer = setTimeout(() => { t.className = 'toast'; }, kind === 'error' ? 6000 : 3200);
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
    new() { current = newRecord(section); isDraft = true; go(`${section}/new`); },
    duplicate() { if (current) duplicate(current); },
    delete() { if (current) removeRecord(current); },
    'make-po'() { if (current && current.type === 'invoice') makePoFromInvoice(current); },
    preview() { go(isDraft ? 'preview/new' : 'preview/' + current.id); },
    print() { if (current) printDoc(); },
    'add-row'() { addRow(); },
    'clear-empty'() {
      const before = current.items.length;
      current.items = current.items.filter((it) => !isBlankItem(it));
      if (!current.items.length) current.items.push(blankItem(db.settings.defaults.hs));
      renderItems();
      if (current.items.length !== before) touch();
    },
    'add-term'() { termsEditor.add(); },
    'add-po-bank'() { poBankEditor.add(); },
    async 'reset-terms'() {
      const ok = await confirmDialog('Reset the terms?', `The terms on this ${KIND[current.type].name} are replaced with the defaults from Settings.`, 'Reset', false);
      if (!ok) return;
      const src = current.type === 'po' ? db.settings.po.terms : db.settings.defaults.terms;
      current.terms = src.map((t) => ({ label: t.label, value: fillTokens(t.value, current.date) }));
      termsEditor.render();
      touch();
    },
    'add-bank'() { bankEditor.add(); },
    'add-default-term'() { defaultTermsEditor.add(); },
    'add-po-default-term'() { poDefaultTermsEditor.add(); },
    'sig-remove'() { db.settings.signature.image = ''; settingsChanged(); renderImages(); },
    'logo-remove'() { db.settings.company.logo = ''; settingsChanged(); renderImages(); },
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
