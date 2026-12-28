(() => {
  'use strict';

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const money = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
  const fmtDate = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

  async function api(url, opts = {}) {
    const options = { credentials: 'same-origin', headers: {}, ...opts };
    if (options.body && !(options.body instanceof FormData)) {
      options.headers = { 'Content-Type': 'application/json', ...options.headers };
      options.body = JSON.stringify(options.body);
    }
    const res = await fetch(url, options);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Request failed.');
      err.status = res.status;
      err.details = data.details;
      throw err;
    }
    return data;
  }

  let toastTimer;
  function toast(msg) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  const STATUSES = ['pending_payment', 'paid', 'packed', 'shipped', 'delivered', 'cancelled', 'refunded'];
  const TABS = [
    ['dashboard', 'Dashboard'], ['orders', 'Orders'], ['products', 'Products'], ['promos', 'Promos'],
    ['messages', 'Messages'], ['returns', 'Returns'], ['reviews', 'Reviews'], ['customers', 'Customers'],
    ['subscribers', 'Subscribers'], ['audit', 'Audit log'],
  ];

  const root = $('#adminApp');
  const state = { admin: null, orderFilter: '', editing: null };

  /* ---------- Login / shell ---------- */
  function loginView() {
    root.innerHTML = `
      <div class="admin-login">
        <form id="adminLogin" class="form-card" novalidate>
          <span class="eyebrow">Carry Co. admin</span>
          <h1 style="font-size:1.8rem;margin:.6rem 0 1.2rem">Sign in</h1>
          <label class="lbl" for="aEmail">Email</label>
          <input id="aEmail" name="email" type="email" class="input" autocomplete="username" required>
          <label class="lbl" for="aPass" style="margin-top:1rem">Password</label>
          <input id="aPass" name="password" type="password" class="input" autocomplete="current-password" required>
          <div class="form-foot"><span></span><button class="btn btn-ink" type="submit">Sign in →</button></div>
        </form>
      </div>`;
    $('#adminLogin').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const { admin } = await api('/api/admin/login', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
        state.admin = admin;
        shell();
      } catch (err) { toast(err.message); }
    });
  }

  function shell() {
    root.innerHTML = `
      <header class="admin-top">
        <div class="brand"><span class="brand-mark">CC</span> Admin</div>
        <div class="muted small">${esc(state.admin.name)} · <button class="link-btn" id="logoutBtn" type="button">Log out</button></div>
      </header>
      <div class="admin-layout">
        <nav class="admin-nav" aria-label="Admin sections">
          ${TABS.map(([k, l]) => `<button type="button" data-tab="${k}">${l}</button>`).join('')}
        </nav>
        <main id="adminMain" class="admin-main"></main>
      </div>`;
    $('#logoutBtn').addEventListener('click', async () => {
      await api('/api/admin/logout', { method: 'POST' });
      location.reload();
    });
    route();
  }

  function route() {
    const tab = (location.hash || '#dashboard').slice(1);
    const current = TABS.some(([k]) => k === tab) ? tab : 'dashboard';
    $$('[data-tab]').forEach((b) => b.setAttribute('aria-current', String(b.dataset.tab === current)));
    const main = $('#adminMain');
    main.innerHTML = '<p class="muted">Loading…</p>';
    VIEWS[current](main).catch((err) => {
      if (err.status === 401) return location.reload();
      main.innerHTML = `<p class="err">${esc(err.message)}</p>`;
    });
  }

  /* ---------- Views ---------- */
  const VIEWS = {
    async dashboard(main) {
      const s = await api('/api/admin/stats');
      const card = (label, value, hint = '') => `<div class="stat-card"><span>${esc(label)}</span><strong>${value}</strong>${hint ? `<small>${esc(hint)}</small>` : ''}</div>`;
      main.innerHTML = `
        <h1 class="admin-title">Dashboard</h1>
        <div class="stats-grid">
          ${card('Revenue (paid)', money(s.revenue), 'excl. pending & cancelled')}
          ${card('Orders today', s.today.orders, money(s.today.revenue))}
          ${card('Active products', s.activeProducts)}
          ${card('New messages', s.newMessages)}
          ${card('Open returns', s.openReturns)}
          ${card('Customers', s.customers)}
          ${card('Subscribers', s.subscribers)}
        </div>
        <div class="two-col">
          <section class="panel"><h2>Orders by status</h2>
            <table class="data"><tbody>${s.ordersByStatus.map((r) => `<tr><td>${esc(r.status)}</td><td class="r">${r.count}</td></tr>`).join('') || '<tr><td>No orders yet</td></tr>'}</tbody></table>
          </section>
          <section class="panel"><h2>Low stock (≤ 3)</h2>
            <table class="data"><thead><tr><th>Product</th><th>Colour</th><th class="r">Stock</th></tr></thead>
            <tbody>${s.lowStock.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.color)}</td><td class="r ${r.stock === 0 ? 'err' : ''}">${r.stock}</td></tr>`).join('') || '<tr><td colspan="3">All good 🎉</td></tr>'}</tbody></table>
          </section>
        </div>`;
    },

    async orders(main) {
      const q = state.orderFilter ? `?status=${encodeURIComponent(state.orderFilter)}` : '';
      const { orders } = await api(`/api/admin/orders${q}`);
      main.innerHTML = `
        <div class="admin-head">
          <h1 class="admin-title">Orders</h1>
          <select id="orderFilter" class="field" aria-label="Filter by status">
            <option value="">All statuses</option>
            ${STATUSES.map((s) => `<option value="${s}" ${s === state.orderFilter ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
        </div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Shipping</th><th></th></tr></thead>
          <tbody>${orders.map((o) => `
            <tr data-row="${esc(o.id)}">
              <td><b>${esc(o.id)}</b><br><small>${fmtDate(o.createdAt)}</small>${o.invoiceNo ? `<br><a class="small" href="/api/orders/${esc(o.id)}/invoice" target="_blank" rel="noopener">${esc(o.invoiceNo)}</a>` : ''}</td>
              <td>${esc(o.name)}<br><small>${esc(o.email)} · ${esc(o.phone)}</small><br><small>${esc(o.address.city)} ${esc(o.address.pincode)}</small></td>
              <td>${money(o.total)}<br><small>${o.items.reduce((n, i) => n + i.qty, 0)} item(s)</small></td>
              <td><select data-field="status" class="field">${STATUSES.map((s) => `<option value="${s}" ${s === o.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td>
              <td><input data-field="trackingNumber" class="field" value="${esc(o.trackingNumber || '')}" placeholder="AWB / tracking"><input data-field="courier" class="field" value="${esc(o.courier || '')}" placeholder="Courier" style="margin-top:.4rem"></td>
              <td><button class="btn btn-ghost" type="button" data-save-order="${esc(o.id)}">Save</button>${o.status === 'paid' || o.status === 'delivered' ? `<button class="btn btn-ghost danger" type="button" data-refund="${esc(o.id)}">Refund</button>` : ''}</td>
            </tr>`).join('') || '<tr><td colspan="6">No orders match this filter.</td></tr>'}</tbody>
        </table></div>`;
    },

    async products(main) {
      if (state.editing === 'new') return productEditor(main, null);
      if (state.editing) {
        const { products } = await api('/api/admin/products');
        const p = products.find((x) => x.id === state.editing);
        return productEditor(main, p || null);
      }
      const { products } = await api('/api/admin/products');
      main.innerHTML = `
        <div class="admin-head">
          <h1 class="admin-title">Products</h1>
          <button class="btn btn-grad" type="button" data-action="new-product">+ New product</button>
        </div>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Product</th><th>Category</th><th class="r">Price</th><th class="r">Stock</th><th>Status</th><th></th></tr></thead>
          <tbody>${products.map((p) => `
            <tr>
              <td><img class="thumb-sm" src="${esc(p.images[0] || '')}" alt=""> <b>${esc(p.name)}</b><br><small>${esc(p.id)}</small></td>
              <td>${esc(p.category)}</td>
              <td class="r">${money(p.price)}</td>
              <td class="r ${p.stock <= 3 ? 'err' : ''}">${p.stock}<br><small>${p.colors.map((c) => `${esc(c.name)}: ${c.stock}`).join(', ')}</small></td>
              <td><span class="pill-status ${p.active ? 'paid' : 'cancelled'}">${p.active ? 'Active' : 'Hidden'}</span></td>
              <td><button class="btn btn-ghost" type="button" data-action="edit-product" data-id="${esc(p.id)}">Edit</button></td>
            </tr>`).join('')}</tbody>
        </table></div>`;
    },

    async promos(main) {
      const { promos } = await api('/api/admin/promos');
      main.innerHTML = `
        <h1 class="admin-title">Promo codes</h1>
        <div class="two-col">
          <section class="panel"><h2>New code</h2>
            <form id="promoForm" class="admin-form" novalidate>
              <label>Code<input name="code" class="field" placeholder="SUMMER25" required></label>
              <label>Percent off<input name="percent" type="number" min="1" max="90" class="field" required></label>
              <label>Label (shown to customers)<input name="label" class="field" placeholder="25% summer offer" required></label>
              <label>Max uses (optional)<input name="maxUses" type="number" min="1" class="field"></label>
              <label>Expires (optional, IST)<input name="expiresAt" type="datetime-local" class="field"></label>
              <button class="btn btn-grad" type="submit">Create code</button>
            </form>
          </section>
          <section class="panel"><h2>Existing codes</h2>
            <table class="data"><thead><tr><th>Code</th><th>%</th><th>Uses</th><th>Status</th><th></th></tr></thead><tbody>
              ${promos.map((p) => `<tr><td><b>${esc(p.code)}</b><br><small>${esc(p.label)}</small></td><td>${p.percent}</td>
                <td>${p.uses}${p.maxUses ? ` / ${p.maxUses}` : ''}</td>
                <td><span class="pill-status ${p.active ? 'paid' : 'cancelled'}">${p.active ? 'Active' : 'Off'}</span></td>
                <td><button class="btn btn-ghost" type="button" data-toggle-promo="${esc(p.code)}" data-active="${p.active}">${p.active ? 'Turn off' : 'Turn on'}</button></td></tr>`).join('')}
            </tbody></table>
          </section>
        </div>`;
      $('#promoForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        const body = {
          code: f.code, percent: f.percent, label: f.label,
          maxUses: f.maxUses ? Number(f.maxUses) : null,
          expiresAt: f.expiresAt ? `${f.expiresAt}:00+05:30` : null,
        };
        try { await api('/api/admin/promos', { method: 'POST', body }); toast('Promo created'); route(); }
        catch (err) { toast(err.message); }
      });
    },

    async messages(main) {
      const { messages } = await api('/api/admin/messages');
      main.innerHTML = `
        <h1 class="admin-title">Contact messages</h1>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>From</th><th>Message</th><th>Received</th><th>Status</th></tr></thead>
          <tbody>${messages.map((m) => `
            <tr><td><b>${esc(m.name)}</b><br><small>${esc(m.email)}</small><br><small>${esc(m.topic)}</small></td>
            <td class="pre">${esc(m.message)}</td><td><small>${fmtDate(m.created_at)}</small></td>
            <td><select class="field" data-message="${m.id}">${['new', 'open', 'closed'].map((s) => `<option ${s === m.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td colspan="4">No messages yet.</td></tr>'}
          </tbody></table></div>`;
    },

    async returns(main) {
      const { returns } = await api('/api/admin/returns');
      const next = ['requested', 'approved', 'received', 'refunded', 'rejected'];
      main.innerHTML = `
        <h1 class="admin-title">Return requests</h1>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Order</th><th>Customer</th><th>Reason</th><th>Requested</th><th>Status</th></tr></thead>
          <tbody>${returns.map((r) => `
            <tr><td><b>${esc(r.order_id)}</b><br><small>${money(r.order_total)}</small></td><td>${esc(r.customer_name)}</td>
            <td class="pre">${esc(r.reason)}</td><td><small>${fmtDate(r.created_at)}</small></td>
            <td><select class="field" data-return="${r.id}">${next.map((s) => `<option ${s === r.status ? 'selected' : ''}>${s}</option>`).join('')}</select></td></tr>`).join('') || '<tr><td colspan="5">No return requests.</td></tr>'}
          </tbody></table></div>`;
    },

    async reviews(main) {
      const { reviews } = await api('/api/admin/reviews?status=pending');
      main.innerHTML = `
        <h1 class="admin-title">Reviews awaiting approval</h1>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Product</th><th>Review</th><th>Author</th><th></th></tr></thead>
          <tbody>${reviews.map((r) => `
            <tr><td>${esc(r.product_name)}</td>
            <td><b>${'★'.repeat(r.rating)} ${esc(r.title)}</b><p class="pre">${esc(r.body)}</p></td>
            <td>${esc(r.name)}<br><small>${esc(r.email)}</small><br>${r.verified ? '<span class="pill-status paid">Verified buyer</span>' : '<small class="muted">Not a verified purchase</small>'}</td>
            <td><button class="btn btn-grad" type="button" data-review="${r.id}" data-status="approved">Approve</button>
                <button class="btn btn-ghost" type="button" data-review="${r.id}" data-status="rejected">Reject</button></td></tr>`).join('') || '<tr><td colspan="4">Nothing waiting. 🎉</td></tr>'}
          </tbody></table></div>`;
    },

    async customers(main) {
      const { customers } = await api('/api/admin/customers');
      main.innerHTML = `
        <h1 class="admin-title">Customers</h1>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Name</th><th>Email</th><th>Phone</th><th class="r">Orders</th><th>Joined</th></tr></thead>
          <tbody>${customers.map((c) => `<tr><td>${esc(c.name)}</td><td>${esc(c.email)}</td><td>${esc(c.phone || '—')}</td><td class="r">${c.orderCount}</td><td><small>${fmtDate(c.created_at)}</small></td></tr>`).join('') || '<tr><td colspan="5">No customers yet.</td></tr>'}</tbody>
        </table></div>`;
    },

    async subscribers(main) {
      const { subscribers } = await api('/api/admin/subscribers');
      main.innerHTML = `
        <h1 class="admin-title">Drop list subscribers</h1>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>Email</th><th>Confirmed</th><th>Signed up</th></tr></thead>
          <tbody>${subscribers.map((s) => `<tr><td>${esc(s.email)}</td><td>${s.confirmed_at ? fmtDate(s.confirmed_at) : '<span class="muted">pending</span>'}</td><td><small>${fmtDate(s.created_at)}</small></td></tr>`).join('') || '<tr><td colspan="3">No subscribers yet.</td></tr>'}</tbody>
        </table></div>`;
    },

    async audit(main) {
      const { entries } = await api('/api/admin/audit?limit=200');
      main.innerHTML = `
        <h1 class="admin-title">Audit log</h1>
        <div class="table-wrap"><table class="data">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
          <tbody>${entries.map((e) => `<tr><td><small>${fmtDate(e.created_at)}</small></td><td>${esc(e.actor)}</td><td>${esc(e.action)}</td><td>${esc(e.entity || '')} ${esc(e.entity_id || '')}</td><td><small>${esc(JSON.stringify(e.meta))}</small></td></tr>`).join('')}</tbody>
        </table></div>`;
    },
  };

  /* ---------- Product editor ---------- */
  function productEditor(main, p) {
    const isNew = !p;
    const v = (x) => esc(x ?? '');
    const specs = p ? Object.entries(p.specifications).map(([k, val]) => `${k}: ${val}`).join('\n') : '';
    const variants = p ? p.colors.map((c) => `${c.name} | ${c.hex} | ${c.stock}`).join('\n') : 'Matte Black | #1E1E1E | 10';
    main.innerHTML = `
      <div class="admin-head">
        <h1 class="admin-title">${isNew ? 'New product' : `Edit: ${v(p.name)}`}</h1>
        <button class="btn btn-ghost" type="button" data-action="back-products">← Back</button>
      </div>
      <form id="productForm" class="admin-form wide" novalidate>
        <label>Name<input name="name" class="field" required value="${v(p?.name)}"></label>
        <label>Category<input name="category" class="field" required value="${v(p?.category)}" placeholder="Metal & Titanium"></label>
        <label>Tagline<input name="tagline" class="field" value="${v(p?.tagline)}"></label>
        <label>Price (₹, incl. GST)<input name="price" type="number" min="1" class="field" required value="${v(p?.price)}"></label>
        <label>Compare-at price (optional)<input name="compareAt" type="number" min="0" class="field" value="${v(p?.compareAt)}"></label>
        <label>Badge<input name="badge" class="field" value="${v(p?.badge)}" placeholder="Best Seller / New Drop / Limited"></label>
        <label class="full">Description<textarea name="description" class="field" rows="4">${v(p?.description)}</textarea></label>
        <label class="full">Highlights (one per line)<textarea name="highlights" class="field" rows="4">${v((p?.highlights || []).join('\n'))}</textarea></label>
        <label class="full">Specifications (one per line, "Label: value")<textarea name="specs" class="field" rows="5">${v(specs)}</textarea></label>
        <label class="full">Colours & stock (one per line: "Name | #hex | stock")<textarea name="variants" class="field" rows="4">${v(variants)}</textarea></label>
        <label class="full">Image paths (one per line; use /media/… or /uploads/…)<textarea name="images" class="field" rows="3">${v((p?.images || []).join('\n'))}</textarea></label>
        <label class="check"><input type="checkbox" name="isNew" ${p?.isNew ? 'checked' : ''}> New arrival</label>
        <label class="check"><input type="checkbox" name="active" ${!p || p.active ? 'checked' : ''}> Visible in shop</label>
        <div class="full form-actions">
          <button class="btn btn-grad" type="submit">${isNew ? 'Create product' : 'Save changes'}</button>
        </div>
      </form>
      ${isNew ? '' : `
        <section class="panel" style="margin-top:1.5rem">
          <h2>Upload photo</h2>
          <p class="muted small">JPG, PNG or WEBP, up to 3 MB. Added to the end of the gallery.</p>
          <form id="imageForm" class="admin-form"><input type="file" name="image" accept="image/jpeg,image/png,image/webp" class="field" required><button class="btn btn-ink" type="submit">Upload</button></form>
        </section>`}`;

    const lines = (s) => String(s || '').split('\n').map((x) => x.trim()).filter(Boolean);

    $('#productForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        const variants = lines(f.get('variants')).map((row) => {
          const [colorName, colorHex, stock] = row.split('|').map((x) => x.trim());
          return { colorName, colorHex, stock: Number(stock) };
        });
        const specifications = Object.fromEntries(lines(f.get('specs')).map((row) => {
          const i = row.indexOf(':');
          return [row.slice(0, i).trim(), row.slice(i + 1).trim()];
        }));
        const body = {
          name: f.get('name'),
          category: f.get('category'),
          tagline: f.get('tagline'),
          price: Number(f.get('price')),
          compareAt: f.get('compareAt') ? Number(f.get('compareAt')) : null,
          badge: f.get('badge') || null,
          description: f.get('description'),
          highlights: lines(f.get('highlights')),
          specifications,
          images: lines(f.get('images')),
          variants,
          isNew: f.get('isNew') === 'on',
          active: f.get('active') === 'on',
        };
        if (isNew) {
          const { product } = await api('/api/admin/products', { method: 'POST', body });
          toast('Product created');
          state.editing = product.id;
        } else {
          await api(`/api/admin/products/${encodeURIComponent(p.id)}`, { method: 'PATCH', body });
          toast('Saved');
        }
        route();
      } catch (err) {
        toast(err.details?.[0]?.message || err.message);
      }
    });

    $('#imageForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api(`/api/admin/products/${encodeURIComponent(p.id)}/images`, { method: 'POST', body: new FormData(e.target) });
        toast('Photo uploaded');
        route();
      } catch (err) { toast(err.message); }
    });
  }

  /* ---------- Delegated actions ---------- */
  root.addEventListener('click', async (e) => {
    const tab = e.target.closest('[data-tab]');
    if (tab) { location.hash = tab.dataset.tab; return; }

    const saveOrder = e.target.closest('[data-save-order]');
    if (saveOrder) {
      const row = saveOrder.closest('tr');
      const body = {
        status: row.querySelector('[data-field="status"]').value,
        trackingNumber: row.querySelector('[data-field="trackingNumber"]').value.trim() || undefined,
        courier: row.querySelector('[data-field="courier"]').value.trim() || undefined,
      };
      try {
        await api(`/api/admin/orders/${encodeURIComponent(saveOrder.dataset.saveOrder)}`, { method: 'PATCH', body });
        toast('Order updated · customer notified');
        route();
      } catch (err) { toast(err.message); }
      return;
    }

    const refund = e.target.closest('[data-refund]');
    if (refund) {
      if (!confirm('Refund this order in full? The payment is returned to the customer and stock is restored.')) return;
      try {
        await api(`/api/admin/orders/${encodeURIComponent(refund.dataset.refund)}/refund`, { method: 'POST' });
        toast('Refund started · customer notified');
        route();
      } catch (err) { toast(err.message); }
      return;
    }

    const review = e.target.closest('[data-review]');
    if (review) {
      try {
        await api(`/api/admin/reviews/${review.dataset.review}`, { method: 'PATCH', body: { status: review.dataset.status } });
        toast(`Review ${review.dataset.status}`);
        route();
      } catch (err) { toast(err.message); }
      return;
    }

    const toggle = e.target.closest('[data-toggle-promo]');
    if (toggle) {
      try {
        await api(`/api/admin/promos/${encodeURIComponent(toggle.dataset.togglePromo)}`, {
          method: 'PATCH', body: { active: toggle.dataset.active !== 'true' },
        });
        route();
      } catch (err) { toast(err.message); }
      return;
    }

    const action = e.target.closest('[data-action]');
    if (!action) return;
    if (action.dataset.action === 'new-product') { state.editing = 'new'; return route(); }
    if (action.dataset.action === 'edit-product') { state.editing = action.dataset.id; return route(); }
    if (action.dataset.action === 'back-products') { state.editing = null; return route(); }
  });

  root.addEventListener('change', async (e) => {
    const msg = e.target.dataset.message;
    if (msg) {
      try { await api(`/api/admin/messages/${msg}`, { method: 'PATCH', body: { status: e.target.value } }); toast('Message updated'); }
      catch (err) { toast(err.message); }
    }
    const ret = e.target.dataset.return;
    if (ret) {
      try { await api(`/api/admin/returns/${ret}`, { method: 'PATCH', body: { status: e.target.value } }); toast('Return updated'); }
      catch (err) { toast(err.message); }
    }
    if (e.target.id === 'orderFilter') { state.orderFilter = e.target.value; route(); }
  });

  window.addEventListener('hashchange', () => { state.editing = null; route(); });

  /* ---------- Boot ---------- */
  (async () => {
    try {
      const { admin } = await api('/api/admin/me');
      state.admin = admin;
      shell();
    } catch {
      loginView();
    }
  })();
})();
