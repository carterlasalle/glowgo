/* GlowGo booking flow: day strip → slots → summary sheet → confirm */
window.GG_BOOKING = window.GG_BOOKING || {};

function ggInitBooking() {
  var B = window.GG_BOOKING;
  B.selectedDate = B.today;
  B.selectedTime = null;
  B.selectedService = B.services && B.services.length ? B.services[0].id : null;
  B.selectedAddons = [];
  B.priceCache = {};
  B.slotCache = {};

  // favorite toggle
  var favBtn = document.querySelector('[data-testid="fav-toggle"]');
  if (favBtn) {
    favBtn.addEventListener('click', function () {
      fetch('/app/favorites/' + B.providerId + '/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'csrf=' + encodeURIComponent(B.csrf)
      }).then(function () { location.reload(); });
    });
  }

  // service radio change
  document.querySelectorAll('[data-testid="service-radio"]').forEach(function (r) {
    r.addEventListener('change', function () {
      B.selectedService = parseInt(r.value, 10);
      ggLoadSlots();
      ggUpdateBookCta();
    });
  });
  document.querySelectorAll('[data-testid="addon-check"]').forEach(function (c) {
    c.addEventListener('change', function () {
      var v = parseInt(c.value, 10);
      var i = B.selectedAddons.indexOf(v);
      if (c.checked && i < 0) B.selectedAddons.push(v);
      if (!c.checked && i >= 0) B.selectedAddons.splice(i, 1);
      ggLoadSlots();
      ggUpdateBookCta();
    });
  });

  // day strip: next 14 days
  var strip = document.getElementById('day-strip');
  var labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  for (var i = 0; i < 14; i++) {
    var d = new Date();
    d.setDate(d.getDate() + i);
    var iso = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    var chip = document.createElement('div');
    chip.className = 'day-chip' + (iso === B.today ? ' selected' : '');
    chip.dataset.date = iso;
    chip.innerHTML = (i === 0 ? '<small>Today</small>' : '<small>' + labels[d.getDay()] + '</small>') + String(d.getDate()).padStart(2, '0');
    chip.addEventListener('click', function () {
      strip.querySelectorAll('.day-chip').forEach(function (c) { c.classList.remove('selected'); });
      this.classList.add('selected');
      B.selectedDate = this.dataset.date;
      B.selectedTime = null;
      ggLoadSlots();
      ggUpdateBookCta();
    });
    strip.appendChild(chip);
  }

  ggLoadSlots();

  // sheet
  document.getElementById('book-cta').addEventListener('click', ggOpenSheet);
  document.getElementById('confirm-booking').addEventListener('click', ggConfirmBooking);
  document.getElementById('sheet-scrim').addEventListener('click', ggCloseSheet);
  document.getElementById('booking-address').addEventListener('change', ggUpdateBookCta);
}

function ggServiceById(id) {
  return (window.GG_BOOKING.services || []).find(function (s) { return s.id === id; });
}

function ggLoadSlots() {
  var B = window.GG_BOOKING;
  var area = document.getElementById('slot-area');
  var svc = ggServiceById(B.selectedService);
  var dur = svc ? svc.duration_minutes : 30;
  var key = B.selectedDate + '-' + B.selectedService + '-' + B.selectedAddons.join(',');
  if (B.slotCache[key]) {
    area.innerHTML = B.slotCache[key];
    ggBindSlots();
    return;
  }
  area.innerHTML = '<div class="skeleton" style="height:90px"></div>';
  var params = new URLSearchParams({ date: B.selectedDate, service: B.selectedService, addons: B.selectedAddons.join(',') });
  fetch('/app/providers/' + B.providerId + '/slots?' + params.toString(), { headers: { 'HX-Request': 'true' } })
    .then(function (r) { return r.text(); })
    .then(function (html) {
      B.slotCache[key] = html;
      area.innerHTML = html;
      ggBindSlots();
    })
    .catch(function () { area.innerHTML = '<p class="small muted">Could not load times.</p>'; });
}

function ggBindSlots() {
  document.querySelectorAll('[data-testid="slot"]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      document.querySelectorAll('[data-testid="slot"]').forEach(function (s) { s.classList.remove('selected'); });
      btn.classList.add('selected');
      window.GG_BOOKING.selectedTime = btn.dataset.start;
      ggUpdateBookCta();
    });
  });
}

function ggUpdateBookCta() {
  var B = window.GG_BOOKING;
  var cta = document.getElementById('book-cta');
  var addr = document.getElementById('booking-address').value.trim();
  cta.disabled = !(B.selectedTime && addr && B.selectedService);
  cta.textContent = B.selectedTime ? 'Book ' + B.selectedTime : 'Pick a time to continue';
}

function ggUseMyLocation() {
  if (!navigator.geolocation) return;
  ggToast('Finding you…');
  navigator.geolocation.getCurrentPosition(function (pos) {
    document.getElementById('booking-lat').value = pos.coords.latitude;
    document.getElementById('booking-lng').value = pos.coords.longitude;
    document.getElementById('booking-address').value = 'My location (' + pos.coords.latitude.toFixed(4) + ', ' + pos.coords.longitude.toFixed(4) + ')';
    ggUpdateBookCta();
  }, function () { ggToast('Location unavailable — type your address instead', 3500); });
}

function ggOpenSheet() {
  var B = window.GG_BOOKING;
  var svc = ggServiceById(B.selectedService);
  if (!svc || !B.selectedTime) return;
  var addonTotal = 0;
  var addonNames = [];
  (B.addons || []).forEach(function (a) {
    if (B.selectedAddons.indexOf(a.id) >= 0) { addonTotal += a.price_cents; addonNames.push(a.name); }
  });
  var total = svc.price_cents + addonTotal;
  var deposit = Math.round(total * B.depositBP / 10000);
  var m = function (c) { return '$' + (c / 100).toFixed(2); };

  // travel estimate (M9: no door surprises — server is authoritative at booking)
  var travelLine = '';
  var lat = parseFloat(document.getElementById('booking-lat').value);
  var lng = parseFloat(document.getElementById('booking-lng').value);
  if (lat && lng) {
    var d = ggHaversine(B.baseLat, B.baseLng, lat, lng);
    var extra = d - (B.freeRadiusKm || 5);
    var travel = extra > 0 ? Math.round(extra * (B.perKmRate || 200) / 100) * 100 : 0;
    if (travel > 0) {
      total += travel;
      travelLine = '<div class="price-row"><span>🚗 Travel (' + d.toFixed(1) + ' km)</span><b>' + m(travel) + '</b></div>';
    }
  }

  document.getElementById('sheet-summary').innerHTML =
    '<div class="price-row"><span>' + svc.name + (svc.duration_minutes ? ' · ' + svc.duration_minutes + ' min' : '') + '</span><b>' + m(svc.price_cents) + '</b></div>' +
    (addonNames.length ? '<div class="price-row"><span>Add-ons: ' + addonNames.join(', ') + '</span><b>' + m(addonTotal) + '</b></div>' : '') +
    travelLine +
    '<div class="price-row"><span>📅 ' + B.selectedDate + ' at ' + B.selectedTime + '</span></div>';
  document.getElementById('sheet-deposit').textContent = m(deposit);
  document.getElementById('sheet-total').textContent = m(total);
  document.getElementById('sheet-scrim').classList.add('open');
  document.getElementById('book-sheet').classList.add('open');
}

function ggHaversine(lat1, lng1, lat2, lng2) {
  var R = 6371, rad = Math.PI / 180;
  var dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
  var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(a));
}

function ggCloseSheet() {
  document.getElementById('sheet-scrim').classList.remove('open');
  document.getElementById('book-sheet').classList.remove('open');
}

function ggConfirmBooking() {
  var B = window.GG_BOOKING;
  var addr = document.getElementById('booking-address').value.trim();
  if (!addr) { ggToast('Enter an address first'); return; }
  var lat = document.getElementById('booking-lat').value;
  var lng = document.getElementById('booking-lng').value;
  if (!lat || !lng) { ggToast('Pick your location — press 📍 or choose an address'); return; }
  var body = new URLSearchParams({
    csrf: B.csrf,
    provider_id: B.providerId,
    service_id: B.selectedService,
    date: B.selectedDate,
    time: B.selectedTime,
    address: addr,
    lat: lat,
    lng: lng,
    notes: document.getElementById('booking-notes').value,
    idem: 'web-' + Math.random().toString(36).slice(2) + Date.now()
  });
  B.selectedAddons.forEach(function (a) { body.append('addons', a); });

  var btn = document.getElementById('confirm-booking');
  btn.disabled = true;
  btn.textContent = 'Processing…';
  fetch('/app/bookings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString()
  }).then(function (res) {
    if (res.redirected) { window.location.href = res.url; return; }
    return res.text().then(function (t) { ggToast(t || 'Booking failed', 4000); btn.disabled = false; btn.textContent = 'Confirm & pay deposit'; });
  }).catch(function () {
    ggToast('Network error — try again', 4000);
    btn.disabled = false;
    btn.textContent = 'Confirm & pay deposit';
  });
}
