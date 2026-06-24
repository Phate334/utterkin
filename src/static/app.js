const app = document.querySelector("#app");
const colors = ["#e85d3f", "#3d8fd9", "#8f7a54", "#61a86f", "#d7b64a", "#7c6fd6"];
const zoneLabels = {
  backline: "後方",
  center: "中央區",
  entry_edge: "入場邊線",
  flank: "側翼",
  frontline: "前線",
};
const distanceLabels = { close: "近距離", far: "遠距離", medium: "中距離" };
const coverLabels = { full: "完整掩護", none: "未進入掩護", partial: "部分掩護" };
let monsters = [];
let selected = [];
let battle = null;

window.utterkin = {
  addLog,
  getState: () => ({ monsters, selected, battle }),
  onCommand: null,
  selectMonster: pick,
  startBattle: renderBattle,
  submitCommand,
  updateHealth,
};

fetch("/static/monsters.json")
  .then((response) => response.json())
  .then((data) => {
    monsters = data.monsters;
    renderPicker();
  });

function badges(items) {
  return items.map((item) => `<span class="badge">${item}</span>`).join("");
}

function addLog(side, text) {
  const list = document.querySelector(`[data-log="${side}"]`);
  if (!list) return;
  const item = document.createElement("li");
  item.textContent = text;
  list.append(item);
  item.scrollIntoView({ block: "nearest" });
}

function pick(id) {
  selected = selected.includes(id)
    ? selected.filter((item) => item !== id)
    : selected.length < 3
      ? [...selected, id]
      : selected;
  renderPicker();
}

function renderPicker() {
  app.innerHTML = `
    <main class="screen picker">
      <header class="topbar">
        <div>
          <p class="eyebrow">Utterkin Battle PoC</p>
          <h1>選擇三隻怪獸</h1>
        </div>
        <button class="primary" ${selected.length === 3 ? "" : "disabled"}>開始戰鬥</button>
      </header>
      <section class="monster-grid">
        ${monsters.map((monster, index) => `
          <button class="monster-card ${selected.includes(monster.id) ? "selected" : ""}" data-id="${monster.id}">
            <span class="color-block" style="--monster-color:${colors[index % colors.length]}"></span>
            <span class="card-main">
              <strong>${monster.name}</strong>
              <span>${monster.description}</span>
              <span class="badges">${badges(monster.attributes)}${badges(monster.team_role)}</span>
            </span>
          </button>
        `).join("")}
      </section>
    </main>
  `;

  document.querySelectorAll(".monster-card").forEach((button) => {
    button.addEventListener("click", () => pick(Number(button.dataset.id)));
  });
  document.querySelector(".primary").addEventListener("click", renderBattle);
}

function healthRow(monster, index) {
  return `
    <div class="bench ${index === 0 ? "active" : ""}" data-monster-id="${monster.id}">
      <span>${monster.name}</span>
      <meter min="0" max="100" value="100"></meter>
      <b>100</b>
    </div>
  `;
}

function monsterInfoPanel(monster, team, side, label) {
  return `
    <aside class="summary monster-info" data-active="${side}">
      <p class="eyebrow">${label}</p>
      <h2>${monster.name}</h2>
      <meter min="0" max="100" value="${monster.hp || 100}"></meter>
      <b>${monster.hp || 100} HP</b>
      <div class="info-row"><strong>特性</strong><span class="badges">${badges(monster.attributes)}${badges(monster.team_role)}</span></div>
      <div class="info-row"><strong>弱點</strong><span class="badges weakness-list">${badges(monster.weaknesses)}</span></div>
      <div class="team-list">
        ${team.map(healthRow).join("")}
      </div>
    </aside>
  `;
}

function skillPanel(monster, label) {
  return `
    <aside class="summary skill-panel" data-skill-panel="${monster.id}">
      <p class="eyebrow">${label}</p>
      <h2>${monster.name}</h2>
      <div class="skill-grid">
        ${monster.skills.map(skillArticle).join("")}
      </div>
    </aside>
  `;
}

function renderBattle() {
  if (selected.length !== 3) return false;
  const team = selected.map((id) => monsters.find((monster) => monster.id === id));
  const opponentTeam = shuffled(monsters.filter((monster) => !selected.includes(monster.id))).slice(0, 3);
  const opponent = opponentTeam[0] || monsters[0];
  const player = team[0];
  battle = {
    environmentState: "標準戰場：雙方中距離交戰，尚無明顯地形變化。",
    log: [],
    opponentTeam: opponentTeam.map((monster) => ({ ...monster, hp: 100 })),
    positions: {
      opponent: { zone: "center", distance: "medium", cover: "none", airborne: false },
      player: { zone: "center", distance: "medium", cover: "none", airborne: false },
    },
    playerTeam: team.map((monster) => ({ ...monster, hp: 100 })),
    statuses: { opponent: [], player: [] },
    turn: 1,
  };

  app.innerHTML = `
    <main class="battle">
      <section class="field top-field">
        ${monsterInfoPanel(opponent, opponentTeam, "opponent", "對手")}
        <section class="history-panel opponent-log">
          <header class="log-header">
            <strong>對手戰況</strong>
            <span>命令 / 反應</span>
          </header>
          <p class="status-state" data-status="top">狀態：無</p>
          <div class="log-scroll">
            <ul data-log="opponent">
              <li class="log-entry system">對手派出 ${opponent.name}，生命 100。</li>
              <li class="log-entry system">${opponent.name} 正在觀察我方站位。</li>
            </ul>
          </div>
        </section>
        ${skillPanel(opponent, "對手技能")}
      </section>

      <section class="field-state">
        <b>戰場</b>
        <span data-field-state>${fieldStateText()}</span>
      </section>

      <section class="field bottom-field">
        ${monsterInfoPanel(player, team, "player", "我方")}
        <section class="history-panel player-log">
          <header class="log-header">
            <strong>我方戰況</strong>
            <span>命令 / 反應</span>
          </header>
          <p class="status-state" data-status="bottom">狀態：無</p>
          <div class="log-scroll">
            <ul data-log="player">
              <li class="log-entry system">我方派出 ${player.name}，生命 100。</li>
              <li class="log-entry system">等待指令。</li>
            </ul>
          </div>
          <form class="command-bar">
            <input aria-label="輸入自然語言指令" placeholder="輸入指令，例如：${player.name} 用 ${player.skills[0].name} 逼退對手">
            <div class="skill-menu" hidden></div>
            <button>送出</button>
          </form>
        </section>
        ${skillPanel(player, "可用技能")}
      </section>
    </main>
  `;

  document.querySelector(".command-bar").addEventListener("submit", (event) => {
    event.preventDefault();
    submitCommand(event.currentTarget.querySelector("input").value);
    event.currentTarget.reset();
    closeSkillMenu();
  });
  setupSkillMenu();
}

function shuffled(items) {
  return [...items].sort(() => Math.random() - 0.5);
}

function submitCommand(command) {
  const text = command.trim();
  if (!text) return;
  playTurn(text);
  window.utterkin.onCommand?.(text, battle);
}

async function playTurn(command) {
  const playerBefore = battle.playerTeam[0].hp;
  const opponentBefore = battle.opponentTeam[0].hp;
  const response = await fetch("/api/battle/turn", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      command,
      player_team_ids: battle.playerTeam.map((monster) => monster.id),
      opponent_team_ids: battle.opponentTeam.map((monster) => monster.id),
      battle_log: battle.log.slice(-6),
      battle_state: battleStateSnapshot(),
      environment_state: battle.environmentState,
    }),
  });
  if (!response.ok) {
    addLog("player", "指令解析失敗，請稍後再試。");
    return;
  }
  const result = await response.json();
  const hp = renderTurn(command, result, playerBefore, opponentBefore);
  updateHealth("player", battle.playerTeam[0].id, hp.player);
  updateHealth("opponent", battle.opponentTeam[0].id, hp.opponent);
  applyStateUpdates(result.state_updates);
  replaceFainted("opponent");
  replaceFainted("player");
  rememberTurn(command, result);
  battle.turn += 1;
}

function renderTurn(command, result, playerBefore, opponentBefore) {
  const player = battle.playerTeam[0];
  const opponent = battle.opponentTeam[0];
  const playerEvents = result.events.filter((event) => event.actor === player.name);
  const opponentEvents = result.events.filter((event) => event.actor === opponent.name);
  const nextHp = {
    player: result.player_hp,
    opponent: result.opponent_hp,
  };
  const playerDelta = nextHp.player - playerBefore;
  const opponentDelta = nextHp.opponent - opponentBefore;

  appendTurn("player", "我方命令", command, playerEvents, opponentDelta, opponent);
  appendReaction("opponent", result.reactions?.opponent);
  appendTurn("opponent", "對手命令", result.opponent_command || `${opponent.name} 調整站位`, opponentEvents, playerDelta, player);
  appendReaction("player", result.reactions?.player);
  appendNarration(result.narration);
  updatePositions(result.events);
  return nextHp;
}

function damageFrom(events) {
  return events.reduce((total, event) => total + (event.damage || 0), 0);
}

function healingFor(name, events) {
  return events.reduce((total, event) => total + (event.type === "heal" && event.target === name ? event.amount || 0 : 0), 0);
}

function appendTurn(side, title, command, events, hpDelta, hpTarget, narration = "") {
  const list = document.querySelector(`[data-log="${side}"]`);
  if (!list) return;
  const item = document.createElement("li");
  item.className = `log-entry ${side}`;
  item.innerHTML = `
    <b>${title}</b>
    <span class="command-text">${escapeHtml(command)}</span>
    ${events.map(eventLine).join("")}
    ${hpDelta ? `<span class="hp-change ${hpDelta > 0 ? "heal" : "damage"}">${hpTarget.name} ${hpDelta > 0 ? "+" : ""}${hpDelta} HP</span>` : ""}
    ${narration ? `<span class="reaction-text">${escapeHtml(stripNumbers(narration))}</span>` : ""}
  `;
  list.append(item);
  item.scrollIntoView({ block: "nearest" });
}

function appendReaction(side, narration) {
  if (!narration) return;
  const latest = document.querySelector(`[data-log="${side}"] li:last-child .reaction-text`);
  if (latest?.textContent === stripNumbers(narration)) return;
  const list = document.querySelector(`[data-log="${side}"]`);
  if (!list) return;
  const item = document.createElement("li");
  item.className = `log-entry ${side}`;
  item.innerHTML = `<b>${side === "player" ? "我方受擊反應" : "對手受擊反應"}</b><span class="reaction-text">${escapeHtml(stripNumbers(narration))}</span>`;
  list.append(item);
  item.scrollIntoView({ block: "nearest" });
}

function appendNarration(narration) {
  if (!narration) return;
  const list = document.querySelector('[data-log="player"]');
  if (!list) return;
  const item = document.createElement("li");
  item.className = "log-entry system";
  item.innerHTML = `<b>戰局統整</b><span class="reaction-text">${escapeHtml(narration)}</span>`;
  list.append(item);
  item.scrollIntoView({ block: "nearest" });
}

function eventLine(event) {
  if (event.type === "move") return `<span>調整位置：${escapeHtml(movementText(event.movement))}</span>`;
  if (event.type === "terrain") return `<span>影響場地：${escapeHtml(event.effects?.[0]?.label || event.interaction?.description || "場地變化")}</span>`;
  if (event.type === "act") return `<span>${escapeHtml(event.description || "觀察戰況並調整姿態。")}</span>`;
  if (event.type === "heal") {
    return `<span>${event.actor} 使用 ${skillTag(skillByName(event.skill) || { name: event.skill, description: "" })}<span class="hp-change heal">+${event.amount} HP</span></span>`;
  }
  if (event.type !== "skill") return "";
  const skill = skillByName(event.skill);
  const result = event.hit ? "命中" : "未命中";
  return `<span>${event.actor} 使用 ${skillTag(skill || { name: event.skill, description: "" })}，${result}</span>`;
}

function skillTag(skill) {
  return `<strong class="skill-tag" title="${escapeHtml(skill.description)}">${escapeHtml(skill.name)}</strong>`;
}

function skillByName(name) {
  return monsters.flatMap((monster) => monster.skills).find((skill) => skill.name === name);
}

function setupSkillMenu() {
  const input = document.querySelector(".command-bar input");
  const menu = document.querySelector(".skill-menu");
  let activeIndex = 0;
  const buttons = () => [...menu.querySelectorAll("button")];
  const setActive = (index) => {
    const items = buttons();
    if (!items.length) return;
    activeIndex = (index + items.length) % items.length;
    items.forEach((button, itemIndex) => button.setAttribute("aria-selected", itemIndex === activeIndex ? "true" : "false"));
  };
  const pickSkill = (skill) => {
    const at = input.value.lastIndexOf("@", input.selectionStart);
    input.value = at >= 0 ? `${input.value.slice(0, at)}${skill}${input.value.slice(input.selectionStart)}` : `${input.value}${skill}`;
    input.focus();
    closeSkillMenu();
  };
  input.addEventListener("input", () => {
    if (!input.value.includes("@")) return closeSkillMenu();
    menu.innerHTML = battle.playerTeam[0].skills.map((skill) => `
      <button type="button" title="${escapeHtml(skill.description)}" data-skill="${escapeHtml(skill.name)}">
        <b>${skill.name}</b><span>${skill.attribute}</span>
      </button>
    `).join("");
    menu.hidden = false;
    setActive(0);
  });
  input.addEventListener("keydown", (event) => {
    if (menu.hidden) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setActive(activeIndex + (event.key === "ArrowDown" ? 1 : -1));
    }
    if (event.key === "Enter") {
      const button = buttons()[activeIndex];
      if (!button) return;
      event.preventDefault();
      pickSkill(button.dataset.skill);
    }
  });
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    pickSkill(button.dataset.skill);
  });
}

function closeSkillMenu() {
  const menu = document.querySelector(".skill-menu");
  if (menu) menu.hidden = true;
}

function replaceFainted(side) {
  const teamKey = side === "opponent" ? "opponentTeam" : "playerTeam";
  const team = battle[teamKey];
  if (team[0].hp > 0) return;
  const nextIndex = team.findIndex((monster, index) => index > 0 && monster.hp > 0);
  if (nextIndex < 0) return;
  const defeated = team[0];
  [team[0], team[nextIndex]] = [team[nextIndex], team[0]];
  addLog(side, `${defeated.name} 退場，${team[0].name} 接替上場。`);
  battle.positions[side] = { zone: "entry_edge", distance: "far", cover: "none", airborne: false };
  battle.statuses[side] = [];
  battle.environmentState = `${team[0].name} 從${side === "player" ? "我方" : "對手"}入口接替上場，雙方重新確認站位。`;
  battle.log.push(`${defeated.name} 退場，${team[0].name} 從入口接替上場。`);
  updateArenaState();
  renderActiveMonster(side);
}

function renderActiveMonster(side) {
  const teamKey = side === "opponent" ? "opponentTeam" : "playerTeam";
  const monster = battle[teamKey][0];
  const field = document.querySelector(`.${side === "opponent" ? "top" : "bottom"}-field`);
  const stage = document.querySelector(`[data-active="${side}"]`);
  stage.querySelector("h2").textContent = monster.name;
  stage.querySelector("meter").value = monster.hp;
  stage.querySelector("b").textContent = `${monster.hp} HP`;
  stage.querySelector(".info-row .badges").innerHTML = badges(monster.attributes) + badges(monster.team_role);
  stage.querySelector(".weakness-list").innerHTML = badges(monster.weaknesses);

  field.querySelectorAll(".bench").forEach((row) => {
    row.classList.toggle("active", Number(row.dataset.monsterId) === monster.id);
  });

  field.querySelector(".skill-panel h2").textContent = monster.name;
  field.querySelector(".skill-grid").innerHTML = monster.skills.map(skillArticle).join("");
}

function skillArticle(skill) {
  return `
    <article>
      <strong>${skill.name}</strong>
      <span>${skill.attribute}</span>
      <p>${skill.description}</p>
    </article>
  `;
}

function stripNumbers(text) {
  return text.replace(/[+-]?\d+\s*(點傷害|HP|生命|耐久值?)/g, "").replace(/\s+/g, " ").trim();
}

function rememberTurn(command, result) {
  const skills = result.events
    .filter((event) => event.type === "skill" || event.type === "heal")
    .map((event) =>
      event.type === "heal"
        ? `${event.actor} 在 ${positionOf(event.actor)} 使用 ${event.skill} 回復 ${event.amount} HP`
        : `${event.actor} 在 ${positionOf(event.actor)} 使用 ${event.skill} 攻向 ${event.target}，${event.hit ? `命中造成 ${event.damage} HP 變化` : "未命中"}`,
    )
    .join("；");
  battle.log.push(`第 ${battle.turn} 輪：${command}。${skills}。位置：我方 ${positionText(battle.positions.player)}，對手 ${positionText(battle.positions.opponent)}。狀態：我方 ${statusText("player")}，對手 ${statusText("opponent")}。環境：${battle.environmentState}`);
  battle.log = battle.log.slice(-12);
}

function updatePositions(events) {
  events.filter((event) => event.type === "move").forEach((event) => {
    const side = event.actor === battle.playerTeam[0].name ? "player" : "opponent";
    battle.positions[side] = positionFromMovement(event.movement);
  });
}

function applyStateUpdates(updates = {}) {
  if (updates.position) {
    battle.positions.player = normalizePosition(updates.position.player, battle.positions.player);
    battle.positions.opponent = normalizePosition(updates.position.opponent, battle.positions.opponent);
  }
  if (updates.terrain?.environment_state) {
    battle.environmentState = updates.terrain.environment_state;
  }
  if (updates.statuses) {
    battle.statuses.player = updates.statuses.player || [];
    battle.statuses.opponent = updates.statuses.opponent || [];
  }
  updateArenaState();
}

function normalizePosition(value, fallback) {
  if (!value) return fallback;
  if (typeof value === "string") return { zone: value, distance: fallback.distance || "medium", cover: value.includes("cover") ? "partial" : "none", airborne: false };
  return {
    zone: value.zone || value.position || fallback.zone || "center",
    distance: value.distance || fallback.distance || "medium",
    cover: value.cover || fallback.cover || "none",
    airborne: Boolean(value.airborne),
  };
}

function positionFromMovement(movement) {
  if (movement && typeof movement === "object") {
    if (movement.position) return normalizePosition(movement.position, { zone: "center", distance: "medium", cover: "none", airborne: false });
    if (movement.zone || movement.distance || movement.cover || "airborne" in movement) {
      return normalizePosition(movement, { zone: "center", distance: "medium", cover: "none", airborne: false });
    }
  }
  return { zone: "center", distance: "medium", cover: "none", airborne: false };
}

function movementText(movement) {
  if (movement && typeof movement === "object") {
    return movement.position ? positionText(movement.position) : movement.destination || movement.type || "位置調整";
  }
  return movement || "位置調整";
}

function positionOf(name) {
  if (name === battle.playerTeam[0].name) return positionText(battle.positions.player);
  if (name === battle.opponentTeam[0].name) return positionText(battle.positions.opponent);
  return "位置未明";
}

function updateArenaState() {
  document.querySelector("[data-field-state]").textContent = fieldStateText();
  document.querySelector('[data-status="top"]').textContent = `狀態：${statusText("opponent")}`;
  document.querySelector('[data-status="bottom"]').textContent = `狀態：${statusText("player")}`;
}

function fieldStateText() {
  return battle.environmentState;
}

function positionText(position) {
  const normalized = normalizePosition(position, { zone: "center", distance: "medium", cover: "none", airborne: false });
  const zone = label(zoneLabels, normalized.zone);
  const cover = label(coverLabels, normalized.cover);
  const altitude = normalized.airborne ? "空中" : "地面";
  return `${zone}（${cover}，${altitude}）`;
}

function label(labels, value) {
  return labels[value] || value || "未明";
}

function battleStateSnapshot() {
  return {
    turn: battle.turn,
    environment: battle.environmentState,
    player: teamSnapshot(battle.playerTeam),
    opponent: teamSnapshot(battle.opponentTeam),
    statuses: battle.statuses,
  };
}

function teamSnapshot(team) {
  return {
    active: {
      name: team[0].name,
      hp: team[0].hp,
      position: team === battle.playerTeam ? battle.positions.player : battle.positions.opponent,
      attributes: team[0].attributes,
      role: team[0].team_role,
    },
    reserves: team.slice(1).map((monster) => ({ name: monster.name, hp: monster.hp })),
  };
}

function statusText(side) {
  return battle.statuses[side].map((status) => `${status.name}${status.duration ? `(${status.duration})` : ""}`).join("、") || "無";
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function updateHealth(side, monsterId, hp) {
  const teamKey = side === "opponent" ? "opponentTeam" : "playerTeam";
  const nextHp = Math.max(0, Math.min(100, hp));
  const target = battle?.[teamKey].find((monster) => monster.id === monsterId);
  if (target) target.hp = nextHp;

  document.querySelectorAll(`[data-monster-id="${monsterId}"]`).forEach((row) => {
    row.querySelector("meter").value = nextHp;
    row.querySelector("b").textContent = nextHp;
  });
  const active = document.querySelector(`[data-active="${side}"]`);
  if (active?.querySelector("h2")?.textContent === target?.name) {
    active.querySelector("meter").value = nextHp;
    active.querySelector("b").textContent = `${nextHp} HP`;
  }
}
