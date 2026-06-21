const app = document.querySelector("#app");
const colors = ["#e85d3f", "#3d8fd9", "#8f7a54", "#61a86f", "#d7b64a", "#7c6fd6"];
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

function renderBattle() {
  if (selected.length !== 3) return false;
  const team = selected.map((id) => monsters.find((monster) => monster.id === id));
  const opponent = monsters.find((monster) => !selected.includes(monster.id)) || monsters[0];
  const opponentTeam = [opponent, ...monsters.filter((monster) => !selected.includes(monster.id) && monster.id !== opponent.id).slice(0, 2)];
  const player = team[0];
  battle = {
    environmentState: "中央區域，距離中等，場邊有金屬掩體與灼熱地面。",
    log: [],
    opponentTeam: opponentTeam.map((monster) => ({ ...monster, hp: 100 })),
    playerTeam: team.map((monster) => ({ ...monster, hp: 100 })),
    turn: 1,
  };

  app.innerHTML = `
    <main class="battle">
      <section class="field top-field">
        <aside class="summary">
          <p class="eyebrow">對手目前怪獸</p>
          <h2>${opponent.name}</h2>
          <div class="badges">${badges(opponent.attributes)}${badges(opponent.team_role)}</div>
          <p>${opponent.description}</p>
          <div class="team-list">
            ${opponentTeam.map(healthRow).join("")}
          </div>
        </aside>
        <div class="opponent-stage" data-active="opponent">
          <div class="monster-shape opponent-shape"></div>
          <h2>${opponent.name}</h2>
          <meter min="0" max="100" value="100"></meter>
        </div>
        <section class="history-panel opponent-log">
          <header class="log-header">
            <strong>對手戰況</strong>
            <span>命令 / 反應</span>
          </header>
          <div class="log-scroll">
            <ul data-log="opponent">
              <li class="log-entry system">對手派出 ${opponent.name}，生命 100。</li>
              <li class="log-entry system">${opponent.name} 正在觀察我方站位。</li>
            </ul>
          </div>
        </section>
      </section>

      <section class="field bottom-field">
        <div class="player-stage" data-active="player">
          <div class="monster-shape player-shape"></div>
          <h2>${player.name}</h2>
          <meter min="0" max="100" value="100"></meter>
          <div class="team-list">
            ${team.map(healthRow).join("")}
          </div>
        </div>
        <section class="history-panel player-log">
          <header class="log-header">
            <strong>我方戰況</strong>
            <span>命令 / 反應</span>
          </header>
          <div class="log-scroll">
            <ul data-log="player">
              <li class="log-entry system">我方派出 ${player.name}，生命 100。</li>
              <li class="log-entry system">等待自然語言指令。</li>
            </ul>
          </div>
          <form class="command-bar">
            <input aria-label="輸入自然語言指令" placeholder="輸入指令，例如：${player.name} 用 ${player.skills[0].name} 逼退對手">
            <div class="skill-menu" hidden></div>
            <button>送出</button>
          </form>
        </section>
        <aside class="summary skill-panel">
          <p class="eyebrow">目前怪獸</p>
          <h2>${player.name}</h2>
          <p>${player.description}</p>
          <div class="skill-grid">
            ${player.skills.map((skill) => `
              <article>
                <strong>${skill.name}</strong>
                <span>${skill.attribute}</span>
                <p>${skill.description}</p>
              </article>
            `).join("")}
          </div>
        </aside>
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
      environment_state: battle.environmentState,
    }),
  });
  if (!response.ok) {
    addLog("player", "指令解析失敗，請稍後再試。");
    return;
  }
  const result = await response.json();
  const hp = renderTurn(command, result, playerBefore, opponentBefore);
  rememberTurn(command, result);
  updateHealth("player", battle.playerTeam[0].id, hp.player);
  updateHealth("opponent", battle.opponentTeam[0].id, hp.opponent);
  replaceFainted("opponent");
  replaceFainted("player");
  battle.turn += 1;
}

function renderTurn(command, result, playerBefore, opponentBefore) {
  const player = battle.playerTeam[0];
  const opponent = battle.opponentTeam[0];
  const playerEvents = result.events.filter((event) => event.actor === player.name);
  const opponentEvents = result.events.filter((event) => event.actor === opponent.name);
  const playerDelta = -damageFrom(opponentEvents);
  const opponentDelta = -damageFrom(playerEvents);
  const nextHp = {
    player: Math.max(0, playerBefore + playerDelta),
    opponent: Math.max(0, opponentBefore + opponentDelta),
  };

  if (battle.turn % 2) {
    appendTurn("player", "我方命令", command, playerEvents, opponentDelta, opponent);
    appendTurn("opponent", "對手反應", "遭遇我方攻勢後反擊", opponentEvents, playerDelta, player, result.reactions?.opponent);
    appendReaction("player", result.reactions?.player);
  } else {
    appendTurn("opponent", "對手命令", `${opponent.name} 以 ${opponent.skills[0].name} 壓制`, opponentEvents, playerDelta, player);
    appendTurn("player", "我方反應", command, playerEvents, opponentDelta, opponent, result.reactions?.player);
    appendReaction("opponent", result.reactions?.opponent);
  }
  return nextHp;
}

function damageFrom(events) {
  return events.reduce((total, event) => total + (event.damage || 0), 0);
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
  const list = document.querySelector(`[data-log="${side}"]`);
  if (!list) return;
  const item = document.createElement("li");
  item.className = `log-entry ${side}`;
  item.innerHTML = `<b>${side === "player" ? "我方受擊反應" : "對手受擊反應"}</b><span class="reaction-text">${escapeHtml(stripNumbers(narration))}</span>`;
  list.append(item);
  item.scrollIntoView({ block: "nearest" });
}

function eventLine(event) {
  if (event.type === "move") return `<span>調整位置：${escapeHtml(event.movement)}</span>`;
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
  input.addEventListener("input", () => {
    if (!input.value.includes("@")) return closeSkillMenu();
    menu.innerHTML = battle.playerTeam[0].skills.map((skill) => `
      <button type="button" title="${escapeHtml(skill.description)}" data-skill="${escapeHtml(skill.name)}">
        <b>${skill.name}</b><span>${skill.attribute}</span>
      </button>
    `).join("");
    menu.hidden = false;
  });
  menu.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const at = input.value.lastIndexOf("@", input.selectionStart);
    input.value = at >= 0 ? `${input.value.slice(0, at)}${button.dataset.skill}${input.value.slice(input.selectionStart)}` : `${input.value}${button.dataset.skill}`;
    input.focus();
    closeSkillMenu();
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
  battle.log.push(`${defeated.name} 退場，${team[0].name} 接替上場。`);
  renderActiveMonster(side);
}

function renderActiveMonster(side) {
  const teamKey = side === "opponent" ? "opponentTeam" : "playerTeam";
  const monster = battle[teamKey][0];
  const stage = document.querySelector(`[data-active="${side}"]`);
  stage.querySelector("h2").textContent = monster.name;
  stage.querySelector("meter").value = monster.hp;

  document.querySelectorAll(`.${side === "opponent" ? "top" : "bottom"}-field .bench`).forEach((row) => {
    row.classList.toggle("active", Number(row.dataset.monsterId) === monster.id);
  });

  if (side === "player") {
    document.querySelector(".skill-panel h2").textContent = monster.name;
    document.querySelector(".skill-panel p:not(.eyebrow)").textContent = monster.description;
    document.querySelector(".skill-grid").innerHTML = monster.skills.map(skillArticle).join("");
  } else {
    const summary = document.querySelector(".top-field .summary");
    summary.querySelector("h2").textContent = monster.name;
    summary.querySelector(".badges").innerHTML = badges(monster.attributes) + badges(monster.team_role);
    summary.querySelector("p:not(.eyebrow)").textContent = monster.description;
  }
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
    .filter((event) => event.type === "skill")
    .map((event) => `${event.actor} 使用 ${event.skill}${event.hit ? "命中" : "未命中"}`)
    .join("；");
  battle.log.push(`第 ${battle.turn} 輪：${command}。${skills}。環境：${battle.environmentState}`);
  battle.log = battle.log.slice(-12);
  if (result.intent?.movement?.type && result.intent.movement.type !== "none") {
    battle.environmentState = `${battle.environmentState} ${battle.playerTeam[0].name} 曾採取 ${result.intent.movement.type}，位置關係出現變化。`;
  }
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
  }
}
