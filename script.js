const DEFAULT_CITY = "Kuala Lumpur";

// WMO weather code -> [description, icon key]
const WMO = {
  0: ["Clear sky", "clear"],
  1: ["Mainly clear", "clear"],
  2: ["Partly cloudy", "partly"],
  3: ["Overcast", "cloudy"],
  45: ["Fog", "fog"],
  48: ["Fog", "fog"],
  51: ["Light drizzle", "drizzle"],
  53: ["Drizzle", "drizzle"],
  55: ["Heavy drizzle", "drizzle"],
  56: ["Freezing drizzle", "rain"],
  57: ["Freezing drizzle", "rain"],
  61: ["Light rain", "drizzle"],
  63: ["Rain", "rain"],
  65: ["Heavy rain", "rain"],
  66: ["Freezing rain", "rain"],
  67: ["Freezing rain", "rain"],
  71: ["Light snow", "cloudy"],
  73: ["Snow", "cloudy"],
  75: ["Heavy snow", "cloudy"],
  77: ["Snow grains", "cloudy"],
  80: ["Light showers", "drizzle"],
  81: ["Showers", "rain"],
  82: ["Heavy showers", "rain"],
  85: ["Snow showers", "cloudy"],
  86: ["Heavy snow showers", "cloudy"],
  95: ["Thunderstorm", "storm"],
  96: ["Thunderstorm with hail", "storm"],
  99: ["Thunderstorm with hail", "storm"],
};

// Icon key -> image file for day and night
const ICON_FILES = {
  clear:   { day: "sun.png",            night: "moon.png" },
  partly:  { day: "windy-sunny.png",    night: "windy-night.png" },
  cloudy:  { day: "cloudy.png",         night: "cloudy.png" },
  fog:     { day: "windy-cloud.png",    night: "windy-cloud.png" },
  drizzle: { day: "light-rain-day.png", night: "rainy-night.png" },
  rain:    { day: "rain.png",           night: "rain.png" },
  storm:   { day: "thunderstorm.png",   night: "thunderstorm.png" },
};

const $ = (id) => document.getElementById(id);
const state = { tab: "week", place: null, w: null, aq: null, hourIdx: 0 };

// ---------- Helpers ----------

const describe = (code) => WMO[code] ?? ["Unknown", "cloudy"];
const hourOf = (iso) => iso.slice(11, 16);

const iconSrc = (code, isDay = 1) => {
  const [, key] = describe(code);
  return `images/${ICON_FILES[key][isDay ? "day" : "night"]}`;
};

const iconImg = (code, isDay = 1, cls = "") =>
  `<img src="${iconSrc(code, isDay)}" alt="" class="${cls}">`;

const weekday = (dateStr, style = "long") =>
  new Date(dateStr + "T12:00:00").toLocaleDateString("en-US", { weekday: style });

const time12 = (iso) => {
  const [h, m] = hourOf(iso).split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
};

const setText = (id, text) => {
  $(id).textContent = text;
};

function showError(message) {
  const el = $("error");
  el.textContent = message;
  el.hidden = !message;
}

function setLoading(on) {
  document.body.classList.toggle("loading", on);
}

// ---------- API (Open-Meteo, no key required) ----------

async function getJSON(url) {
  const res = await fetch(url);
  const data = await res.json();
  if (!res.ok || data.error) {
    throw new Error(data.reason || "Request failed");
  }
  return data;
}

async function loadCity(query) {
  showError("");
  setLoading(true);

  try {
    // 1. Find coordinates of the city
    const geoUrl =
      "https://geocoding-api.open-meteo.com/v1/search?" +
      new URLSearchParams({ name: query, count: 1, language: "en", format: "json" });
    const geo = await getJSON(geoUrl);
    if (!geo.results?.length) {
      throw new Error(`City "${query}" not found`);
    }
    const place = geo.results[0];

    // 2. Weather forecast and 3. air quality for those coordinates
    const forecastUrl =
      "https://api.open-meteo.com/v1/forecast?" +
      new URLSearchParams({
        latitude: place.latitude,
        longitude: place.longitude,
        current: "temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m,surface_pressure,is_day",
        hourly: "temperature_2m,weather_code,precipitation_probability,uv_index,is_day",
        daily: "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset",
        forecast_days: 7,
        wind_speed_unit: "kmh",
        timezone: "auto",
      });

    const airUrl =
      "https://air-quality-api.open-meteo.com/v1/air-quality?" +
      new URLSearchParams({
        latitude: place.latitude,
        longitude: place.longitude,
        current: "us_aqi",
        timezone: "auto",
      });

    const [w, aq] = await Promise.all([getJSON(forecastUrl), getJSON(airUrl)]);

    Object.assign(state, { place, w, aq });
    render();
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

// ---------- Rendering ----------

function render() {
  const { place, w } = state;
  const cur = w.current;

  // Find the index of the current hour in the hourly arrays
  const currentHour = cur.time.slice(0, 13);
  state.hourIdx = Math.max(0, w.hourly.time.findIndex((t) => t.startsWith(currentHour)));

  // Left panel
  const [desc] = describe(cur.weather_code);
  $("current-icon").innerHTML = iconImg(cur.weather_code, cur.is_day, "current-img");
  $("current-temp").innerHTML = `${Math.round(cur.temperature_2m)}°<span>C</span>`;
  setText("city", place.name);
  setText("day", weekday(w.daily.time[0]));
  setText("condition", desc);
  setText("min-temp", `Min Temperature – ${Math.round(w.daily.temperature_2m_min[0])}°C`);
  setText("max-temp", `Max Temperature – ${Math.round(w.daily.temperature_2m_max[0])}°C`);
  setText("humidity", `${cur.relative_humidity_2m}%`);
  setText("wind", `${Math.round(cur.wind_speed_10m)} km/h`);

  // Right panel
  renderForecast();
  renderOverview();
  renderChart();
  setText("sunrise", time12(w.daily.sunrise[0]));
  setText("sunset", time12(w.daily.sunset[0]));
}

function renderForecast() {
  const { w, hourIdx, tab } = state;
  if (!w) return;

  document
    .querySelectorAll(".tab")
    .forEach((btn) => btn.classList.toggle("active", btn.dataset.tab === tab));

  let items;
  if (tab === "week") {
    items = w.daily.time.map((date, i) => ({
      label: weekday(date, "short"),
      icon: iconImg(w.daily.weather_code[i], 1),
      temp: w.daily.temperature_2m_max[i],
    }));
  } else {
    // "Today" tab: every 3 hours starting from the current hour
    items = [0, 3, 6, 9, 12, 15, 18].map((step) => {
      const i = hourIdx + step;
      return {
        label: hourOf(w.hourly.time[i]),
        icon: iconImg(w.hourly.weather_code[i], w.hourly.is_day[i]),
        temp: w.hourly.temperature_2m[i],
      };
    });
  }

  $("forecast").innerHTML = items
    .map(
      ({ label, icon, temp }) => `
      <div class="day">
        <div class="day-label">${label}</div>
        <div class="day-icon">${icon}</div>
        <div class="day-temp">${Math.round(temp)}°</div>
      </div>`
    )
    .join("");
}

function setCard(name, value, status, cls) {
  setText(`${name}-value`, value);
  const el = $(`${name}-status`);
  el.textContent = status;
  el.className = `card-status ${cls}`;
}

function renderOverview() {
  const { w, aq, hourIdx } = state;
  const cur = w.current;

  // Air quality (US AQI scale)
  const aqi = aq.current.us_aqi;
  if (aqi == null) {
    setCard("aqi", "--", "No data", "");
  } else {
    const [status, cls] =
      aqi <= 50 ? ["Good", "good"] :
      aqi <= 100 ? ["Moderate", "moderate"] :
      aqi <= 150 ? ["Unhealthy for sensitive groups", "bad"] :
      ["Unhealthy", "bad"];
    setCard("aqi", Math.round(aqi), status, cls);
  }

  // UV index (current hour)
  const uv = w.hourly.uv_index[hourIdx];
  const [uvStatus, uvCls] =
    uv < 3 ? ["Low", "low"] :
    uv < 6 ? ["Moderate", "moderate"] :
    uv < 8 ? ["High", "bad"] :
    uv < 11 ? ["Very High", "bad"] :
    ["Extreme", "bad"];
  setCard("uv", Math.round(uv), uvStatus, uvCls);

  // Surface pressure in hPa
  const pressure = Math.round(cur.surface_pressure);
  const [pStatus, pCls] =
    pressure < 1000 ? ["Low", "low"] :
    pressure > 1025 ? ["High", "moderate"] :
    ["Normal", "good"];
  setCard("pressure", pressure, pStatus, pCls);
}

function renderChart() {
  const { w, hourIdx } = state;
  const times = w.hourly.time.slice(hourIdx, hourIdx + 24);
  const values = w.hourly.precipitation_probability
    .slice(hourIdx, hourIdx + 24)
    .map((v) => v ?? 0);

  const W = 400, H = 150, L = 34, R = 8, T = 10, B = 22;
  const x = (i) => L + (i / (values.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - v / 100) * (H - T - B);

  let svg = "";

  // Grid lines and Y labels
  for (const v of [0, 50, 100]) {
    svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#3a3a40"/>`;
    svg += `<text x="0" y="${y(v) + 4}" fill="#8a8a90" font-size="10">${v}%</text>`;
  }

  // Probability line
  const points = values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  svg += `<polyline points="${points}" fill="none" stroke="#cfcfd4" stroke-width="2"/>`;

  // X labels every 6 hours
  for (let i = 0; i < values.length; i += 6) {
    svg += `<text x="${x(i)}" y="${H - 4}" fill="#8a8a90" font-size="10" text-anchor="middle">${hourOf(times[i])}</text>`;
  }

  $("chart").innerHTML = svg;
}

// ---------- Events ----------

document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.tab = btn.dataset.tab;
    renderForecast();
  });
});

$("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const query = $("search-input").value.trim();
  if (query) loadCity(query);
});

// Start with the default city
loadCity(DEFAULT_CITY);
