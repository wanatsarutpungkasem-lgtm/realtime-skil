/* AI & Prompt daily page. Reads data/index.json and data/YYYY-MM-DD.json.
   All text is inserted with textContent; only https links are made clickable. */
(() => {
  'use strict';
  const base = new URL('.', document.currentScript.src);
  const $ = id => document.getElementById(id);
  const dates = $('ad-dates'), status = $('ad-status'), entry = $('ad-entry');
  const TRUST = { high: ['สูง', 'ad-high'], mid: ['ปานกลาง', 'ad-mid'], low: ['ต้องระวัง', 'ad-low'] };
  const STATE = { confirmed: ['ยืนยันแล้ว', 'ad-high'], rumor: ['ยังเป็นข่าวลือ', 'ad-low'], opinion: ['เป็นความเห็น', 'ad-mid'] };
  const KIND = { official: 'คำแนะนำทางการ', opinion: 'ความเห็นหรือประสบการณ์ของผู้เขียน' };
  const MAX_CHIPS = 8;
  let list = [];

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const safeUrl = value => { try { const u = new URL(value); return u.protocol === 'https:' ? u.href : null; } catch { return null; } };
  const link = item => {
    const text = (item && (item.title || item.name)) || '';
    const url = item && safeUrl(item.url);
    if (!url) return el('span', '', text);
    const a = el('a', '', text + ' ↗');
    a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  };
  const day = iso => new Date(iso + 'T12:00:00+07:00');
  const longDate = iso => new Intl.DateTimeFormat('th-TH', { dateStyle: 'full', timeZone: 'Asia/Bangkok' }).format(day(iso));
  const shortDate = iso => new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', timeZone: 'Asia/Bangkok' }).format(day(iso));
  const paras = (parent, text, cls) => String(text || '').split(/\n+/).map(s => s.trim()).filter(Boolean)
    .forEach(s => parent.append(el('p', cls, s)));
  const tag = pair => el('span', 'ad-tag ' + pair[1], pair[0]);
  const joinDot = (parent, parts) => parts.filter(Boolean).forEach((part, i) => {
    if (i) parent.append(' · ');
    parent.append(part);
  });
  const getJson = async name => {
    const response = await fetch(new URL(name, base), { cache: 'no-cache' });
    if (!response.ok) throw Error(name);
    return response.json();
  };

  function render(data) {
    entry.replaceChildren();
    entry.append(el('div', 'ad-date', longDate(data.date)), el('h2', 'ad-topic', data.topic));
    paras(entry, data.lead, 'ad-lead');

    entry.append(el('h2', '', 'เทคนิคสั่งงาน AI วันนี้'));
    (data.techniques || []).forEach((t, i) => {
      entry.append(el('h3', '', (i + 1) + '. ' + t.title));
      paras(entry, t.body);
      if (Array.isArray(t.steps) && t.steps.length) {
        const ol = el('ol');
        t.steps.forEach(s => ol.append(el('li', '', s)));
        entry.append(ol);
      }
      if (t.ref) {
        const p = el('p', 'ad-ref', 'อ้างอิง: ');
        joinDot(p, [link(t.ref), KIND[t.ref.kind], t.ref.published || 'ไม่ระบุวันที่']);
        entry.append(p);
      }
    });

    if ((data.templates || []).length) entry.append(el('h2', '', 'เทมเพลต prompt ที่คัดลอกไปใช้ได้'));
    (data.templates || []).forEach(t => {
      if (t.title) entry.append(el('h3', '', t.title));
      const pre = el('pre', 'ad-prompt', t.prompt);
      const button = el('button', 'chip ad-copy', 'คัดลอก prompt นี้');
      button.type = 'button';
      button.addEventListener('click', async () => {
        let message = 'คัดลอกแล้ว';
        try { await navigator.clipboard.writeText(pre.textContent); } catch { message = 'คัดลอกไม่ได้ ให้ลากเลือกข้อความแทน'; }
        button.textContent = message;
        setTimeout(() => { button.textContent = 'คัดลอก prompt นี้'; }, 2200);
      });
      entry.append(pre, button);
      if (t.from) { const p = el('p', 'ad-ref', 'ดัดแปลงจาก: '); p.append(link(t.from)); entry.append(p); }
    });

    if (data.beforeAfter && (data.beforeAfter.before || data.beforeAfter.after)) {
      entry.append(el('h2', '', 'ก่อน / หลัง'));
      const box = el('div', 'ad-ba');
      [['ad-before', 'ก่อน', data.beforeAfter.before], ['ad-after', 'หลัง', data.beforeAfter.after]].forEach(([cls, label, text]) => {
        const col = el('div', cls);
        col.append(el('h4', '', label), el('pre', '', text || ''));
        box.append(col);
      });
      entry.append(box);
    }

    entry.append(el('h2', '', 'ข่าวและรีวิว AI ที่ตรวจแหล่งแล้ว'));
    if ((data.outlets || []).length) {
      entry.append(el('h3', '', 'แหล่งที่ใช้วันนี้'));
      const wrap = el('div', 'ad-table'), table = el('table'), head = el('tr');
      ['แหล่ง', 'ประเภท', 'เป็นใคร', 'ความน่าเชื่อถือ', 'ข้อควรระวัง'].forEach(h => head.append(el('th', '', h)));
      const thead = el('thead'); thead.append(head);
      const tbody = el('tbody');
      data.outlets.forEach(o => {
        const tr = el('tr');
        const name = el('td'); name.append(link(o));
        const trust = el('td'); trust.append(tag(TRUST[o.trust] || TRUST.low), ' ', o.reason || '');
        tr.append(name, el('td', '', o.type || ''), el('td', '', o.who || ''), trust, el('td', '', o.caution || 'ไม่มี'));
        tbody.append(tr);
      });
      table.append(thead, tbody); wrap.append(table); entry.append(wrap);
    }
    if (!(data.news || []).length) entry.append(el('p', 'ad-ref', 'วันนี้ไม่มีข่าวที่ผ่านเกณฑ์ตรวจแหล่ง'));
    (data.news || []).forEach(n => {
      const item = el('section', 'ad-news');
      item.append(el('h3', '', n.title));
      const by = el('p', 'ad-by');
      joinDot(by, [n.by, n.published || 'ไม่ระบุวันที่']);
      by.append(' ', tag(STATE[n.status] || STATE.rumor));
      item.append(by);
      paras(item, n.summary);
      const ref = el('p', 'ad-ref');
      if (n.source) { ref.append('ที่มา: ', link(n.source)); }
      if (n.verifiedBy) { ref.append(n.source ? ' · ' : '', 'ยืนยันจาก: ', link(n.verifiedBy)); }
      if (ref.childNodes.length) item.append(ref);
      entry.append(item);
    });

    if ((data.takeaways || []).length) {
      entry.append(el('h2', '', 'เอาไปใช้กับงานได้อย่างไร'));
      const ul = el('ul');
      data.takeaways.forEach(t => ul.append(el('li', '', t)));
      entry.append(ul);
    }
    if ((data.rejected || []).length) {
      entry.append(el('h2', '', 'แหล่งที่ตรวจแล้วไม่ผ่าน'));
      const ul = el('ul');
      data.rejected.forEach(r => ul.append(el('li', '', r.name + ': ' + r.reason)));
      entry.append(ul);
    }

    entry.append(el('h2', '', 'แหล่งอ้างอิงทั้งหมด'));
    const ol = el('ol', 'ad-sources');
    (data.sources || []).forEach(s => {
      const li = el('li');
      li.append(link(s));
      [s.author, s.published || 'ไม่ระบุวันที่', s.type, s.why, s.usedFor && ('ใช้อ้าง: ' + s.usedFor)].filter(Boolean)
        .forEach(part => li.append(' | ', part));
      ol.append(li);
    });
    entry.append(ol);
    entry.hidden = false;
  }

  function drawDates(active) {
    dates.replaceChildren();
    list.slice(0, MAX_CHIPS).forEach(item => {
      const a = el('a', 'chip' + (item.date === active ? ' active' : ''), shortDate(item.date));
      a.href = '#d-' + item.date;
      a.title = item.topic || '';
      if (item.date === active) a.setAttribute('aria-current', 'true');
      dates.append(a);
    });
    if (list.length > MAX_CHIPS) {
      const select = el('select');
      select.id = 'ad-older';
      select.setAttribute('aria-label', 'รายการย้อนหลัง');
      select.append(new Option('ย้อนหลัง…', ''));
      list.slice(MAX_CHIPS).forEach(item => select.append(new Option(shortDate(item.date) + ' · ' + (item.topic || ''), item.date)));
      if (list.slice(MAX_CHIPS).some(item => item.date === active)) select.value = active;
      select.addEventListener('change', () => { if (select.value) location.hash = 'd-' + select.value; });
      dates.append(select);
    }
  }

  async function show() {
    const wanted = (location.hash.match(/^#d-(\d{4}-\d{2}-\d{2})$/) || [])[1];
    const item = list.find(x => x.date === wanted) || list[0];
    if (!item) return;
    drawDates(item.date);
    status.textContent = 'กำลังโหลดรายการ…';
    try {
      render(await getJson('data/' + item.date + '.json'));
      status.textContent = '';
    } catch {
      entry.hidden = true;
      status.textContent = 'โหลดรายการของวันที่ ' + shortDate(item.date) + ' ไม่สำเร็จ ลองเลือกวันอื่นหรือโหลดหน้านี้ใหม่';
    }
  }

  (async () => {
    try {
      const index = await getJson('data/index.json');
      list = (Array.isArray(index.entries) ? index.entries : [])
        .filter(x => x && /^\d{4}-\d{2}-\d{2}$/.test(x.date))
        .sort((a, b) => b.date.localeCompare(a.date));
    } catch {
      status.textContent = 'โหลดรายการไม่สำเร็จ ลองโหลดหน้านี้ใหม่อีกครั้ง';
      return;
    }
    if (!list.length) {
      status.textContent = 'ยังไม่มีรายการ รายการแรกจะขึ้นหลังรอบรายวันรอบถัดไป ประมาณ 10:00 น. (เวลาไทย)';
      return;
    }
    addEventListener('hashchange', show);
    show();
  })();
})();
