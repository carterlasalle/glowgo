/* Hand-rolled SVG charts — no chart library (house style). */
function ggRenderBarChart(el) {
  if (!el || !el.dataset.chart) return;
  var data = JSON.parse(el.dataset.chart);
  if (!data.length) return;
  var W = 560, H = 180, pad = 24;
  var max = Math.max.apply(null, data.map(function (d) { return d.count; })) || 1;
  var bw = (W - pad * 2) / data.length;
  var svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" style="display:block" role="img">';
  // gridlines
  for (var g = 0; g <= 4; g++) {
    var y = pad + (H - pad * 2) * g / 4;
    svg += '<line x1="' + pad + '" y1="' + y + '" x2="' + (W - pad) + '" y2="' + y + '" stroke="#E8DCC8" stroke-width="1"/>';
  }
  data.forEach(function (d, i) {
    var h = (H - pad * 2) * d.count / max;
    var x = pad + i * bw + bw * 0.18;
    var y = H - pad - h;
    var grad = 'ggbar' + (i % 2);
    svg += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw * 0.64).toFixed(1) + '" height="' + Math.max(h, 1).toFixed(1) + '" rx="4" fill="url(#' + grad + ')">';
    svg += '<title>' + d.day + ': ' + d.count + ' booking' + (d.count === 1 ? '' : 's') + '</title></rect>';
    if (i % 3 === 0) {
      var lbl = d.day.slice(5);
      svg += '<text x="' + (x + bw * 0.3) + '" y="' + (H - pad + 14) + '" font-size="9" fill="#A8977F" text-anchor="middle">' + lbl + '</text>';
    }
  });
  svg += '<defs>';
  svg += '<linearGradient id="ggbar0" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#FF6B4A"/><stop offset="100%" stop-color="#F2A33C"/></linearGradient>';
  svg += '<linearGradient id="ggbar1" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#F2A33C"/><stop offset="100%" stop-color="#D97E1F"/></linearGradient>';
  svg += '</defs></svg>';
  el.innerHTML = svg;
}
