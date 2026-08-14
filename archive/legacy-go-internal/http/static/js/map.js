/* GlowGo map + search */
var GG_MAP_DATA = GG_MAP_DATA || { lat: 33.749, lng: -84.388 };

function ggInitHome() {
  var map = L.map('map').setView([GG_MAP_DATA.lat, GG_MAP_DATA.lng], 12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 18,
    attribution: '© OpenStreetMap'
  }).addTo(map);
  window._ggMap = map;
  ggSearch();
}

function ggLocate() {
  if (!navigator.geolocation) { ggToast('Location not available on this device'); return; }
  ggToast('Finding you…');
  navigator.geolocation.getCurrentPosition(function (pos) {
    GG_MAP_DATA.lat = pos.coords.latitude;
    GG_MAP_DATA.lng = pos.coords.longitude;
    ggSearch();
  }, function () { ggToast('Could not get location — showing default area', 4000); });
}

function ggSearch() {
  var params = new URLSearchParams();
  params.set('lat', GG_MAP_DATA.lat);
  params.set('lng', GG_MAP_DATA.lng);
  var svc = document.getElementById('f-service');
  if (svc && svc.value.trim()) params.set('service', svc.value.trim());
  var radius = document.getElementById('f-radius');
  if (radius) params.set('radius', radius.value);
  var rating = document.getElementById('f-rating');
  if (rating && rating.value) params.set('min_rating', rating.value);
  var price = document.getElementById('f-price');
  if (price && price.value) params.set('max_price', price.value);

  var results = document.getElementById('results');
  results.innerHTML = '<div class="col">' + Array(3).fill('<div class="skeleton" style="height:120px"></div>').join('') + '</div>';

  fetch('/app/search?' + params.toString(), { headers: { 'HX-Request': 'true' } })
    .then(function (r) { return r.text(); })
    .then(function (html) {
      results.innerHTML = html;
      // re-render markers from the list
      var cards = results.querySelectorAll('[data-testid="provider-card"]');
      renderMarkers(cards);
      window._ggMap.invalidateSize();
    })
    .catch(function () { results.innerHTML = '<div class="empty">Search failed — try again.</div>'; });
}

function renderMarkers(cards) {
  var map = window._ggMap;
  if (!map) return;
  if (window._ggMarkers) { window._ggMarkers.forEach(function (m) { map.removeLayer(m); }); }
  window._ggMarkers = [];
  cards.forEach(function (card) {
    var href = card.getAttribute('href');
    var name = card.querySelector('.provider-name');
    var lat = parseFloat(card.getAttribute('data-lat'));
    var lng = parseFloat(card.getAttribute('data-lng'));
    if (!name || !lat || !lng) return;
    var m = L.marker([lat, lng]).addTo(map);
    m.bindPopup('<b>' + name.textContent + '</b><br><a href="' + href + '">View & book →</a>');
    window._ggMarkers.push(m);
  });
  // user dot
  L.circleMarker([GG_MAP_DATA.lat, GG_MAP_DATA.lng], { radius: 8, color: '#FF6B4A', fillColor: '#FF6B4A', fillOpacity: .9 }).addTo(map);
}
