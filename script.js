/* ============================================================
   Bead Studio — shared script for all pages
   Loads images.json and renders whichever page it runs on.
   ============================================================ */

const DATA_URL = "images.json";
const CART_KEY = "beadstudio-cart";

/* ── Cart (persisted in localStorage, shared across pages) ──── */
function getCart() {
  try { return JSON.parse(localStorage.getItem(CART_KEY)) || []; }
  catch (e) { return []; }
}
function saveCart(cart) { localStorage.setItem(CART_KEY, JSON.stringify(cart)); }
function addToCart(item) {
  const cart = getCart();
  cart.push(item);
  saveCart(cart);
  updateCartBadge();
}
function updateCartBadge() {
  const badge = document.getElementById("cart-count");
  if (!badge) return;
  const count = getCart().length;
  badge.textContent = count;
  badge.classList.toggle("hidden", count === 0);
}
// Set the quantity of one product id (0 removes it). The cart is a flat
// list of line entries, so we drop all of that id and re-add `qty` copies.
function setCartQty(id, qty) {
  const kept = getCart().filter((it) => it.id !== id);
  const one = getCart().find((it) => it.id === id);
  for (let i = 0; i < qty && one; i++) {
    kept.push({ id: one.id, title: one.title, price: one.price });
  }
  saveCart(kept);
  updateCartBadge();
}
function removeFromCart(id) { setCartQty(id, 0); }
function clearCart() { saveCart([]); updateCartBadge(); }

/* ── Data ──────────────────────────────────────────────────── */
function loadData() {
  return fetch(DATA_URL).then((r) => {
    if (!r.ok) throw new Error("Failed to load " + DATA_URL);
    return r.json();
  });
}

/* ── Product card markup ───────────────────────────────────── */
function productCard(p) {
  const card = document.createElement("div");
  card.className = "product-card";
  card.innerHTML = `
    <div class="product-img"><img src="${p.image}" alt="${p.title}" loading="lazy"></div>
    <div class="product-info">
      <div class="product-name">${p.title}</div>
      <div class="product-desc">${p.description}</div>
      <div class="product-footer">
        <span class="product-price">$${p.price}</span>
        <button class="btn-cart" type="button">Add</button>
      </div>
    </div>`;
  const btn = card.querySelector(".btn-cart");
  btn.addEventListener("click", () => {
    addToCart({ id: p.id, title: p.title, price: p.price });
    btn.textContent = "✓ Added";
    btn.classList.add("added");
    setTimeout(() => { btn.textContent = "Add"; btn.classList.remove("added"); }, 1400);
  });
  return card;
}

function renderProducts(container, products) {
  container.innerHTML = "";
  if (!products.length) {
    container.innerHTML = `<p class="empty-note">No products in this category yet.</p>`;
    return;
  }
  products.forEach((p) => container.appendChild(productCard(p)));
}

/* ── Home page ─────────────────────────────────────────────── */
function initHome(data) {
  const catGrid = document.getElementById("category-grid");
  if (catGrid) {
    catGrid.innerHTML = "";
    data.categories.forEach((c) => {
      const a = document.createElement("a");
      a.className = "cat-card";
      a.href = `shop.html?cat=${encodeURIComponent(c.id)}`;
      a.innerHTML = `
        <img src="${c.image}" alt="${c.label}" loading="lazy">
        <div class="cat-label">${c.label}</div>`;
      catGrid.appendChild(a);
    });
  }

  const featGrid = document.getElementById("featured-grid");
  if (featGrid) {
    renderProducts(featGrid, data.products.filter((p) => p.featured));
  }
}

/* ── Shop page (tabbed grid, honours ?cat= in URL) ─────────── */
function initShop(data) {
  const grid = document.getElementById("product-grid");
  const tabs = document.getElementById("tabs");
  if (!grid || !tabs) return;

  function show(cat) {
    renderProducts(grid, data.products.filter((p) => p.category === cat));
    tabs.querySelectorAll(".tab").forEach((t) =>
      t.classList.toggle("active", t.dataset.cat === cat)
    );
  }

  // Build a tab per category from the data.
  tabs.innerHTML = "";
  data.categories.forEach((c) => {
    const btn = document.createElement("button");
    btn.className = "tab";
    btn.dataset.cat = c.id;
    btn.textContent = c.label;
    btn.addEventListener("click", () => show(c.id));
    tabs.appendChild(btn);
  });

  const requested = new URLSearchParams(location.search).get("cat");
  const valid = data.categories.some((c) => c.id === requested);
  show(valid ? requested : data.categories[0].id);
}

/* ── AR Preview page (camera try-on + customiser) ──────────────
   A beginner-friendly "AR" MVP: open the webcam, overlay the chosen
   bead image on the live feed, and let the user drag/resize it to
   position it on themselves. No libraries — just getUserMedia + a
   draggable <img>. Works on https or http://localhost.
   ------------------------------------------------------------- */
function initAR(data) {
  const stage = document.getElementById("ar-stage");
  const thumbs = document.getElementById("ar-thumbs");
  const video = document.getElementById("ar-video");
  const overlay = document.getElementById("ar-overlay");
  const placeholder = document.getElementById("ar-placeholder");
  const cameraBtn = document.getElementById("ar-camera-btn");
  const sizeInput = document.getElementById("ar-size");
  const beadSelect = document.getElementById("ar-bead");
  const qty = document.getElementById("ar-qty");
  const total = document.getElementById("ar-total");
  const addBtn = document.getElementById("ar-add");
  if (!stage || !thumbs || !overlay) return;

  // Beads + gemstones are the "try-on-able" items.
  const items = data.products.filter(
    (p) => p.category === "Beads" || p.category === "Gemstones"
  );
  let current = items[0];
  let stream = null; // active camera stream, or null when off

  /* — Pick which bead is shown on the overlay — */
  function select(item) {
    current = item;
    overlay.src = item.image;
    overlay.alt = item.title;
    thumbs.querySelectorAll(".ar-thumb").forEach((t) =>
      t.classList.toggle("active", Number(t.dataset.id) === item.id)
    );
    if (beadSelect) beadSelect.value = String(item.id);
    updateTotal();
  }

  function updateTotal() {
    if (!total) return;
    const n = qty ? Math.max(1, parseInt(qty.value, 10) || 1) : 1;
    total.textContent = "$" + current.price * n;
  }

  /* — Camera on/off — */
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert("Camera isn't supported here. Open the site over https or on localhost in a modern browser.");
      return;
    }
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user" },
        audio: false,
      });
      video.srcObject = stream;
      video.classList.add("on");
      if (placeholder) placeholder.classList.add("hidden");
      cameraBtn.textContent = "Stop Camera";
    } catch (err) {
      console.error(err);
      alert("Couldn't access the camera. Please allow camera permission and try again.");
    }
  }

  function stopCamera() {
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
    video.srcObject = null;
    video.classList.remove("on");
    if (placeholder) placeholder.classList.remove("hidden");
    cameraBtn.textContent = "Start Camera";
  }

  if (cameraBtn) {
    cameraBtn.addEventListener("click", () => {
      if (stream) stopCamera();
      else startCamera();
    });
  }
  // Release the camera when leaving the page.
  window.addEventListener("pagehide", stopCamera);

  /* — Drag the overlay to position it (mouse + touch via pointer events) — */
  function moveTo(clientX, clientY) {
    const r = stage.getBoundingClientRect();
    const xp = Math.max(0, Math.min(100, ((clientX - r.left) / r.width) * 100));
    const yp = Math.max(0, Math.min(100, ((clientY - r.top) / r.height) * 100));
    overlay.style.left = xp + "%";
    overlay.style.top = yp + "%";
  }
  overlay.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    overlay.setPointerCapture(e.pointerId);
    const onMove = (ev) => moveTo(ev.clientX, ev.clientY);
    const onUp = (ev) => {
      overlay.releasePointerCapture(e.pointerId);
      overlay.removeEventListener("pointermove", onMove);
      overlay.removeEventListener("pointerup", onUp);
    };
    overlay.addEventListener("pointermove", onMove);
    overlay.addEventListener("pointerup", onUp);
  });

  /* — Resize the overlay — */
  if (sizeInput) {
    const applySize = () => { overlay.style.width = sizeInput.value + "px"; };
    sizeInput.addEventListener("input", applySize);
    applySize();
  }

  /* — Thumbnail strip — */
  thumbs.innerHTML = "";
  items.forEach((item) => {
    const b = document.createElement("button");
    b.className = "ar-thumb";
    b.type = "button";
    b.dataset.id = item.id;
    b.innerHTML = `<img src="${item.image}" alt="${item.title}">`;
    b.addEventListener("click", () => select(item));
    thumbs.appendChild(b);
  });

  /* — Bead dropdown — */
  if (beadSelect) {
    beadSelect.innerHTML = "";
    items.forEach((item) => {
      const o = document.createElement("option");
      o.value = String(item.id);
      o.textContent = `${item.title} — $${item.price}`;
      beadSelect.appendChild(o);
    });
    beadSelect.addEventListener("change", () => {
      const found = items.find((i) => i.id === Number(beadSelect.value));
      if (found) select(found);
    });
  }

  if (qty) qty.addEventListener("input", updateTotal);

  if (addBtn) {
    addBtn.addEventListener("click", () => {
      const n = qty ? Math.max(1, parseInt(qty.value, 10) || 1) : 1;
      for (let i = 0; i < n; i++) {
        addToCart({ id: current.id, title: current.title, price: current.price });
      }
      addBtn.textContent = "✓ Added to Cart";
      addBtn.classList.add("added");
      setTimeout(() => {
        addBtn.textContent = "Add to Cart";
        addBtn.classList.remove("added");
      }, 1400);
    });
  }

  select(current);
}

/* ── Cart page ─────────────────────────────────────────────── */
function initCart(data) {
  const root = document.getElementById("cart-root");
  if (!root) return;

  // Look up product details (image) by id for the cart thumbnails.
  const byId = {};
  data.products.forEach((p) => { byId[p.id] = p; });

  function render() {
    // Group the flat cart list into one line per product id.
    const lines = {};
    getCart().forEach((it) => {
      if (!lines[it.id]) lines[it.id] = { ...it, qty: 0 };
      lines[it.id].qty += 1;
    });
    const items = Object.values(lines);

    if (!items.length) {
      root.innerHTML = `
        <div class="cart-empty">
          <p>Your cart is empty.</p>
          <a class="btn btn-primary" href="shop.html">Browse the shop</a>
        </div>`;
      return;
    }

    const totalCount = items.reduce((n, l) => n + l.qty, 0);
    const totalPrice = items.reduce((s, l) => s + l.qty * l.price, 0);

    root.innerHTML = `
      <div class="cart-layout">
        <div class="cart-items"></div>
        <aside class="cart-summary">
          <h2 class="section-title">Summary</h2>
          <div class="cart-row"><span>Items</span><span>${totalCount}</span></div>
          <div class="cart-row total"><span>Total</span><span>$${totalPrice}</span></div>
          <button class="btn btn-primary" id="cart-checkout" type="button">Checkout</button>
          <button class="btn" id="cart-clear" type="button">Clear cart</button>
        </aside>
      </div>`;

    const list = root.querySelector(".cart-items");
    items.forEach((l) => {
      const img = byId[l.id] ? byId[l.id].image : "";
      const row = document.createElement("div");
      row.className = "cart-item";
      row.innerHTML = `
        <div class="cart-thumb"><img src="${img}" alt="${l.title}" loading="lazy"></div>
        <div class="cart-info">
          <div class="cart-name">${l.title}</div>
          <div class="cart-unit">$${l.price} each</div>
        </div>
        <div class="cart-qty">
          <button type="button" data-act="dec" aria-label="Decrease">−</button>
          <span class="qty">${l.qty}</span>
          <button type="button" data-act="inc" aria-label="Increase">+</button>
        </div>
        <div class="cart-line">$${l.qty * l.price}</div>
        <button class="cart-remove" type="button" data-act="remove" aria-label="Remove">✕</button>`;
      row.querySelector('[data-act="inc"]').addEventListener("click", () => { setCartQty(l.id, l.qty + 1); render(); });
      row.querySelector('[data-act="dec"]').addEventListener("click", () => { setCartQty(l.id, l.qty - 1); render(); });
      row.querySelector('[data-act="remove"]').addEventListener("click", () => { removeFromCart(l.id); render(); });
      list.appendChild(row);
    });

    root.querySelector("#cart-clear").addEventListener("click", () => { clearCart(); render(); });
    root.querySelector("#cart-checkout").addEventListener("click", () => {
      clearCart();
      root.innerHTML = `
        <div class="cart-empty">
          <div class="success-icon">✅</div>
          <p>Thank you! Your order has been placed.</p>
          <a class="btn btn-primary" href="shop.html">Continue shopping</a>
        </div>`;
    });
  }

  render();
}

/* ── Contact page (no data needed) ─────────────────────────── */
function initContact() {
  const submit = document.getElementById("contact-submit");
  if (!submit) return;

  submit.addEventListener("click", () => {
    const email = document.getElementById("email").value.trim();
    const msg = document.getElementById("msg").value.trim();
    if (!email || !msg) {
      alert("Please enter your email address and message.");
      return;
    }
    document.getElementById("form-area").style.display = "none";
    document.getElementById("success").style.display = "block";
  });

  const reset = document.getElementById("contact-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      ["name", "email", "topic", "msg"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = "";
      });
      document.getElementById("success").style.display = "none";
      document.getElementById("form-area").style.display = "block";
    });
  }
}

/* ── Boot ──────────────────────────────────────────────────── */
document.addEventListener("DOMContentLoaded", () => {
  updateCartBadge();
  initContact(); // self-contained, no data fetch

  const page = document.body.dataset.page;
  const needsData = ["home", "shop", "ar", "cart"].includes(page);
  if (!needsData) return;

  loadData()
    .then((data) => {
      if (page === "home") initHome(data);
      else if (page === "shop") initShop(data);
      else if (page === "ar") initAR(data);
      else if (page === "cart") initCart(data);
    })
    .catch((err) => {
      console.error(err);
      const fallback = document.getElementById("product-grid")
        || document.getElementById("featured-grid")
        || document.getElementById("ar-thumbs");
      if (fallback) {
        fallback.innerHTML =
          `<p class="empty-note">Couldn't load products. Serve this site over HTTP (e.g. <code>python3 -m http.server</code>).</p>`;
      }
    });
});
