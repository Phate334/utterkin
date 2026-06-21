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
    opponentTeam: opponentTeam.map((monster) => ({ ...monster, hp: 100 })),
    playerTeam: team.map((monster) => ({ ...monster, hp: 100 })),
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
          <ul data-log="opponent">
            <li>對手派出 ${opponent.name}，生命 100。</li>
            <li>${opponent.name} 正在觀察我方站位。</li>
          </ul>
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
          <div>
            <ul data-log="player">
              <li>我方派出 ${player.name}，生命 100。</li>
              <li>等待自然語言指令。</li>
            </ul>
          </div>
          <form class="command-bar">
            <input aria-label="輸入自然語言指令" placeholder="輸入指令，例如：${player.name} 用 ${player.skills[0].name} 逼退對手">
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
  });
}

function submitCommand(command) {
  const text = command.trim();
  if (!text) return;
  addLog("player", text);
  window.utterkin.onCommand?.(text, battle);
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
