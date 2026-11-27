/* 智慧温室仪表盘：MQTT 订阅 + 本地演示模式 + Canvas 图表 */
(function () {
  "use strict";

  var $ = function (id) { return document.getElementById(id); };

  var cfg = { temp_high: 30, humi_low: 40, light_low: 200, smoke_high: 300 };

  var state = {
    temp: 25, humi: 55, light: 350, soil: 45, co2: 600, smoke: 10,
    fan: false, humidifier: false, lamp: false, buzzer: false,
    auto: true, connected: false, demo: false
  };

  var history = [];        // { temp, humi }
  var alarms = [];
  var stats = { tMin: 999, tMax: -999, hMin: 999, hMax: -999, count: 0 };

  var client = null;
  var demoTimer = null;
  var demoEnv = { temp: 25, humi: 55, light: 350, soil: 45, co2: 600, smoke: 10 };
  var lastAlarm = false;

  function fmt(v, d) { return Number(v).toFixed(d === undefined ? 1 : d); }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  /* ---------------- 连接状态 ---------------- */
  function setConn(ok, text) {
    $("dot").className = ok ? "ok" : "";
    $("connText").textContent = text;
    state.connected = ok;
  }

  /* ---------------- MQTT ---------------- */
  function connectMqtt() {
    if (typeof mqtt === "undefined") { startDemo("MQTT 库未加载"); return; }
    var host = location.hostname || "127.0.0.1";
    client = mqtt.connect("ws://" + host + ":9001", {
      clientId: "dashboard-" + Math.random().toString(16).slice(2),
      reconnectPeriod: 3000,
      connectTimeout: 4000
    });

    client.on("connect", function () {
      setConn(true, "已连接 Broker");
      client.subscribe("greenhouse/+/telemetry");
      client.subscribe("greenhouse/+/state");
      client.subscribe("greenhouse/alarm");
    });
    client.on("reconnect", function () { setConn(false, "重连中…"); });
    client.on("close", function () { setConn(false, "连接断开"); });
    client.on("message", onMessage);

    setTimeout(function () {
      if (!state.connected && !state.demo) startDemo("未连接 Broker");
    }, 6000);
  }

  function onMessage(topic, buf) {
    var text = buf.toString();
    if (topic.slice(-10) === "/telemetry") {
      applyData(JSON.parse(text));
    } else if (topic.slice(-6) === "/state") {
      Object.assign(state, JSON.parse(text));
      render();
    } else if (topic === "greenhouse/alarm") {
      addAlarm(JSON.parse(text));
    }
  }

  function publish(cmd, payload) {
    if (client && state.connected) client.publish("greenhouse/cmd/" + cmd, payload);
  }

  /* ---------------- 数据 ---------------- */
  function applyData(d) {
    state.temp = d.temp; state.humi = d.humi; state.light = d.light;
    state.soil = d.soil; state.co2 = d.co2; state.smoke = d.smoke;
    pushHistory();
    render();
  }

  function pushHistory() {
    history.push({ temp: state.temp, humi: state.humi });
    if (history.length > 90) history.shift();

    stats.count++;
    stats.tMin = Math.min(stats.tMin, state.temp);
    stats.tMax = Math.max(stats.tMax, state.temp);
    stats.hMin = Math.min(stats.hMin, state.humi);
    stats.hMax = Math.max(stats.hMax, state.humi);
  }

  function addAlarm(a) {
    alarms.unshift({ time: new Date().toLocaleTimeString(), msg: a.msg || String(a), level: a.level || "danger" });
    if (alarms.length > 20) alarms.pop();
    renderAlarms();
  }

  /* ---------------- 渲染 ---------------- */
  function render() {
    $("pTemp").textContent = fmt(state.temp);
    $("pHumi").textContent = fmt(state.humi);
    $("pLight").textContent = fmt(state.light, 0);
    $("pSoil").textContent = fmt(state.soil, 0);
    $("pCo2").textContent = fmt(state.co2, 0);

    $("gTemp").textContent = fmt(state.temp);
    $("gHumi").textContent = fmt(state.humi);

    var gT = document.querySelector(".gauge.t");
    var gH = document.querySelector(".gauge.h");
    gT.style.setProperty("--p", clamp(state.temp / 40 * 100, 0, 100));
    gH.style.setProperty("--p", clamp(state.humi, 0, 100));

    $("bLight").style.width = clamp(state.light / 1000 * 100, 0, 100) + "%";
    $("bSoil").style.width = clamp(state.soil, 0, 100) + "%";
    $("bCo2").style.width = clamp(state.co2 / 2000 * 100, 0, 100) + "%";
    $("vLight").textContent = fmt(state.light, 0) + " lx";
    $("vSoil").textContent = fmt(state.soil, 0) + " %";
    $("vCo2").textContent = fmt(state.co2, 0) + " ppm";

    ["fan", "humidifier", "lamp", "buzzer"].forEach(function (k) {
      var el = $(k);
      if (el) el.className = "cell actuator" + (state[k] ? " on" : "");
    });

    $("swFan").checked = state.fan;
    $("swHumidifier").checked = state.humidifier;
    $("swLamp").checked = state.lamp;
    $("swBuzzer").checked = state.buzzer;

    $("modeText").textContent = state.auto ? "自动模式" : "手动模式";
    $("modeBtn").textContent = state.auto ? "切换为手动" : "切换为自动";

    $("stTemp").textContent = stats.count ? fmt(stats.tMin) + " ~ " + fmt(stats.tMax) + " ℃" : "--";
    $("stHumi").textContent = stats.count ? fmt(stats.hMin) + " ~ " + fmt(stats.hMax) + " %" : "--";
    $("stCount").textContent = stats.count;

    $("clock").textContent = new Date().toLocaleTimeString();
    drawChart();
  }

  function renderAlarms() {
    var ul = $("alarmList");
    $("alarmCount").textContent = alarms.length;
    if (!alarms.length) {
      ul.innerHTML = '<li class="empty">暂无报警</li>';
      return;
    }
    ul.innerHTML = alarms.map(function (a) {
      return '<li><b>' + a.time + '</b>　' + a.msg + '</li>';
    }).join("");
  }

  /* ---------------- 图表 ---------------- */
  function drawChart() {
    var cv = $("chart");
    var dpr = window.devicePixelRatio || 1;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (cv.width !== Math.round(w * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
    }
    var ctx = cv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var padL = 36, padR = 12, padT = 14, padB = 22;
    var iw = w - padL - padR, ih = h - padT - padB;

    ctx.strokeStyle = "rgba(139,163,199,.18)";
    ctx.fillStyle = "#8ba3c7";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "right";
    for (var v = 0; v <= 100; v += 25) {
      var y = padT + ih - (v / 100) * ih;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + iw, y);
      ctx.stroke();
      ctx.fillText(v, padL - 6, y + 4);
    }

    if (history.length < 2) {
      ctx.fillStyle = "#8ba3c7";
      ctx.textAlign = "center";
      ctx.fillText("等待数据…", padL + iw / 2, padT + ih / 2);
      return;
    }

    function line(key, color) {
      ctx.beginPath();
      for (var i = 0; i < history.length; i++) {
        var x = padL + (i / (history.length - 1)) * iw;
        var y = padT + ih - (clamp(history[i][key], 0, 100) / 100) * ih;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    line("temp", "#fb923c");
    line("humi", "#38bdf8");
  }

  /* ---------------- 演示模式 ---------------- */
  function startDemo(reason) {
    if (state.demo) return;
    state.demo = true;
    if (client) { try { client.end(true); } catch (e) {} client = null; }
    setConn(false, "演示模式（本地模拟数据）");
    addAlarm({ msg: reason + "，已启用本地演示数据", level: "warn" });
    demoTimer = setInterval(demoTick, 2000);
  }

  function demoTick() {
    demoEnv.temp += (Math.random() - 0.5) * 0.6;
    demoEnv.humi += (Math.random() - 0.5) * 1.2;
    demoEnv.light += (Math.random() - 0.5) * 40;
    demoEnv.soil += (Math.random() - 0.5) * 1;
    demoEnv.co2 += (Math.random() - 0.5) * 30;
    if (Math.random() < 0.03) demoEnv.smoke = 320 + Math.random() * 160;
    else demoEnv.smoke += (Math.random() - 0.5) * 10;

    if (state.fan) demoEnv.temp -= 0.5;
    if (state.humidifier) demoEnv.humi += 0.8;
    if (state.lamp) demoEnv.light += 60;

    demoEnv.temp = clamp(demoEnv.temp, 15, 40);
    demoEnv.humi = clamp(demoEnv.humi, 20, 85);
    demoEnv.light = clamp(demoEnv.light, 50, 1000);
    demoEnv.soil = clamp(demoEnv.soil, 10, 90);
    demoEnv.co2 = clamp(demoEnv.co2, 350, 1500);
    demoEnv.smoke = clamp(demoEnv.smoke, 0, 600);

    if (state.auto) {
      state.fan = demoEnv.temp > cfg.temp_high;
      state.humidifier = demoEnv.humi < cfg.humi_low;
      state.lamp = demoEnv.light < cfg.light_low;
      state.buzzer = demoEnv.smoke > cfg.smoke_high;
    }

    var over = demoEnv.smoke > cfg.smoke_high;
    if (over && !lastAlarm) {
      addAlarm({ msg: "烟雾浓度 " + demoEnv.smoke.toFixed(0) + " ppm，超过阈值 " + cfg.smoke_high + " ppm" });
    }
    lastAlarm = over;

    applyData({
      temp: demoEnv.temp, humi: demoEnv.humi, light: demoEnv.light,
      soil: demoEnv.soil, co2: demoEnv.co2, smoke: demoEnv.smoke
    });
  }

  /* ---------------- 交互 ---------------- */
  function bindEvents() {
    $("swFan").addEventListener("change", function () { toggleActuator("fan", this.checked); });
    $("swHumidifier").addEventListener("change", function () { toggleActuator("humidifier", this.checked); });
    $("swLamp").addEventListener("change", function () { toggleActuator("lamp", this.checked); });
    $("swBuzzer").addEventListener("change", function () { toggleActuator("buzzer", this.checked); });

    $("modeBtn").addEventListener("click", function () {
      state.auto = !state.auto;
      publish("mode", state.auto ? "auto" : "manual");
      render();
    });

    $("applyTh").addEventListener("click", function () {
      cfg.temp_high = Number($("thTemp").value);
      cfg.humi_low = Number($("thHumi").value);
      cfg.light_low = Number($("thLight").value);
      cfg.smoke_high = Number($("thSmoke").value);
      publish("config", JSON.stringify(cfg));
      addAlarm({ msg: "阈值已更新：温度>" + cfg.temp_high + "℃，湿度<" + cfg.humi_low + "%，光照<" + cfg.light_low + "lx", level: "info" });
    });

    $("demoBtn").addEventListener("click", function () { startDemo("手动开启演示模式"); });

    window.addEventListener("resize", drawChart);
  }

  function toggleActuator(name, on) {
    state[name] = on;
    if (!state.demo) publish(name, on ? "ON" : "OFF");
    render();
  }

  /* ---------------- 启动 ---------------- */
  window.addEventListener("DOMContentLoaded", function () {
    bindEvents();
    render();
    connectMqtt();
    setInterval(function () { $("clock").textContent = new Date().toLocaleTimeString(); }, 1000);
  });
})();
