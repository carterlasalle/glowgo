/* Glow dial: skin-tone radial picker (the signature element) */
var GG_SKIN = ['#F6E7D3', '#EBCBA8', '#DCA87F', '#C98B5F', '#B06F45', '#8F5636', '#6F4227', '#5A3420', '#4A2A1A', '#3C2114'];
var GG_SKIN_NAMES = ['Porcelain', 'Fair', 'Light', 'Light-Medium', 'Medium', 'Tan', 'Deep Tan', 'Rich', 'Deep', 'Espresso'];

function ggInitDial(initial) {
  var dial = document.getElementById('glow-dial');
  var knob = document.getElementById('dial-knob');
  var input = document.getElementById('skin_tone');
  var label = document.getElementById('dial-label');
  if (!dial) return;
  var idx = parseInt(initial, 10);
  if (isNaN(idx) || idx < 1 || idx > 10) idx = 3;

  function setIdx(i) {
    idx = Math.max(1, Math.min(10, i));
    var ang = (idx - 1) * 36;
    knob.style.transform = 'translate(-50%,-50%) rotate(' + ang + 'deg) translateY(-62px) rotate(' + (-ang) + 'deg)';
    dial.style.background = GG_SKIN[idx - 1];
    input.value = String(idx);
    label.textContent = GG_SKIN_NAMES[idx - 1];
  }

  function fromEvent(ev) {
    var rect = dial.getBoundingClientRect();
    var cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    var ang = Math.atan2(ev.clientY - cy, ev.clientX - cx) * 180 / Math.PI;
    if (ang < 0) ang += 360;
    return Math.round(ang / 36) + 1;
  }

  dial.addEventListener('click', function (ev) { setIdx(fromEvent(ev)); });
  dial.addEventListener('mousemove', function (ev) { if (ev.buttons) setIdx(fromEvent(ev)); });
  dial.addEventListener('touchmove', function (ev) {
    ev.preventDefault();
    setIdx(fromEvent(ev.touches[0]));
  }, { passive: false });
  setIdx(idx);
}
