// app.js — CakeDelight frontend logic.
// Talks ONLY to the API Gateway (port 5000) — never directly to the
// individual microservices. The Gateway is the single entry point: it
// verifies the JWT and forwards to catalog/order/rating/auth internally.
// Auth state (JWT + user info) lives in localStorage since this is a
// real browser page, not an in-chat preview — that's what lets
// basket/orders survive a page reload without asking to log in again.

const GATEWAY = 'http://localhost:5000/api';

const API = {
  catalog: `${GATEWAY}/catalog`,
  order: `${GATEWAY}/order`,
  rating: `${GATEWAY}/rating`,
  notification: `${GATEWAY}/notification`,
  auth: `${GATEWAY}/auth`
};

// ---------- Auth state ----------

let currentUser = null; // { id, name, email } or null when logged out

function getToken() {
  return localStorage.getItem('cd_token');
}

function setSession(token, user) {
  localStorage.setItem('cd_token', token);
  localStorage.setItem('cd_user', JSON.stringify(user));
  currentUser = user;
}

function clearSession() {
  localStorage.removeItem('cd_token');
  localStorage.removeItem('cd_user');
  currentUser = null;
}

function authHeaders(extra = {}) {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}`, ...extra } : { ...extra };
}

// Checks the stored token is still valid by asking auth-service. Called
// once on page load. If the token expired or the user was deleted,
// auth-service returns 401 and we quietly log out.
async function restoreSession() {
  const token = getToken();
  if (!token) return;

  try {
    const res = await fetch(`${API.auth}/me`, { headers: authHeaders() });
    if (!res.ok) throw new Error('Session expired');
    currentUser = await res.json();
  } catch (err) {
    clearSession();
  }
  renderAuthArea();
}

function renderAuthArea() {
  const area = document.getElementById('authArea');
  if (currentUser) {
    area.innerHTML = `
      <div class="user-chip">
        <span class="name">Hi, ${currentUser.name}</span>
        <button class="logout-btn" id="logoutBtn">Log out</button>
      </div>
    `;
    document.getElementById('logoutBtn').addEventListener('click', () => {
      clearSession();
      renderAuthArea();
      toast('Logged out');
      loadBasket();
    });
  } else {
    area.innerHTML = `<button class="auth-btn" id="openAuthBtn">Login / Register</button>`;
    document.getElementById('openAuthBtn').addEventListener('click', () => openAuthModal());
  }
}

// Returns true if logged in; otherwise opens the login modal and returns
// false, so callers can bail out of whatever action needed auth.
function requireLogin() {
  if (currentUser) return true;
  toast('Please log in first', true);
  openAuthModal();
  return false;
}

// ---------- Auth modal ----------

function openAuthModal() {
  document.getElementById('loginError').textContent = '';
  document.getElementById('registerError').textContent = '';
  document.getElementById('authModal').classList.remove('hidden');
}

function closeAuthModal() {
  document.getElementById('authModal').classList.add('hidden');
}

function switchAuthTab(tab) {
  document.querySelectorAll('.auth-tab-btn').forEach(b => b.classList.toggle('active', b.dataset.authtab === tab));
  document.getElementById('loginForm').classList.toggle('hidden', tab !== 'login');
  document.getElementById('registerForm').classList.toggle('hidden', tab !== 'register');
}

async function handleLogin(e) {
  e.preventDefault();
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPassword').value;
  const errorEl = document.getElementById('loginError');
  errorEl.textContent = '';

  try {
    const res = await fetch(`${API.auth}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Login failed');

    setSession(data.token, data.user);
    renderAuthArea();
    closeAuthModal();
    toast(`Welcome back, ${data.user.name}!`);
    loadBasket();
    loadOrders();
  } catch (err) {
    errorEl.textContent = err.message;
  }
}

async function handleRegister(e) {
  e.preventDefault();
  const name = document.getElementById('registerName').value.trim();
  const email = document.getElementById('registerEmail').value.trim();
  const password = document.getElementById('registerPassword').value;
  const errorEl = document.getElementById('registerError');
  errorEl.textContent = '';

  try {
    const res = await fetch(`${API.auth}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, email, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Registration failed');

    setSession(data.token, data.user);
    renderAuthArea();
    closeAuthModal();
    toast(`Welcome to CakeDelight, ${data.user.name}!`);
    loadBasket();
    loadOrders();
  } catch (err) {
    errorEl.textContent = err.message;
  }
}

// ---------- Toast ----------

let toastTimer;
function toast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.remove('hidden');
  el.classList.toggle('error', isError);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
}

// ---------- Tabs ----------

function initTabs() {
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
      if (btn.dataset.tab === 'basket') loadBasket();
      if (btn.dataset.tab === 'orders') loadOrders();
    });
  });
}

// ---------- Browse / Catalog ----------
// Browsing stays public — no login required just to look at cakes.

async function fetchCakes() {
  const name = document.getElementById('filterName').value.trim();
  const category = document.getElementById('filterCategory').value;
  const minPrice = document.getElementById('filterMinPrice').value;
  const maxPrice = document.getElementById('filterMaxPrice').value;

  const params = new URLSearchParams();
  if (name) params.set('name', name);
  if (category) params.set('category', category);
  if (minPrice) params.set('minPrice', minPrice);
  if (maxPrice) params.set('maxPrice', maxPrice);

  try {
    const res = await fetch(`${API.catalog}/cakes?${params.toString()}`);
    const cakes = await res.json();
    renderCakes(cakes);
    populateCategoryOptions(cakes);
  } catch (err) {
    toast('Could not reach Catalog Service — is it running?', true);
    document.getElementById('cakeGrid').innerHTML = `<div class="empty-state">Catalog Service unavailable.</div>`;
  }
}

let knownCategories = new Set();
function populateCategoryOptions(cakes) {
  const select = document.getElementById('filterCategory');
  const current = select.value;
  cakes.forEach(c => knownCategories.add(c.category));
  select.innerHTML = `<option value="">All categories</option>` +
    [...knownCategories].sort().map(c => `<option value="${c}">${c}</option>`).join('');
  select.value = current;
}

function renderCakes(cakes) {
  const grid = document.getElementById('cakeGrid');
  if (cakes.length === 0) {
    grid.innerHTML = `<div class="empty-state">No cakes match your filters.</div>`;
    return;
  }
  grid.innerHTML = cakes.map(cake => `
    <div class="cake-card">
      <img src="${cake.imageUrl}" alt="${cake.name}" onerror="this.style.display='none'" />
      <div class="cake-card-body">
        <div class="cake-category">${cake.category}</div>
        <div class="cake-name">${cake.name}</div>
        <div class="cake-desc">${cake.description || ''}</div>
        <div class="cake-rating" data-cake-id="${cake._id}" data-cake-name="${cake.name}">Loading rating...</div>
        ${!cake.available ? '<span class="unavailable-badge">Unavailable</span>' : ''}
        <div class="cake-price">₹${cake.price}</div>
        <button class="add-btn" data-id="${cake._id}" ${!cake.available ? 'disabled' : ''}>
          ${cake.available ? 'Add to Basket' : 'Sold Out'}
        </button>
      </div>
    </div>
  `).join('');

  grid.querySelectorAll('.add-btn').forEach(btn => {
    btn.addEventListener('click', () => addToBasket(btn.dataset.id));
  });

  grid.querySelectorAll('.cake-rating').forEach(el => {
    el.addEventListener('click', () => openReviewsModal(el.dataset.cakeId, el.dataset.cakeName));
  });

  loadRatingBadges(cakes);
}

// Ratings are public to view (no login needed) — fetches each cake's
// average/count in parallel and fills in the placeholder once ready.
async function loadRatingBadges(cakes) {
  await Promise.all(cakes.map(async cake => {
    const el = document.querySelector(`.cake-rating[data-cake-id="${cake._id}"]`);
    if (!el) return;
    try {
      const res = await fetch(`${API.rating}/cakes/${cake._id}/ratings/summary`);
      const summary = await res.json();
      el.textContent = summary.count > 0
        ? `★ ${summary.average} (${summary.count} rating${summary.count === 1 ? '' : 's'}) — see reviews`
        : 'No ratings yet';
    } catch (err) {
      el.textContent = '';
    }
  }));
}

// Fetches and displays individual ratings/comments for a cake — this is
// what makes review comments actually visible, not just the average.
async function openReviewsModal(cakeId, cakeName) {
  document.getElementById('reviewsCakeName').textContent = `Reviews for ${cakeName}`;
  const listEl = document.getElementById('reviewsList');
  listEl.innerHTML = `<div class="empty-state">Loading reviews...</div>`;
  document.getElementById('reviewsModal').classList.remove('hidden');

  try {
    const res = await fetch(`${API.rating}/cakes/${cakeId}/ratings`);
    const reviews = await res.json();

    if (reviews.length === 0) {
      listEl.innerHTML = `<div class="empty-state">No reviews yet — be the first to rate this cake!</div>`;
      return;
    }

    listEl.innerHTML = reviews.map(r => `
      <div class="review-item">
        <span class="review-stars">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span>
        <span class="review-name">${r.customerName || 'Anonymous'}</span>
        ${r.comment ? `<div class="review-comment">${r.comment}</div>` : ''}
        <div class="review-date">${new Date(r.createdAt).toLocaleDateString()}</div>
      </div>
    `).join('');
  } catch (err) {
    listEl.innerHTML = `<div class="empty-state">Could not load reviews — is Rating Service running?</div>`;
  }
}

// ---------- Basket (requires login) ----------

async function addToBasket(cakeId) {
  if (!requireLogin()) return;
  try {
    const res = await fetch(`${API.order}/basket/items`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ cakeId, quantity: 1 })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to add to basket');
    toast('Added to basket');
    updateBasketBadge(data.items);
  } catch (err) {
    toast(err.message, true);
  }
}

async function loadBasket() {
  if (!currentUser) {
    document.getElementById('basketItems').innerHTML = `<div class="empty-state">Log in to see your basket.</div>`;
    document.getElementById('basketTotal').textContent = '₹0';
    updateBasketBadge([]);
    return;
  }
  try {
    const res = await fetch(`${API.order}/basket`, { headers: authHeaders() });
    if (res.status === 401) { clearSession(); renderAuthArea(); return; }
    const data = await res.json();
    renderBasket(data);
    updateBasketBadge(data.items);
  } catch (err) {
    toast('Could not reach Order Service — is it running?', true);
  }
}

function updateBasketBadge(items) {
  const count = (items || []).reduce((sum, i) => sum + i.quantity, 0);
  document.getElementById('basketCount').textContent = count;
}

function renderBasket(basket) {
  const container = document.getElementById('basketItems');
  if (!basket.items || basket.items.length === 0) {
    container.innerHTML = `<div class="empty-state">Your basket is empty. Go add some cake!</div>`;
    document.getElementById('basketTotal').textContent = '₹0';
    return;
  }

  container.innerHTML = basket.items.map(item => `
    <div class="basket-row" data-cake-id="${item.cakeId}">
      <div class="name">${item.cakeName}<div class="price">₹${item.price} each</div></div>
      <div class="qty-controls">
        <button class="qty-dec">−</button>
        <span>${item.quantity}</span>
        <button class="qty-inc">+</button>
      </div>
      <div class="price">₹${item.price * item.quantity}</div>
      <button class="remove-btn">Remove</button>
    </div>
  `).join('');

  document.getElementById('basketTotal').textContent = `₹${basket.total}`;

  container.querySelectorAll('.basket-row').forEach(row => {
    const cakeId = row.dataset.cakeId;
    const item = basket.items.find(i => i.cakeId === cakeId);

    row.querySelector('.qty-inc').addEventListener('click', () => updateQuantity(cakeId, item.quantity + 1));
    row.querySelector('.qty-dec').addEventListener('click', () => {
      if (item.quantity > 1) updateQuantity(cakeId, item.quantity - 1);
      else removeFromBasket(cakeId);
    });
    row.querySelector('.remove-btn').addEventListener('click', () => removeFromBasket(cakeId));
  });
}

async function updateQuantity(cakeId, quantity) {
  try {
    const res = await fetch(`${API.order}/basket/items/${cakeId}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ quantity })
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to update quantity');
    loadBasket();
  } catch (err) {
    toast(err.message, true);
  }
}

async function removeFromBasket(cakeId) {
  try {
    const res = await fetch(`${API.order}/basket/items/${cakeId}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    if (!res.ok && res.status !== 204) throw new Error('Failed to remove item');
    loadBasket();
  } catch (err) {
    toast(err.message, true);
  }
}

async function checkout() {
  if (!requireLogin()) return;
  const deliveryAddress = document.getElementById('deliveryAddress').value.trim();
  const resultEl = document.getElementById('checkoutResult');
  resultEl.innerHTML = '';

  try {
    const res = await fetch(`${API.order}/checkout`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ deliveryAddress })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Checkout failed');

    toast('Order placed! Confirmation email sent.');
    resultEl.innerHTML = `<div class="order-card">
      <div class="order-header">
        <span class="order-id">Order #${data.orderId}</span>
        <span class="order-status">${data.status}</span>
      </div>
      <div>Total: ₹${data.total}</div>
    </div>`;
    document.getElementById('deliveryAddress').value = '';
    loadBasket();
  } catch (err) {
    toast(err.message, true);
  }
}

// ---------- Orders (requires login) ----------

async function loadOrders() {
  if (!currentUser) {
    document.getElementById('ordersList').innerHTML = `<div class="empty-state">Log in to see your orders.</div>`;
    return;
  }
  try {
    const res = await fetch(`${API.order}/orders`, { headers: authHeaders() });
    if (res.status === 401) { clearSession(); renderAuthArea(); return; }
    const orders = await res.json();
    renderOrders(orders);
  } catch (err) {
    toast('Could not reach Order Service — is it running?', true);
  }
}

function renderOrders(orders) {
  const container = document.getElementById('ordersList');
  if (orders.length === 0) {
    container.innerHTML = `<div class="empty-state">No orders yet.</div>`;
    return;
  }

  container.innerHTML = orders.map(order => `
    <div class="order-card">
      <div class="order-header">
        <span class="order-id">Order #${order._id}</span>
        <span class="order-status">${order.status}</span>
      </div>
      ${order.items.map(item => `
        <div class="order-item-row">
          <span>${item.cakeName} × ${item.quantity}</span>
          <button class="rate-btn" data-cake-id="${item.cakeId}" data-cake-name="${item.cakeName}">Rate</button>
        </div>
      `).join('')}
      <div class="order-item-row" style="font-weight:700; margin-top:6px;">
        <span>Total</span><span>₹${order.total}</span>
      </div>
    </div>
  `).join('');

  container.querySelectorAll('.rate-btn').forEach(btn => {
    btn.addEventListener('click', () => openRatingModal(btn.dataset.cakeId, btn.dataset.cakeName));
  });
}

// ---------- Ratings (requires login to submit, public to view) ----------

let currentRatingCakeId = null;
let selectedStars = 0;

function openRatingModal(cakeId, cakeName) {
  if (!requireLogin()) return;
  currentRatingCakeId = cakeId;
  selectedStars = 0;
  document.getElementById('ratingCakeName').textContent = `Rate ${cakeName}`;
  document.getElementById('ratingComment').value = '';
  updateStarDisplay();
  document.getElementById('ratingModal').classList.remove('hidden');
}

function updateStarDisplay() {
  document.querySelectorAll('#starPicker span').forEach(star => {
    star.classList.toggle('filled', Number(star.dataset.star) <= selectedStars);
  });
}

async function submitRating() {
  if (selectedStars === 0) {
    toast('Pick a star rating first', true);
    return;
  }
  const comment = document.getElementById('ratingComment').value.trim();

  try {
    const res = await fetch(`${API.rating}/cakes/${currentRatingCakeId}/ratings`, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ stars: selectedStars, comment })
    });
    if (!res.ok) throw new Error((await res.json()).error || 'Failed to submit rating');
    toast('Thanks for your rating!');
    document.getElementById('ratingModal').classList.add('hidden');
  } catch (err) {
    toast(err.message, true);
  }
}

// ---------- Init ----------

document.addEventListener('DOMContentLoaded', () => {
  initTabs();
  renderAuthArea();
  restoreSession();

  document.getElementById('applyFilters').addEventListener('click', fetchCakes);
  document.getElementById('clearFilters').addEventListener('click', () => {
    document.getElementById('filterName').value = '';
    document.getElementById('filterCategory').value = '';
    document.getElementById('filterMinPrice').value = '';
    document.getElementById('filterMaxPrice').value = '';
    fetchCakes();
  });
  document.getElementById('checkoutBtn').addEventListener('click', checkout);

  // Auth modal wiring
  document.querySelectorAll('.auth-tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchAuthTab(btn.dataset.authtab));
  });
  document.getElementById('loginForm').addEventListener('submit', handleLogin);
  document.getElementById('registerForm').addEventListener('submit', handleRegister);
  document.getElementById('cancelAuth').addEventListener('click', closeAuthModal);

  // Rating modal wiring
  document.querySelectorAll('#starPicker span').forEach(star => {
    star.addEventListener('click', () => {
      selectedStars = Number(star.dataset.star);
      updateStarDisplay();
    });
  });
  document.getElementById('submitRating').addEventListener('click', submitRating);
  document.getElementById('cancelRating').addEventListener('click', () => {
    document.getElementById('ratingModal').classList.add('hidden');
  });
  document.getElementById('closeReviews').addEventListener('click', () => {
    document.getElementById('reviewsModal').classList.add('hidden');
  });

  fetchCakes();
  loadBasket();
});
