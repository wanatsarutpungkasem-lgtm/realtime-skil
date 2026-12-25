/* Editorial layer for the article feed.
   feed.js draws the cards and the reading page from the synced reports. This file
   tidies what it drew: a headline taken from the report's own words, a clean
   summary line, the category artwork, and no per-card status badge.
   It lives in its own file so the feed renderer can be replaced without losing it.
   It never changes articles.json or article-data. */
(() => {
  'use strict';

  const LABELS = { it: 'IT น่ารู้', apple: 'โลกของ Apple', skin: 'ดูแลตัวเอง', style: 'แบรนด์ไทย' };
  const FALLBACK = {
    it: 'สรุปข่าวไอทีและแกดเจ็ตประจำวัน',
    apple: 'สรุปเทรนด์ Apple ประจำวัน',
    skin: 'เทรนด์สกินแคร์ประจำวัน',
    style: 'อัปเดตเสื้อผ้าแบรนด์ไทยประจำวัน'
  };
  const MONTH = '(?:ม\\.ค\\.|ก\\.พ\\.|มี\\.ค\\.|เม\\.ย\\.|พ\\.ค\\.|มิ\\.ย\\.|ก\\.ค\\.|ส\\.ค\\.|ก\\.ย\\.|ต\\.ค\\.|พ\\.ย\\.|ธ\\.ค\\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม)';
  const DATE = new RegExp('(?:วัน\\S*ที่\\s*)?\\d{1,2}\\s*' + MONTH + '(?:\\s*\\d{4})?');
  const META = /(ข้อมูลอ้างอิง|ประเภทภาพ|ประเภทข้อมูล|เจ้าของ|ช่างภาพ|ลิงก์|เครดิต|ใบอนุญาต|ภาพประกอบ|สถานที่:|Compliance|พื้นที่แสดงภาพ|เรียบเรียงโดย|ประจำวันที่|อัปเดตข้อมูลล่าสุด|ข้อมูล ณ วันที่|Wikimedia|Asset ID|งบประมาณ)/;
  const SERIES = /^(IT น่ารู้|สรุปเทรนด์ Apple|เทรนด์สกินแคร์|Skincare Trends|Daily |คู่มือและรายงาน|คู่มือคัดสรร|เสื้อผ้าผู้ชายแบรนด์ไทย)/;
  const GENERIC_HEADING = /^(เจาะลึก|ไฮไลต์|สรุป|สคริปต์|กลยุทธ์|แหล่งอ้างอิง|คำแนะนำ|ตาราง|บทนำ)|เทรนด์ IT|ตัวตึงประจำวัน/;

  const clean = s => String(s || '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/\s+/g, ' ')
    .replace(/^[\s•\-–—:|·]+/, '')
    .trim();
  const unbalanced = s => ((s.match(/\(/g) || []).length < (s.match(/\)/g) || []).length ? s.replace(/\)\s*$/, '') : s);
  const tidy = s => unbalanced(clean(s))
    .replace(/\s*ฉบับ\s*Gen\s*Z\s*$/i, '')
    .replace(/[!！]+$/, '')
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();
  const lines = body => String(body || '').split(/\n+/).map(l => l.trim()).filter(Boolean);
  const beforeColon = s => s.split(/[:：]/)[0].trim();
  const cut = (s, max) => {
    if (s.length <= max) return s;
    const part = s.slice(0, max);
    const space = part.lastIndexOf(' ');
    return (space > max - 36 ? part.slice(0, space) : part).replace(/[\s,&·:|]+$/, '') + '…';
  };

  /* A headline longer than a card can hold is split at its first comma;
     the remainder becomes the summary line. */
  function split(headline) {
    if (headline.length <= 64) return [headline, ''];
    let depth = 0;
    for (let i = 0; i < headline.length - 1; i++) {
      const c = headline[i];
      if (c === '(') depth++;
      else if (c === ')') depth = Math.max(0, depth - 1);
      else if (c === ',' && headline[i + 1] === ' ' && depth === 0 && i >= 16) {
        return [headline.slice(0, i).trim(), headline.slice(i + 2).replace(/^&\s*/, '').trim()];
      }
    }
    return [headline, ''];
  }

  function fromTitle(title) {
    const t = clean(title);
    const paren = t.match(/\(([^()]{6,})\)$/);
    if (paren && !DATE.test(paren[1]) && !/อัปเดต/.test(paren[1])) return tidy(paren[1]);
    const dash = t.indexOf(' - ');
    if (dash > 0) {
      const rest = tidy(t.slice(dash + 3).replace(DATE, '')).replace(/^ประจำวัน(ที่)?\s*/, '').trim();
      if (rest.length >= 8) return rest;
    }
    if (!SERIES.test(t) && !DATE.test(t) && t.length >= 8) return tidy(t);
    return '';
  }

  const usable = s => s.length >= 12 && !META.test(s) && !/^\(.*\)$/.test(s) && !SERIES.test(s);

  function stripGreeting(s) {
    let out = s;
    const bang = out.match(/^.{0,80}?[!！]\s+/);
    if (bang && /^(สวัสดี|มอร์นิ่ง|อรุณสวัสดิ์)/.test(out)) out = out.slice(bang[0].length);
    else {
      const polite = out.match(/^(?:สวัสดี|มอร์นิ่ง|อรุณสวัสดิ์).{0,60}?(?:ครับ|ค่ะ)\s+/);
      if (polite) out = out.slice(polite[0].length);
    }
    return out.replace(new RegExp('^เช้า' + DATE.source + '\\s*'), '').trim();
  }

  function fromBody(category, body) {
    const raw = lines(body);
    const L = raw.map(clean);
    const out = { headline: '', excerpt: '' };

    if (category === 'apple') {
      const g = L.slice(0, 26).findIndex(l => /^(สวัสดี|มอร์นิ่ง|อรุณสวัสดิ์)/.test(l));
      if (g > 0) {
        const candidate = tidy(L[g - 1].replace(/^ไวบ์เทค[^:：]{0,30}[:：]\s*/, ''));
        if (usable(candidate)) out.headline = candidate;
        out.excerpt = stripGreeting(L[g]);
      }
    } else if (category === 'it') {
      const heads = [];
      for (const l of L) {
        const m = l.match(/^([1-9])\.\s+(.+)$/);
        if (!m || Number(m[1]) !== heads.length + 1) continue;
        const name = tidy(beforeColon(m[2]));
        if (name.length < 6 || GENERIC_HEADING.test(name)) { if (!heads.length) break; continue; }
        heads.push(name);
        if (heads.length === 3) break;
      }
      if (heads.length) {
        out.headline = heads[0];
        if (heads.length > 1) out.excerpt = 'ในฉบับเดียวกัน: ' + heads.slice(1).join(' · ');
      }
    } else if (category === 'style') {
      const update = L.map(l => l.match(/อัปเดตล่าสุดประจำวัน[^:：]*[:：]\s*(.+)$/)).find(Boolean);
      const picks = L.slice(0, 14).filter(l => /^สาย/.test(l) && /[:：]/.test(l)).map(l => {
        const i = l.search(/[:：]/);
        const label = tidy(l.slice(0, i).replace(/\([^()]*\)/g, ''));
        const brand = cut(tidy(l.slice(i + 1).replace(/^\s*(เลือก|แนะนำ)\s*/, '').split(/\s\(|\sพร้อม|\sและ|,/)[0]), 48);
        return { label, brand };
      }).filter(p => p.label.length >= 4);
      if (update && usable(tidy(update[1]))) out.headline = tidy(update[1]);
      else if (picks.length && picks[0].brand) out.headline = picks[0].label + ': ' + picks[0].brand;
      const others = picks.slice(out.headline && !update ? 1 : 0).map(p => p.label);
      if (others.length) out.excerpt = others.join(' · ');
    } else if (category === 'skin') {
      const snap = L.map(l => l.match(/^(?:Gen Z Trend Snapshot|เปิดเทรนด์ผิวปังประจำวัน)\s*[:：]\s*(.+)$/)).find(Boolean);
      if (snap) out.excerpt = tidy(snap[1]);
    }
    return out;
  }

  function firstParagraph(body, headline) {
    for (const l of lines(body).map(clean)) {
      if (l.length < 40 || !usable(l)) continue;
      if (headline && l.includes(headline.slice(0, 24))) continue;
      return stripGreeting(l);
    }
    return '';
  }

  /* article: one entry of articles.json. fullBody: the full text when it has been loaded. */
  function derive(article, fullBody) {
    const body = fullBody || article.body;
    const found = fromBody(article.category, body);
    let headline = fromTitle(article.title);
    let source = 'title';
    if (!headline && found.headline) { headline = found.headline; source = 'body'; }
    if (!headline) { headline = FALLBACK[article.category] || tidy(article.title); source = 'fallback'; }
    const [head, rest] = split(headline);
    let excerpt = rest ? 'ในฉบับเดียวกัน: ' + rest : (found.excerpt || firstParagraph(body, head));
    return { headline: cut(head, 96), excerpt: cut(excerpt, 150), source };
  }

  if (typeof document === 'undefined') { module.exports = { derive }; return; }

  const base = new URL('.', document.currentScript.src);
  const byId = new Map();
  const records = new Map();
  const safeImg = p => (typeof p === 'string' && /^article-images\/[a-f0-9]{20}(?:-\d+)?\.webp$/.test(p) ? p : '');
  const ready = fetch(new URL('articles.json', base))
    .then(r => (r.ok ? r.json() : { articles: [] }))
    .then(data => (Array.isArray(data.articles) ? data.articles : []).forEach(a => {
      if (a && typeof a.id === 'string' && LABELS[a.category]) byId.set(a.id, a);
    }))
    .catch(() => {});

  function fullRecord(article) {
    if (records.has(article.id)) return records.get(article.id);
    const ok = typeof article.contentPath === 'string' && /^article-data\/[a-f0-9]{20}\.json$/.test(article.contentPath);
    const job = !ok ? Promise.resolve(null) : fetch(new URL(article.contentPath, base))
      .then(r => (r.ok ? r.json() : null))
      .then(full => (full && full.id === article.id && typeof full.body === 'string' ? full : null))
      .catch(() => null);
    records.set(article.id, job);
    return job;
  }
  const idOf = href => { try { return new URL(href, base).searchParams.get('id'); } catch { return null; } };

  function polishCard(card) {
    if (card.dataset.ed) return;
    const link = card.querySelector('h3 a');
    const article = link && byId.get(idOf(link.href));
    if (!article) return;
    card.dataset.ed = '1';
    const badge = card.querySelector('.story-top .status');
    if (badge) badge.remove();
    const visual = document.createElement('a');
    visual.className = 'ed-visual';
    visual.href = link.href;
    visual.tabIndex = -1;
    visual.setAttribute('aria-hidden', 'true');
    const frame = document.createElement('div');
    frame.className = 'story-visual cat-' + article.category;
    const art = document.createElement('div');
    art.className = 'art';
    const object = document.createElement('div');
    object.className = 'object obj-' + article.category;
    art.append(object); frame.append(art);
    const imgPath = safeImg(article.image);
    if (imgPath) {
      visual.classList.add('ed-has-photo');
      const img = document.createElement('img');
      img.className = 'ed-thumb';
      img.src = new URL(imgPath, base).href;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.addEventListener('error', () => {
        img.remove();
        visual.classList.remove('ed-has-photo');
      });
      frame.append(img);
    }
    visual.append(frame);
    let seed = 0;
    for (const ch of article.id) seed = (seed * 31 + ch.charCodeAt(0)) % 997;
    visual.style.setProperty('--ed-shift', ((seed % 9) - 4) * 14 + 'px');
    card.prepend(visual);
    const summary = card.querySelector(':scope > p');
    const apply = d => {
      link.textContent = d.headline;
      if (summary) { summary.textContent = d.excerpt; summary.hidden = !d.excerpt; }
    };
    apply(derive(article));
    fullRecord(article).then(full => { if (full && card.isConnected) apply(derive(article, full.body)); });
  }

  function polishLatest(link) {
    if (link.dataset.ed) return;
    const article = byId.get(idOf(link.href));
    const text = link.querySelector('span');
    if (!article || !text) return;
    link.dataset.ed = '1';
    text.textContent = derive(article).headline;
    fullRecord(article).then(full => { if (full && link.isConnected) text.textContent = derive(article, full.body).headline; });
  }

  function polishFeed() {
    const feed = document.getElementById('approved-feed');
    if (!feed) return;
    const eyebrow = feed.querySelector('.section-head .eyebrow');
    if (eyebrow && !eyebrow.dataset.ed) { eyebrow.dataset.ed = '1'; eyebrow.textContent = 'อ่านประจำวัน'; }
    feed.querySelectorAll('#feed-grid > .story').forEach(polishCard);
    feed.querySelectorAll('.latest-worlds a').forEach(polishLatest);
  }

  function renderArticleImages(articleEl, imgs, headline) {
    if (!articleEl || articleEl.dataset.edImg || !imgs.length) return;
    const prose = articleEl.querySelector('.prose');
    if (!prose) return;
    articleEl.dataset.edImg = '1';

    const hero = document.createElement('figure');
    hero.className = 'ed-hero-figure';
    const heroImg = document.createElement('img');
    heroImg.src = new URL(imgs[0], base).href;
    heroImg.alt = headline || 'ภาพประกอบบทความ';
    heroImg.decoding = 'async';
    heroImg.addEventListener('error', () => hero.remove());
    const caption = document.createElement('figcaption');
    caption.textContent = 'ภาพประกอบบทความ';
    hero.append(heroImg, caption);
    prose.before(hero);

    if (imgs.length > 1) {
      const gallery = document.createElement('div');
      gallery.className = 'ed-gallery';
      gallery.setAttribute('aria-label', 'ภาพประกอบเพิ่มเติม');
      imgs.slice(1).forEach((rel, idx) => {
        const extra = document.createElement('img');
        extra.src = new URL(rel, base).href;
        extra.alt = (headline || 'ภาพประกอบบทความ') + ' (' + (idx + 2) + ')';
        extra.loading = 'lazy';
        extra.decoding = 'async';
        extra.addEventListener('error', () => extra.remove());
        gallery.append(extra);
      });
      prose.after(gallery);
    }
  }

  function polishArticle() {
    const articleEl = document.querySelector('main article');
    const heading = articleEl && articleEl.querySelector('h1');
    if (!heading || heading.dataset.ed) return;
    const article = byId.get(idOf(location.href));
    if (!article) return;
    heading.dataset.ed = '1';
    const eyebrow = articleEl.querySelector('.eyebrow');
    if (eyebrow) eyebrow.textContent = 'รายงานประจำวัน · ' + LABELS[article.category];
    const apply = d => { heading.textContent = d.headline; document.title = d.headline + ' — ชอบไปเรื่อย'; };
    const initial = derive(article);
    apply(initial);
    fullRecord(article).then(full => {
      if (!articleEl.isConnected) return;
      const derived = full ? derive(article, full.body) : initial;
      if (full) apply(derived);
      const list = [];
      if (full && Array.isArray(full.images)) {
        full.images.forEach(p => { const ok = safeImg(p); if (ok && !list.includes(ok)) list.push(ok); });
      }
      const cover = safeImg((full && full.image) || article.image);
      if (cover && !list.includes(cover)) list.unshift(cover);
      renderArticleImages(articleEl, list, derived.headline);
    });
  }

  const run = document.body.dataset.page === 'feed-article' ? polishArticle : polishFeed;
  const main = document.querySelector('main');
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; run(); });
  };
  ready.then(() => {
    run();
    if (main) new MutationObserver(schedule).observe(main, { childList: true, subtree: true });
  });
})();
