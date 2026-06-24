const app = document.querySelector("#app");
const colors = ["#d95f43", "#3278b8", "#5f8f67", "#b99a35", "#6d63c7", "#7c6a4a"];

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

function badges(items = [], tone = "") {
  const className = tone ? `badge ${tone}` : "badge";
  return items.map((item) => `<span class="${className}">${escapeHtml(item)}</span>`).join("");
}

function addLog(side, text) {
  appendLog({ side, title: side === "opponent" ? "對手" : "我方", body: escapeHtml(text), tone: "system" });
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
              <strong>${escapeHtml(monster.name)}</strong>
              <span>${escapeHtml(monster.description)}</span>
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

function renderBattle() {
  if (selected.length !== 3) return false;
  const playerTeam = selected.map((id) => monsters.find((monster) => monster.id === id));
  const opponentTeam = shuffled(monsters.filter((monster) => !selected.includes(monster.id))).slice(0, 3);
  battle = {
    environmentState: "標準戰場：雙方中距離交戰，尚無明顯地形變化。",
    summary: "雙方剛進入戰場，正在確認彼此的距離與掩護。",
    log: [],
    opponentTeam: opponentTeam.map((monster) => ({ ...monster, hp: 100 })),
    playerTeam: playerTeam.map((monster) => ({ ...monster, hp: 100 })),
    positions: {
      opponent: "場地中央，與玩家保持中距離。",
      player: "場地中央，與對手保持中距離。",
    },
    statuses: { opponent: [], player: [] },
    turn: 1,
  };

  app.innerHTML = `
    <main class="battle">
      <section class="arena-strip">
        ${teamPanel("opponent", "對手隊伍")}
        <section class="field-report">
          <div>
            <p class="eyebrow">戰場</p>
            <h1>第 <span data-turn-count>1</span> 輪</h1>
          </div>
          <p data-field-state>${fieldStateText()}</p>
          <dl class="state-grid">
            <div><dt>我方位置</dt><dd data-position="player">${positionText(battle.positions.player)}</dd></div>
            <div><dt>對手位置</dt><dd data-position="opponent">${positionText(battle.positions.opponent)}</dd></div>
            <div><dt>我方狀態</dt><dd data-status="player">${statusText("player")}</dd></div>
            <div><dt>對手狀態</dt><dd data-status="opponent">${statusText("opponent")}</dd></div>
          </dl>
          <p class="field-summary" data-summary>${escapeHtml(battle.summary)}</p>
        </section>
        ${teamPanel("player", "我方隊伍")}
      </section>

      <section class="battle-board">
        ${skillPanel("opponent", "對手技能")}
        <section class="timeline-panel">
          <header class="panel-header">
            <strong>戰鬥過程</strong>
            <span>命令 / 事件 / 反應</span>
          </header>
          <div class="timeline-scroll">
            <ol class="timeline" data-log="battle">
              <li class="timeline-entry system">
                <b>開戰</b>
                <span>我方派出 ${escapeHtml(battle.playerTeam[0].name)}，對手派出 ${escapeHtml(battle.opponentTeam[0].name)}。</span>
              </li>
            </ol>
          </div>
        </section>
        ${skillPanel("player", "可用技能")}
      </section>

      <form class="command-bar">
        <input aria-label="輸入自然語言指令" placeholder="輸入指令，例如：${battle.playerTeam[0].name} 用 ${battle.playerTeam[0].skills[0].name} 逼退對手">
        <div class="skill-menu" hidden></div>
        <button>送出</button>
      </form>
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

function teamPanel(side, label) {
  const team = side === "player" ? battle.playerTeam : battle.opponentTeam;
  return `
    <section class="team-panel ${side}" data-team="${side}">
      <header class="panel-header">
        <strong>${label}</strong>
        <span>${escapeHtml(team[0].name)}</span>
      </header>
      <div class="roster">
        ${team.map((monster, index) => rosterRow(monster, index)).join("")}
      </div>
    </section>
  `;
}

function rosterRow(monster, index) {
  return `
    <article class="roster-row ${index === 0 ? "active" : ""}" data-monster-id="${monster.id}">
      <div class="roster-meta">
        <strong>${escapeHtml(monster.name)}</strong>
        <span><em>源質</em>${badges(monster.attributes)}</span>
        <span><em>弱點</em>${badges(monster.weaknesses, "weakness")}</span>
      </div>
      <meter min="0" max="100" value="${monster.hp ?? 100}"></meter>
      <b>${monster.hp ?? 100}</b>
    </article>
  `;
}

function skillPanel(side, label) {
  const monster = side === "player" ? battle.playerTeam[0] : battle.opponentTeam[0];
  return `
    <aside class="skill-panel ${side}" data-skill-panel="${side}">
      <header class="panel-header">
        <strong>${label}</strong>
        <span>${escapeHtml(monster.name)}</span>
      </header>
      <div class="skill-grid">
        ${monster.skills.map(skillArticle).join("")}
      </div>
    </aside>
  `;
}

function skillArticle(skill) {
  return `
    <article>
      <strong>${escapeHtml(skill.name)}</strong>
      <span>${escapeHtml(skill.attribute)}</span>
      <p>${escapeHtml(skill.description)}</p>
    </article>
  `;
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
  appendLog({ side: "player", title: "我方命令", body: escapeHtml(command), tone: "command" });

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
    appendLog({ side: "system", title: "系統", body: "指令解析失敗，請稍後再試。", tone: "system" });
    return;
  }

  const result = await response.json();
  renderTurn(command, result, playerBefore, opponentBefore);
  battle.turn += 1;
  updateArenaState();
}

function renderTurn(command, result, playerBefore, opponentBefore) {
  const player = battle.playerTeam[0];
  const opponent = battle.opponentTeam[0];
  const playerEvents = result.events.filter((event) => event.actor === player.name);
  const opponentEvents = result.events.filter((event) => event.actor === opponent.name);
  const hp = { player: result.player_hp, opponent: result.opponent_hp };

  appendEvents("player", playerEvents, hp.opponent - opponentBefore, opponent.name);
  appendReaction("opponent", result.reactions?.opponent);
  appendLog({ side: "opponent", title: "對手命令", body: escapeHtml(result.opponent_command || `${opponent.name} 調整站位`), tone: "command" });
  appendEvents("opponent", opponentEvents, hp.player - playerBefore, player.name);
  appendReaction("player", result.reactions?.player);

  updateHealth("player", player.id, hp.player);
  updateHealth("opponent", opponent.id, hp.opponent);
  applyStateUpdates(result.state_updates);
  battle.summary = stripNumbers(result.narration || battle.summary);
  replaceFainted("opponent");
  replaceFainted("player");
  rememberTurn(command, result);
}

function appendEvents(side, events, hpDelta, hpTargetName) {
  if (!events.length && !hpDelta) return;
  appendLog({
    side,
    title: side === "player" ? "我方行動" : "對手行動",
    body: `
      ${events.map(eventLine).filter(Boolean).join("")}
      ${hpDelta ? `<span class="hp-change ${hpDelta > 0 ? "heal" : "damage"}">${escapeHtml(hpTargetName)} ${hpDelta > 0 ? "+" : ""}${hpDelta} HP</span>` : ""}
    `,
    tone: "event",
  });
}

function appendReaction(side, narration) {
  const text = stripNumbers(narration || "");
  if (!text) return;
  appendLog({
    side,
    title: side === "player" ? "我方反應" : "對手反應",
    body: `<span class="reaction-text">${escapeHtml(text)}</span>`,
    tone: "reaction",
  });
}

function appendLog({ side, title, body, tone }) {
  const list = document.querySelector('[data-log="battle"]');
  if (!list) return;
  const item = document.createElement("li");
  item.className = `timeline-entry ${side} ${tone}`;
  item.innerHTML = `<b>${escapeHtml(title)}</b><div>${body}</div>`;
  list.append(item);
  item.scrollIntoView({ block: "nearest" });
}

function eventLine(event) {
  if (event.type === "move") return `<span>位置改變：${escapeHtml(movementText(event.movement))}</span>`;
  if (event.type === "terrain") return `<span>戰場改變：${escapeHtml(event.effects?.[0]?.label || event.interaction?.description || "場地變化")}</span>`;
  if (event.type === "act") return `<span>${escapeHtml(event.description || "觀察戰況並調整姿態。")}</span>`;
  if (event.type === "heal") {
    return `<span>${escapeHtml(event.actor)} 使用 ${skillTag(skillByName(event.skill) || { name: event.skill, description: "" })}<span class="hp-change heal">+${event.amount} HP</span></span>`;
  }
  if (event.type !== "skill") return "";
  const skill = skillByName(event.skill);
  const status = statusEffects(event).join("、");
  const damage = event.damage > 0 ? `，造成 ${event.damage} 傷害` : "";
  const extra = status ? `，${escapeHtml(status)}` : "";
  return `<span>${escapeHtml(event.actor)} 使用 ${skillTag(skill || { name: event.skill, description: "" })}，${event.hit ? "命中" : "未命中"}${damage}${extra}</span>`;
}

function statusEffects(event) {
  return (event.effects || [])
    .filter((effect) => effect.type === "status" && effect.label)
    .map((effect) => `附加「${effect.label}」`);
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
        <b>${escapeHtml(skill.name)}</b><span>${escapeHtml(skill.attribute)}</span>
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
  battle.positions[side] = `${team[0].name} 從${side === "player" ? "我方" : "對手"}入口接替上場，正在重新站穩。`;
  battle.statuses[side] = [];
  battle.environmentState = `${team[0].name} 從${side === "player" ? "我方" : "對手"}入口接替上場，雙方重新確認站位。`;
  appendLog({ side, title: "換手", body: `${escapeHtml(defeated.name)} 退場，${escapeHtml(team[0].name)} 接替上場。`, tone: "system" });
  renderActiveMonster(side);
}

function renderActiveMonster(side) {
  const team = side === "opponent" ? battle.opponentTeam : battle.playerTeam;
  document.querySelector(`[data-team="${side}"] .panel-header span`).textContent = team[0].name;
  document.querySelector(`[data-skill-panel="${side}"] .panel-header span`).textContent = team[0].name;
  document.querySelector(`[data-skill-panel="${side}"] .skill-grid`).innerHTML = team[0].skills.map(skillArticle).join("");
  document.querySelectorAll(`[data-team="${side}"] .roster-row`).forEach((row) => {
    row.classList.toggle("active", Number(row.dataset.monsterId) === team[0].id);
  });
  const input = document.querySelector(".command-bar input");
  if (side === "player") input.placeholder = `輸入指令，例如：${team[0].name} 用 ${team[0].skills[0].name} 逼退對手`;
}

function stripNumbers(text) {
  return text.replace(/[+-]?\d+\s*(點傷害|HP|生命|耐久值?|傷害)/g, "").replace(/\s+/g, " ").trim();
}

function rememberTurn(command, result) {
  const events = result.events.map((event) => `${event.actor}:${event.skill || event.type}`).join("；");
  battle.log.push(`第 ${battle.turn} 輪：${command}。${events}。位置：我方 ${positionText(battle.positions.player)}，對手 ${positionText(battle.positions.opponent)}。狀態：我方 ${statusText("player")}，對手 ${statusText("opponent")}。環境：${battle.environmentState}`);
  battle.log = battle.log.slice(-12);
}

function applyStateUpdates(updates = {}) {
  if (updates.position) {
    battle.positions.player = positionText(updates.position.player || battle.positions.player);
    battle.positions.opponent = positionText(updates.position.opponent || battle.positions.opponent);
  }
  if (updates.terrain?.environment_state) battle.environmentState = scrubPositionText(updates.terrain.environment_state);
  if (updates.statuses) {
    battle.statuses.player = updates.statuses.player || [];
    battle.statuses.opponent = updates.statuses.opponent || [];
  }
}

function movementText(movement) {
  if (movement && typeof movement === "object") return movement.position ? positionText(movement.position) : movement.destination || movement.type || "位置調整";
  return movement || "位置調整";
}

function positionText(position) {
  if (!position) return "位置未明";
  if (typeof position === "string") return scrubPositionText(position);
  if (typeof position === "object") {
    return scrubPositionText(position.description || position.position || Object.values(position).filter((value) => value !== false && value != null).join("，"));
  }
  return scrubPositionText(position);
}

function updateArenaState() {
  document.querySelector("[data-turn-count]").textContent = battle.turn;
  document.querySelector("[data-field-state]").textContent = fieldStateText();
  document.querySelector('[data-position="player"]').textContent = positionText(battle.positions.player);
  document.querySelector('[data-position="opponent"]').textContent = positionText(battle.positions.opponent);
  document.querySelector('[data-status="player"]').textContent = statusText("player");
  document.querySelector('[data-status="opponent"]').textContent = statusText("opponent");
  document.querySelector("[data-summary]").textContent = stripNumbers(battle.summary);
}

function fieldStateText() {
  return scrubPositionText(battle.environmentState);
}

function scrubPositionText(value) {
  return String(value)
    .replace(/\bcenter\b/g, "場地中央")
    .replace(/\bmedium\b/g, "中距離")
    .replace(/\bfrontline\b/g, "前線")
    .replace(/\bbackline\b/g, "後方")
    .replace(/\bentry_edge\b/g, "入口邊線")
    .replace(/\bflank\b/g, "側翼")
    .replace(/\bclose\b/g, "近距離")
    .replace(/\bfar\b/g, "遠距離")
    .replace(/\bnone\b/g, "沒有掩護")
    .replace(/\bpartial\b/g, "部分掩護")
    .replace(/\bfull\b/g, "完整掩護")
    .replace(/\btrue\b/g, "空中")
    .replace(/\bfalse\b/g, "地面");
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
}
