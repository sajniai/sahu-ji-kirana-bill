/* साहू जी किराना - बिल जनरेटर. Zero dependencies, works offline after first load. */
(function () {
  'use strict';

  var KEY_NEXT = 'sjk_next_bill_no';
  var KEY_HISTORY = 'sjk_bill_history';
  var KEY_ITEMS = 'sjk_known_items';
  var HISTORY_MAX = 100;

  // ---------- storage helpers ----------
  function lsGet(key, fallback) {
    try {
      var v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function lsSet(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full / private mode */ }
  }

  // ---------- pure helpers (also exported for tests) ----------
  function parseNum(s) {
    if (typeof s === 'number') return s;
    s = String(s == null ? '' : s).trim()
      .replace(/[०-९]/g, function (d) { return String(d.charCodeAt(0) - 0x0966); })
      .replace(/,/g, '.');
    if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return NaN;
    return parseFloat(s);
  }
  function round2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  function lineAmount(qty, rate) { return round2(qty * rate); }
  function billTotal(items) {
    return round2(items.reduce(function (s, it) { return s + lineAmount(it.qty, it.rate); }, 0));
  }
  function trimNum(n) {
    var r = Math.round(n * 1000) / 1000;
    return String(r);
  }
  function formatMoney(n) {
    var r = round2(n);
    var whole = Math.abs(r - Math.round(r)) < 1e-9;
    return r.toLocaleString('en-IN', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  }
  function formatTotal(n) { return '₹' + formatMoney(n) + '/-'; }
  function todayStr() {
    var d = new Date();
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return p(d.getDate()) + '/' + p(d.getMonth() + 1) + '/' + d.getFullYear();
  }
  function getNextNo() {
    var n = parseInt(lsGet(KEY_NEXT, 1), 10);
    return isNaN(n) || n < 1 ? 1 : n;
  }
  function billText(b) {
    var lines = ['साहू जी किराना', 'प्रो. Deepak Sahu · मो. 7000046070', 'क्रं. ' + b.billNo + '        दिनांक ' + b.date];
    if (b.customer) lines.push('ग्राहक: ' + b.customer);
    lines.push('');
    b.items.forEach(function (it) {
      lines.push(it.name + ' → ' + trimNum(it.qty) + 'kg → ' + trimNum(it.rate) + ' → ' + formatMoney(lineAmount(it.qty, it.rate)));
    });
    lines.push('--------------------');
    lines.push('कुल / Total: ' + formatTotal(billTotal(b.items)));
    return lines.join('\n');
  }

  window.SJK = {
    parseNum: parseNum, lineAmount: lineAmount, billTotal: billTotal,
    formatTotal: formatTotal, formatMoney: formatMoney, todayStr: todayStr, billText: billText
  };

  // ---------- state ----------
  var items = [];            // {name, qty, rate}
  var editingIndex = -1;     // item being edited
  var currentBillId = null;  // history id if this bill is saved / reopened
  var shownBill = null;      // bill currently displayed

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    formView: $('formView'), billView: $('billView'),
    billNo: $('billNo'), billDate: $('billDate'), custName: $('custName'),
    itemName: $('itemName'), itemQty: $('itemQty'), itemRate: $('itemRate'),
    liveAmount: $('liveAmount'), addItem: $('addItem'), cancelEditItem: $('cancelEditItem'),
    entryTitle: $('entryTitle'), itemsList: $('itemsList'), itemsEmpty: $('itemsEmpty'),
    itemCount: $('itemCount'), runningTotal: $('runningTotal'), generateBtn: $('generateBtn'),
    itemSuggest: $('itemSuggest'), editingBanner: $('editingBanner'), editingNo: $('editingNo'),
    historyList: $('historyList'), historyEmpty: $('historyEmpty'), historyCount: $('historyCount'),
    clearHistory: $('clearHistory'),
    slipNo: $('slipNo'), slipDate: $('slipDate'), slipCust: $('slipCust'),
    slipItems: $('slipItems'), slipTotal: $('slipTotal'),
    downloadBtn: $('downloadBtn'), shareBtn: $('shareBtn'), printBtn: $('printBtn'),
    editBtn: $('editBtn'), newBillBtn: $('newBillBtn'), backBtn: $('backBtn'),
    imgPreviewWrap: $('imgPreviewWrap'), imgPreview: $('imgPreview'),
    canvas: $('billCanvas'), toast: $('toast')
  };

  var toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.toast.hidden = true; }, 2600);
  }

  // ---------- item entry ----------
  function updateLive() {
    var q = parseNum(el.itemQty.value), r = parseNum(el.itemRate.value);
    el.liveAmount.textContent = (!isNaN(q) && !isNaN(r)) ? '₹' + formatMoney(lineAmount(q, r)) : '₹0';
  }

  function readEntry() {
    var name = el.itemName.value.trim();
    var q = parseNum(el.itemQty.value), r = parseNum(el.itemRate.value);
    var any = name || el.itemQty.value.trim() || el.itemRate.value.trim();
    if (!any) return { empty: true };
    if (!name) return { error: 'सामान का नाम लिखें / Enter item name' };
    if (isNaN(q) || q <= 0) return { error: 'सही मात्रा (kg) लिखें / Enter valid quantity' };
    if (isNaN(r) || r < 0) return { error: 'सही रेट लिखें / Enter valid rate' };
    return { item: { name: name, qty: q, rate: r } };
  }

  function clearEntry() {
    el.itemName.value = ''; el.itemQty.value = ''; el.itemRate.value = '';
    editingIndex = -1;
    el.addItem.textContent = '＋ जोड़ें / Add Item';
    el.entryTitle.textContent = 'सामान जोड़ें / Add Item';
    el.cancelEditItem.hidden = true;
    updateLive();
  }

  function addOrUpdateItem() {
    var res = readEntry();
    if (res.empty) { toast('सामान, मात्रा और रेट भरें / Fill item, qty and rate'); el.itemName.focus(); return; }
    if (res.error) { toast(res.error); return; }
    if (editingIndex >= 0) items[editingIndex] = res.item;
    else items.push(res.item);
    rememberItem(res.item.name);
    clearEntry();
    renderItems();
    el.itemName.focus();
  }

  function renderItems() {
    el.itemsList.innerHTML = '';
    el.itemsEmpty.hidden = items.length > 0;
    el.itemCount.textContent = items.length ? '(' + items.length + ')' : '';
    items.forEach(function (it, i) {
      var li = document.createElement('li');
      li.className = 'item';
      var name = document.createElement('div'); name.className = 'item-name'; name.textContent = (i + 1) + '. ' + it.name;
      var calc = document.createElement('div'); calc.className = 'item-calc';
      calc.textContent = trimNum(it.qty) + ' kg × ₹' + trimNum(it.rate) + '/kg';
      var amt = document.createElement('div'); amt.className = 'item-amt'; amt.textContent = '₹' + formatMoney(lineAmount(it.qty, it.rate));
      var btns = document.createElement('div'); btns.className = 'item-btns';
      var eb = document.createElement('button'); eb.type = 'button'; eb.className = 'item-edit'; eb.textContent = '✎ बदलें';
      eb.setAttribute('aria-label', 'Edit ' + it.name);
      eb.addEventListener('click', function () { startEditItem(i); });
      var db = document.createElement('button'); db.type = 'button'; db.className = 'item-del'; db.textContent = '🗑 हटाएं';
      db.setAttribute('aria-label', 'Remove ' + it.name);
      db.addEventListener('click', function () {
        items.splice(i, 1);
        if (editingIndex === i) clearEntry();
        else if (editingIndex > i) editingIndex--;
        renderItems();
      });
      btns.appendChild(eb); btns.appendChild(db);
      li.appendChild(name); li.appendChild(amt); li.appendChild(calc); li.appendChild(btns);
      el.itemsList.appendChild(li);
    });
    el.runningTotal.textContent = formatTotal(billTotal(items));
  }

  function startEditItem(i) {
    var it = items[i];
    editingIndex = i;
    el.itemName.value = it.name; el.itemQty.value = trimNum(it.qty); el.itemRate.value = trimNum(it.rate);
    el.addItem.textContent = '✓ सेव / Update Item';
    el.entryTitle.textContent = 'सामान बदलें / Edit Item ' + (i + 1);
    el.cancelEditItem.hidden = false;
    updateLive();
    $('entryCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
    el.itemName.focus();
  }

  function rememberItem(name) {
    var known = lsGet(KEY_ITEMS, []);
    if (!Array.isArray(known)) known = [];
    known = known.filter(function (k) { return k !== name; });
    known.unshift(name);
    lsSet(KEY_ITEMS, known.slice(0, 50));
    renderSuggest();
  }
  function renderSuggest() {
    var known = lsGet(KEY_ITEMS, []);
    el.itemSuggest.innerHTML = '';
    (Array.isArray(known) ? known : []).forEach(function (k) {
      var o = document.createElement('option'); o.value = k; el.itemSuggest.appendChild(o);
    });
  }

  // ---------- bill ----------
  function collectBill() {
    // include a filled-but-not-added entry row
    var res = readEntry();
    if (res.error) { toast(res.error); return null; }
    if (res.item) {
      if (editingIndex >= 0) items[editingIndex] = res.item; else items.push(res.item);
      rememberItem(res.item.name);
      clearEntry(); renderItems();
    } else if (editingIndex >= 0) {
      clearEntry();
    }
    if (!items.length) { toast('कम से कम एक सामान जोड़ें / Add at least one item'); el.itemName.focus(); return null; }
    var no = el.billNo.value.trim() || String(getNextNo());
    return {
      id: currentBillId,
      billNo: no,
      date: el.billDate.value.trim() || todayStr(),
      customer: el.custName.value.trim(),
      items: items.map(function (it) { return { name: it.name, qty: it.qty, rate: it.rate }; })
    };
  }

  function saveToHistory(bill) {
    var hist = lsGet(KEY_HISTORY, []);
    if (!Array.isArray(hist)) hist = [];
    if (bill.id) {
      var idx = hist.findIndex(function (h) { return h.id === bill.id; });
      if (idx >= 0) { bill.savedAt = hist[idx].savedAt; hist[idx] = bill; lsSet(KEY_HISTORY, hist); return; }
    }
    bill.id = 'b' + Date.now() + Math.random().toString(36).slice(2, 6);
    bill.savedAt = Date.now();
    hist.unshift(bill);
    lsSet(KEY_HISTORY, hist.slice(0, HISTORY_MAX));
    // advance bill number only for newly issued bills
    var n = parseInt(bill.billNo, 10);
    if (!isNaN(n) && String(n) === String(bill.billNo).trim() && n >= getNextNo()) lsSet(KEY_NEXT, n + 1);
    else if (isNaN(n)) lsSet(KEY_NEXT, getNextNo() + 1);
  }

  function renderSlip(b) {
    el.slipNo.textContent = b.billNo;
    el.slipDate.textContent = b.date;
    el.slipCust.textContent = b.customer || '—';
    el.slipItems.innerHTML = '';
    b.items.forEach(function (it) {
      var row = document.createElement('div'); row.className = 'slip-row';
      [it.name, trimNum(it.qty) + ' kg', trimNum(it.rate), formatMoney(lineAmount(it.qty, it.rate))].forEach(function (t, j) {
        var s = document.createElement('span');
        s.textContent = t;
        if (j > 0) s.className = 'arrow';
        row.appendChild(s);
      });
      el.slipItems.appendChild(row);
    });
    el.slipTotal.textContent = formatTotal(billTotal(b.items));
  }

  function showBill(b) {
    shownBill = b;
    renderSlip(b);
    el.formView.hidden = true;
    el.billView.hidden = false;
    el.imgPreviewWrap.hidden = true;
    window.scrollTo(0, 0);
  }
  function showForm() {
    el.billView.hidden = true;
    el.formView.hidden = false;
    window.scrollTo(0, 0);
  }

  function generate() {
    var b = collectBill();
    if (!b) return;
    saveToHistory(b);
    currentBillId = b.id;
    el.editingBanner.hidden = false;
    el.editingNo.textContent = '(क्रं. ' + b.billNo + ')';
    showBill(b);
    renderHistory();
  }

  function resetForm(keepBanner) {
    items = [];
    currentBillId = null;
    clearEntry();
    el.custName.value = '';
    el.billDate.value = todayStr();
    el.billNo.value = String(getNextNo());
    el.editingBanner.hidden = true;
    renderItems();
  }

  function newBill() {
    resetForm();
    shownBill = null;
    showForm();
    toast('नया बिल क्रं. ' + el.billNo.value + ' / New bill');
  }

  // ---------- history ----------
  function renderHistory() {
    var hist = lsGet(KEY_HISTORY, []);
    if (!Array.isArray(hist)) hist = [];
    el.historyList.innerHTML = '';
    el.historyEmpty.hidden = hist.length > 0;
    el.clearHistory.hidden = hist.length === 0;
    el.historyCount.textContent = hist.length ? '(' + hist.length + ')' : '';
    hist.forEach(function (b) {
      var li = document.createElement('li');
      var open = document.createElement('button'); open.type = 'button'; open.className = 'hist-open';
      var m = document.createElement('span'); m.className = 'hist-main';
      m.textContent = 'क्रं. ' + b.billNo + ' · ' + (b.customer || '—') + ' · ' + formatTotal(billTotal(b.items));
      var s = document.createElement('span'); s.className = 'hist-sub';
      s.textContent = b.date + ' · ' + b.items.length + ' सामान';
      open.appendChild(m); open.appendChild(s);
      open.addEventListener('click', function () { openHistory(b.id); });
      var del = document.createElement('button'); del.type = 'button'; del.className = 'hist-del'; del.textContent = '🗑';
      del.setAttribute('aria-label', 'Delete bill ' + b.billNo);
      del.addEventListener('click', function () {
        if (!confirm('यह बिल हटाएं? / Delete bill क्रं. ' + b.billNo + '?')) return;
        var h2 = lsGet(KEY_HISTORY, []).filter(function (x) { return x.id !== b.id; });
        lsSet(KEY_HISTORY, h2);
        if (currentBillId === b.id) currentBillId = null;
        renderHistory();
      });
      li.appendChild(open); li.appendChild(del);
      el.historyList.appendChild(li);
    });
  }

  function openHistory(id) {
    var hist = lsGet(KEY_HISTORY, []);
    var b = hist.find(function (x) { return x.id === id; });
    if (!b) return;
    loadBillIntoForm(b);
    showBill(b);
  }

  function loadBillIntoForm(b) {
    currentBillId = b.id || null;
    items = b.items.map(function (it) { return { name: it.name, qty: it.qty, rate: it.rate }; });
    clearEntry();
    el.billNo.value = b.billNo;
    el.billDate.value = b.date;
    el.custName.value = b.customer || '';
    el.editingBanner.hidden = !b.id;
    el.editingNo.textContent = '(क्रं. ' + b.billNo + ')';
    renderItems();
  }

  // ---------- canvas image ----------
  function drawBill(b) {
    var W = 1000, pad = 60;
    var rowH = 70;
    var H = 520 + b.items.length * rowH + 120;
    var c = el.canvas;
    var scale = 2;
    c.width = W * scale; c.height = H * scale;
    var ctx = c.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    var GREEN = '#1b7a34', INK = '#1d3fa8';
    var FONT = '"Noto Sans Devanagari", "Noto Sans", "Mangal", system-ui, sans-serif';
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);
    // green top border like the printed slip
    ctx.fillStyle = GREEN; ctx.fillRect(0, 0, W, 12); ctx.fillRect(0, 18, W, 3);

    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = GREEN; ctx.textAlign = 'center';
    ctx.font = 'bold 64px ' + FONT;
    ctx.fillText('साहू जी किराना', W / 2, 110);
    ctx.font = '600 32px ' + FONT;
    ctx.fillText('प्रो. Deepak Sahu  ·  मो. 7000046070', W / 2, 160);

    var y = 235;
    ctx.font = 'bold 38px ' + FONT;
    ctx.textAlign = 'left';
    ctx.fillText('क्रं.', pad, y);
    var lblW = ctx.measureText('क्रं.').width;
    ctx.fillStyle = INK;
    ctx.fillText(String(b.billNo), pad + lblW + 16, y);
    var noEnd = pad + lblW + 16 + ctx.measureText(String(b.billNo)).width;
    ctx.strokeStyle = GREEN; ctx.lineWidth = 2; ctx.setLineDash([3, 6]);
    ctx.beginPath(); ctx.moveTo(pad + lblW + 10, y + 10); ctx.lineTo(Math.max(noEnd + 10, pad + lblW + 150), y + 10); ctx.stroke();

    ctx.fillStyle = INK; ctx.textAlign = 'right';
    ctx.fillText(String(b.date), W - pad, y);
    var dateW = ctx.measureText(String(b.date)).width;
    ctx.fillStyle = GREEN; ctx.textAlign = 'right';
    ctx.fillText('दिनांक', W - pad - dateW - 16, y);
    var dLblW = ctx.measureText('दिनांक').width;
    ctx.beginPath(); ctx.moveTo(W - pad - dateW - 6, y + 10); ctx.lineTo(W - pad + 4, y + 10);
    ctx.moveTo(W - pad - dateW - dLblW - 10, y + 10); ctx.stroke();
    ctx.setLineDash([]);

    y += 64;
    ctx.textAlign = 'left'; ctx.fillStyle = GREEN; ctx.font = '600 34px ' + FONT;
    var cl = 'ग्राहक / Name: ';
    ctx.fillText(cl, pad, y);
    ctx.fillStyle = INK;
    fitText(ctx, b.customer || '—', pad + ctx.measureText(cl).width, y, W - pad * 2 - ctx.measureText(cl).width, 34, '600', INK, 'left', FONT);

    // columns
    var cols = [pad, 560, 740, W - pad];
    y += 64;
    ctx.font = 'bold 26px ' + FONT; ctx.fillStyle = GREEN;
    ctx.textAlign = 'left'; ctx.fillText('सामान / Item', cols[0], y);
    ctx.textAlign = 'right';
    ctx.fillText('मात्रा', cols[1], y); ctx.fillText('दर', cols[2], y); ctx.fillText('रकम', cols[3], y);
    y += 14;
    ctx.strokeStyle = '#b7d8bf'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();

    b.items.forEach(function (it) {
      y += rowH;
      ctx.fillStyle = INK; ctx.font = '500 38px ' + FONT;
      fitText(ctx, it.name, cols[0], y, cols[1] - cols[0] - 150, 38, '500', INK, 'left', FONT);
      ctx.fillStyle = INK; ctx.font = '500 38px ' + FONT; ctx.textAlign = 'right';
      ctx.fillText(trimNum(it.qty) + ' kg', cols[1], y);
      ctx.fillText(trimNum(it.rate), cols[2], y);
      ctx.fillText(formatMoney(lineAmount(it.qty, it.rate)), cols[3], y);
    });

    y += 36;
    ctx.strokeStyle = '#222'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(pad, y); ctx.lineTo(W - pad, y); ctx.stroke();

    y += 74;
    ctx.fillStyle = GREEN; ctx.font = 'bold 34px ' + FONT; ctx.textAlign = 'left';
    ctx.fillText('कुल / Total', pad, y);
    var tot = formatTotal(billTotal(b.items));
    ctx.fillStyle = INK; ctx.font = 'bold 60px ' + FONT; ctx.textAlign = 'right';
    ctx.fillText(tot, W - pad, y + 6);
    var tw = ctx.measureText(tot).width;
    ctx.strokeStyle = INK; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(W - pad - tw, y + 18); ctx.lineTo(W - pad, y + 18); ctx.stroke();

    y += 90;
    ctx.fillStyle = GREEN; ctx.font = '30px ' + FONT; ctx.textAlign = 'center';
    ctx.fillText('धन्यवाद · फिर पधारें', W / 2, y);
    return c;
  }

  function fitText(ctx, text, x, y, maxW, size, weight, color, align, font) {
    var s = size;
    ctx.fillStyle = color; ctx.textAlign = align;
    do {
      ctx.font = weight + ' ' + s + 'px ' + font;
      if (ctx.measureText(text).width <= maxW || s <= 18) break;
      s -= 2;
    } while (true);
    var t = text;
    while (ctx.measureText(t).width > maxW && t.length > 1) t = t.slice(0, -1);
    if (t !== text) t = t.slice(0, -1) + '…';
    ctx.fillText(t, x, y);
  }

  function canvasBlob() {
    var c = drawBill(shownBill);
    return new Promise(function (resolve) { c.toBlob(function (blob) { resolve(blob); }, 'image/png'); });
  }
  function fileName(b) {
    var safe = function (s) { return String(s || '').replace(/[^\w\u0900-\u097F-]+/g, '_'); };
    return 'SahuJiKirana_Bill_' + safe(b.billNo) + (b.customer ? '_' + safe(b.customer) : '') + '.png';
  }
  function triggerDownload(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  function showPreview(blob) {
    el.imgPreview.src = URL.createObjectURL(blob);
    el.imgPreviewWrap.hidden = false;
    el.imgPreviewWrap.scrollIntoView({ behavior: 'smooth' });
  }

  function downloadBill() {
    if (!shownBill) return;
    var b = shownBill;
    canvasBlob().then(function (blob) {
      if (!blob) { toast('इमेज नहीं बनी / Could not create image'); return; }
      var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      if (isIOS) { showPreview(blob); return; }
      triggerDownload(blob, fileName(b));
      toast('इमेज डाउनलोड हो गई / Image downloaded');
    });
  }

  function shareBill() {
    if (!shownBill) return;
    var b = shownBill;
    canvasBlob().then(function (blob) {
      var file = blob && typeof File === 'function' ? new File([blob], fileName(b), { type: 'image/png' }) : null;
      if (file && navigator.canShare && navigator.share && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: 'साहू जी किराना बिल क्रं. ' + b.billNo, text: billText(b) })
          .catch(function (e) { if (e && e.name !== 'AbortError') fallbackShareText(b, blob); });
      }
      if (navigator.share) return fallbackShareText(b, blob, true);
      fallbackShareText(b, blob, false);
    });
  }
  function fallbackShareText(b, blob, tryTextShare) {
    if (tryTextShare && navigator.share) {
      return navigator.share({ title: 'साहू जी किराना बिल', text: billText(b) })
        .catch(function (e) { if (e && e.name !== 'AbortError' && blob) { triggerDownload(blob, fileName(b)); toast('इमेज डाउनलोड हो गई / Image downloaded'); } });
    }
    if (blob) {
      if (/iPad|iPhone|iPod/.test(navigator.userAgent)) showPreview(blob);
      else triggerDownload(blob, fileName(b));
      toast('शेयर उपलब्ध नहीं, इमेज सेव करें / Share not available, image saved');
    }
  }

  // ---------- events ----------
  el.addItem.addEventListener('click', addOrUpdateItem);
  el.cancelEditItem.addEventListener('click', function () { clearEntry(); });
  [el.itemQty, el.itemRate].forEach(function (inp) { inp.addEventListener('input', updateLive); });
  el.itemName.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); el.itemQty.focus(); } });
  el.itemQty.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); el.itemRate.focus(); } });
  el.itemRate.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); addOrUpdateItem(); } });
  el.generateBtn.addEventListener('click', generate);
  el.downloadBtn.addEventListener('click', downloadBill);
  el.shareBtn.addEventListener('click', shareBill);
  el.printBtn.addEventListener('click', function () { window.print(); });
  el.editBtn.addEventListener('click', function () { if (shownBill) loadBillIntoForm(shownBill); showForm(); });
  el.backBtn.addEventListener('click', function () { if (shownBill) loadBillIntoForm(shownBill); showForm(); });
  el.newBillBtn.addEventListener('click', newBill);
  el.clearHistory.addEventListener('click', function () {
    if (!confirm('सभी पुराने बिल हटाएं? / Clear all recent bills?')) return;
    lsSet(KEY_HISTORY, []);
    renderHistory();
  });


  // ---------- PWA: install button + offline service worker ----------
  (function setupPwa() {
    var installBtn = $('installBtn');
    var deferredPrompt = null;
    var standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;

    window.addEventListener('beforeinstallprompt', function (e) {
      e.preventDefault();
      deferredPrompt = e;
      if (!standalone) installBtn.hidden = false;
    });
    installBtn.addEventListener('click', function () {
      if (!deferredPrompt) return;
      var p = deferredPrompt;
      deferredPrompt = null;
      installBtn.hidden = true;
      p.prompt();
      if (p.userChoice && p.userChoice.then) {
        p.userChoice.then(function (choice) {
          if (!choice || choice.outcome !== 'accepted') installBtn.hidden = false;
        }).catch(function () {});
      }
    });
    window.addEventListener('appinstalled', function () {
      deferredPrompt = null;
      installBtn.hidden = true;
      toast('ऐप इंस्टॉल हो गया / App installed');
    });

    // iPhone/iPad Safari: no install prompt exists, so show a short hint
    var hint = $('iosInstallHint');
    var ua = navigator.userAgent;
    var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    var isSafari = /Safari/.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua);
    var hintDismissed = lsGet('sjk_ios_hint_dismissed', false);
    if (isIOS && isSafari && !standalone && !hintDismissed) hint.hidden = false;
    $('iosHintClose').addEventListener('click', function () {
      hint.hidden = true;
      lsSet('sjk_ios_hint_dismissed', true);
    });

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      var register = function () {
        navigator.serviceWorker.register('./sw.js').catch(function (err) {
          console.warn('Service worker registration failed', err);
        });
      };
      if (document.readyState === 'complete') register();
      else window.addEventListener('load', register);
    }
  })();

  // ---------- init ----------
  resetForm();
  renderSuggest();
  renderHistory();
})();
