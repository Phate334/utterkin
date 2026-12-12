import { face, hue } from "./portraits.js";
const $ = (selector) => document.querySelector(selector);
const app = $("#app");
const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const pad = (n) => String(n).padStart(2, "0");
let catalog,
  model,
  mode,
  selected = [],
  focus = 1,
  key = sessionStorage.getItem("battle"),
  battle,
  pending = false;
const monster = (id) => catalog.find((m) => m.id === id);
async function api(url, data) {
  const response = await fetch(
    url,
    data
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        }
      : {},
  );
  const value = await response.json();
  if (!response.ok)
    throw new Error(
      typeof value.detail === "string" ? value.detail : "請檢查輸入內容",
    );
  return value;
}
function frame(content) {
  app.innerHTML = `<header><strong><i>◈</i> UTTERKIN</strong><small>TACTICAL LEAGUE &nbsp; / &nbsp; 01</small><span>${battle ? (mode === "ai" ? "INKLING 2 MINI" : "練習模式") : "小隊編成"}</span></header><main>${content}<p role="alert"></p></main>`;
}
function portrait(id) {
  return `<div class="portrait" style="--ink:${hue(id)}">${face(id)}</div>`;
}
function picker() {
  const m = monster(focus);
  frame(`<div class="title"><div><small>01 &nbsp; / &nbsp; SQUAD SELECT</small><h1>組建你的小隊</h1>依序選擇三隻怪獸，第一隻將率先出戰。</div><button id="mix">⤨　隨機組隊</button></div>
<div class="layout"><section><div class="grid">${catalog
    .map((u) => {
      const n = selected.indexOf(u.id);
      return `<button data-id="${u.id}" aria-pressed="${n >= 0}" class="card ${focus === u.id ? "focus" : ""}"><small>${n >= 0 ? "◆ " + pad(n + 1) : "#" + pad(u.id)}</small>${portrait(u.id)}<b>${u.name}</b><span>${u.attributes.join(" / ")}</span></button>`;
    })
    .join("")}</div></section>
<aside><small>UNIT FILE　 /　${pad(m.id)}</small><h2>${m.name}</h2><em>${m.team_role.join(" · ")}　 弱點 ${m.weaknesses.join(" / ")}</em><p>${m.description}</p>
${m.skills.map((s) => `<details><summary>${s.name}<span>${s.attribute} · ${s.type}</span></summary><p>${s.description}</p></details>`).join("")}
<div class="slots">${[0, 1, 2].map((i) => `<button data-slot="${i}" ${selected[i] ? "" : "disabled"}>${selected[i] ? monster(selected[i]).name + " ×" : "＋ " + pad(i + 1)}</button>`).join("")}</div>
<select aria-label="對戰模式"><option value="practice">練習模式 · 本機規則</option>${model ? '<option value="ai">AI 對戰 · Inkling 2 Mini</option>' : ""}</select>
<button class="cta" id="go" ${selected.length === 3 ? "" : "disabled"}>進入戰場　${selected.length} / 3　→</button></aside></div>`);
  $("select").value = mode;
  $("select").onchange = (e) => (mode = e.target.value);
}
function status(u) {
  return [
    u.covered && "掩護",
    u.prediction && "預判「" + u.prediction + "」",
    u.guard && "防守",
    u.boost && "強化",
    u.slowed && "受控",
    u.mark && "標記",
    u.rot && "腐蝕 ×" + u.rot,
  ]
    .filter(Boolean)
    .join(" · ");
}
function squad(side) {
  const team = battle[side],
    a = team.find((u) => u.hp) || team.at(-1),
    m = monster(a.id);
  return `<section class="unit"><small>${side === "player" ? "我方　 /　 YOU" : "對手　 /　 RIVAL"} ${!battle.winner && side === battle.initiative ? "◆ 先手" : ""}</small>
${portrait(m.id)}<h2>${m.name} <em>${m.attributes.join(" · ")}</em></h2>
<div class="hp"><div style="width:${a.hp}%"></div></div><b>${a.hp} HP</b>　弱點 ${m.weaknesses.join(" / ")}
<p>${esc(a.position)} · ${a.ready ? "機變可用" : "機變回復中"}<br>${a.last_element ? "上次源質「" + a.last_element + "」" : ""} ${status(a)}</p>
<details><summary>查看技能與冷卻</summary>${m.skills.map((s, i) => `<p><b>${s.name} · ${s.attribute}　${a.cooldowns[i] ? "冷卻 " + a.cooldowns[i] : "可用"}</b><br>${s.description}</p>`).join("")}</details>
<footer>${team.map((u) => `<span class="${u.hp ? "" : "out"}">${monster(u.id).name} ${u.hp} ${u.hp && u !== a ? status(u) : ""}</span>`).join("")}</footer></section>`;
}
function arena() {
  const a = battle.player.find((u) => u.hp);
  const end = battle.winner;
  const moves = end
    ? []
    : [
        ...monster(a.id).skills,

        { name: "防守", description: "下次受到攻擊時減傷 60%" },
        { name: "移動", description: "繞到側翼，下次攻擊強化 50%" },
        {
          name: "換手",
          description: "消耗本次行動，下一位存活隊友上場。狀態與冷卻保留。",
        },
      ];
  const unavailable = (i) =>
    i === 6 ? battle.player.filter((u) => u.hp).length < 2 : !!a.cooldowns[i];
  frame(`<div class="title"><div><small>高架站台　 /　 ROUND ${pad(battle.turn - (end ? 1 : 0))}</small><h2>${end ? (end === "player" ? "小隊勝利" : "小隊落敗") : esc(battle.terrain)}</h2></div><button id="exit">重新組隊</button></div>
<div class="layout"><section><div class="field">${squad("player")}${squad("opponent")}</div>
${
  end
    ? '<button class="cta" id="go">同隊再戰　→</button>'
    : `<form><label for="cmd">你想怎麼打？</label><p>${mode === "practice" ? "練習模式辨識招式與手法關鍵字，未指定招式就自動選招。" : "描述目標、地形或對手的習慣。每次可用一招，搭配一種手法。"}</p>
<div class="send"><textarea rows="2" id="cmd" required maxlength="200" placeholder="${a.ready && battle.field.crates ? "例如：躲到貨櫃後，趁牠繞路時出手" : "例如：挑對方的弱點攻擊，保留防守技能"}"></textarea><button class="cta">送出　↗</button></div>
<details class="stunts"><summary>可用手法 · ${Object.keys(battle.tactics).join(" / ")}</summary>${Object.entries(
        battle.tactics,
      )
        .map(([k, v]) => `<p><b>${k}</b>　${v}</p>`)
        .join("")}<p>特殊手法消耗機變，下次採用常規行動即可回復。</p></details>
<div class="moves">${moves.map((s, i) => `<button type="button" data-move="${i}" title="${s.description}" ${unavailable(i) ? "disabled" : ""}>${s.name}${i < 4 ? `<br><small>${a.cooldowns[i] ? "冷卻 " + a.cooldowns[i] : s.attribute + " · " + s.base_power}</small>` : ""}</button>`).join("")}</div>
<p id="hint">可選填技能。冷卻按自身行動計算。</p>
</form>`
}</section>
<aside><small>COMBAT LOG　 /　 戰況</small>${
    battle.history.length
      ? [...battle.history]
          .reverse()
          .map(
            (e) =>
              `<article><em>${e.side === "player" ? "我方" : "對手"} · ${monster(e.actor).name}${e.counter ? " · 奇招反制" : ""}</em><h3>${e.move}</h3>${esc(e.result)}<p>${esc(e.intent === e.move ? "" : e.intent)}「${esc(e.reaction)}」</p></article>`,
          )
          .join("")
      : "<p>等待第一道指令。</p>"
  }</aside></div>`);
  if (!end) {
    document.querySelectorAll("[data-move]").forEach(
      (btn) =>
        (btn.onclick = () => {
          const s = moves[btn.dataset.move];
          $("#hint").textContent = s.description;
          const cmd = $("#cmd");
          const draft = cmd.value.replace(/【[^】]+】$/u, "").trimEnd();
          const combined = draft + "【" + s.name + "】";
          if (combined.length > 200) {
            $("#hint").textContent = "指令超過 200 字，請先縮短再加入技能。";
            return;
          }
          cmd.value = combined;
          $("#cmd").focus();
        }),
    );
    $("#cmd").onkeydown = (e) => {
      if (
        e.key === "Enter" &&
        !e.shiftKey &&
        !e.isComposing &&
        e.keyCode !== 229
      ) {
        e.preventDefault();
        $("form").requestSubmit();
      }
    };
    $("form").onsubmit = (e) => {
      e.preventDefault();
      const command = $("#cmd").value.trim();
      if (command)
        run(async () => {
          battle = await api("/api/battles/" + key + "/turn", {
            turn: battle.turn,
            command,
          });
          arena();
          $("#cmd")?.focus();
        });
    };
  }
}
async function run(task) {
  if (pending) return;
  pending = true;
  const button = $("#go") || $(".send button"),
    label = button.textContent;
  button.textContent = "處理中…";
  $("main").inert = true;
  $("[role=alert]").textContent = "";
  try {
    await task();
  } catch (e) {
    $("[role=alert]").textContent = e.message;
    button.textContent = label;
  } finally {
    pending = false;
    $("main").inert = false;
  }
}
app.onclick = (e) => {
  const btn = e.target.closest("button");
  if (!btn || pending) return;
  if (btn.dataset.id) {
    focus = Number(btn.dataset.id);
    if (selected.includes(focus))
      selected = selected.filter((x) => x !== focus);
    else if (selected.length < 3) selected.push(focus);
    picker();
    $(`[data-id="${focus}"]`).focus({ preventScroll: true });
  }
  if (btn.dataset.slot) {
    selected.splice(Number(btn.dataset.slot), 1);
    picker();
  }
  if (btn.id === "mix") {
    const pool = catalog.map((m) => m.id);
    selected = Array.from(
      { length: 3 },
      () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0],
    );
    focus = selected[0];
    picker();
  }
  if (btn.id === "go")
    run(async () => {
      const game = await api("/api/battles", { team: selected, mode });
      key = game.id;
      sessionStorage.setItem("battle", key);
      battle = game.battle;
      arena();
      window.scrollTo(0, 0);
    });
  if (btn.id === "exit" && (battle.winner || confirm("離開目前的對戰？"))) {
    sessionStorage.removeItem("battle");
    battle = null;
    picker();
  }
};
try {
  catalog = (await api("/static/monsters.json")).monsters;
  model = (await api("/api/options")).model;
  mode = model ? "ai" : "practice";
  if (key) {
    try {
      battle = await api("/api/battles/" + key);
      selected = battle.lineup;
      mode = battle.mode;
      arena();
    } catch (e) {
      picker();
      $("[role=alert]").textContent = e.message;
    }
  } else picker();
} catch {
  app.textContent = "無法載入戰場，請重新整理。";
}
