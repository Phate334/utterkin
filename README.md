# Utterkin

以繁體中文指揮怪獸，在雨後的高架站台進行 3 對 3 接力戰。選角順序就是上場順序。可以試著下令「借貨櫃遮蔽，繞到側翼等對方露出破綻」，再依戰況調整下一回合。

## 本機練習

需要 Python 3.13 與 uv。執行以下指令後開啟 http://127.0.0.1:8080 。

```sh
uv sync --locked
uv run uvicorn src.main:app --port 8080
```

未設定 LLM_API_BASE 時只提供練習模式。可直接點選技能，或輸入技能全名、防守、移動或換手。練習模式也辨識「躲」「震碎」「沖洗」「預判」「佯攻」等關鍵字，只在條件成立時附加手法。其他指令會依據弱點、狀態、冷卻與隊友自動選招。練習對手也使用此規則。

## AI 對戰

需要 Docker Compose、支援 CUDA 13 的 NVIDIA 驅動及可用的 NVIDIA CDI 裝置。先確認有足夠空間下載 [Unsloth 的 Inkling 2 Mini](https://huggingface.co/unsloth/Inkling-2-Mini-GGUF/tree/main) UD-Q4_K_M 權重。模型另需推論記憶體。

```sh
docker compose up -d --build
docker compose logs -f llm
# 另開終端機，等模型載入完成後確認健康狀態
curl -f http://127.0.0.1:8071/health
```

開啟 http://127.0.0.1:8080 ，組隊後選 AI 對戰。首次下載會比較久，期間可先選練習。要讓主機上的 uvicorn 使用容器模型，可只啟動 llm 服務，再執行以下指令。

```sh
LLM_API_BASE=http://127.0.0.1:8071/v1 uv run uvicorn src.main:app --port 8080
```

- 模型別名由 LLM_MODEL 設定，預設 inkling-2-mini。在專案根目錄的 `.env` 設定 `LLM_API_KEY` 後，執行 `docker compose up -d`。app 會使用此值傳送 Bearer Token，llama.cpp 會透過 `LLAMA_API_KEY` 驗證。未設定或留空時，app 沿用 `local`，llama.cpp 不啟用驗證。應用程式不限制回合與 HTTP 請求時間。若模型服務一直沒有回應，該場對戰會持續等待。
- 在 `.env` 設定 `LLM_REASONING_EFFORT` 後執行 `docker compose up -d`。透過 `chat_template_kwargs.reasoning_effort` 傳給模型，支援 `none`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`。預設 `none` 為最低值，依 [Inkling 2 Mini 官方說明](https://huggingface.co/thinkingmachines/Inkling-2-Mini)，仍可能產生推理。
- 模型服務需支援 OpenAI chat completions 與 JSON Schema。原本的 PI_RPC_COMMAND 和 pi-models.json 已移除。
- 指令、雙方資料、站位、場景及最近六筆事件會送往指定端點。模型只能提出技能與手法、公開動作描述及台詞。模型無法呼叫工具。
- AI 模式每方各推論一次。開場玩家先動，對手獲得一次防守。任何一方倒下就結束該回合，依序換手，全隊退場即落敗。

## 用自己的話下令

AI 模式先描述目的，可省略技能名。對戰中的「可用手法」會依場景與雙方狀態更新。每隻怪獸可用一次特殊手法，再做一次常規行動就能回復。換手、移動和防守本身都是常規行動。

| 指令範例 | 引擎可結算的效果 | 怎麼反制 |
|---|---|---|
| 貼著貨櫃邊緣出招，打完縮回去 | 威力 −4，下次受擊減 9 | 震碎貨櫃，穿透掩護 |
| 用震波讓牠藏身的貨櫃垮下來 | 消耗一座貨櫃，威力 −3，破掩護另加 6 威力 | 趁對手消耗機變，改用強攻 |
| 踩過水窪，把身上的墨和追蹤痕跡甩掉 | 消耗一處積水，威力 −5，解除自己的腐蝕和標記 | 改用壓制，積水無法解除受控 |
| 記住剛才的震動頻率，防牠再來一次 | 預判上一擊源質，下次同源質受擊減 13，不同則多受 5 | 切換源質或換手 |
| 假裝從左邊進攻，等牠抬手再打右邊 | 威力 −4，對方防守減傷降至 20% | 使用帶攻擊的控制招式 |

開場有兩座貨櫃、兩處積水，雙方共享。退回替補會失去掩護與預判。固定減傷在傷害倍率後計算，直接命中至少扣 1 HP。文字可自由發揮，數值效果限於現有技能與手法，不能用一句話創造永久地形或指定勝負。

對手收到已結算的最近六筆事件、雙方狀態和可用手法。尚未執行的玩家命令不會送入對手提示。對手在一次推論中提出常規與創意兩案，引擎以平均傷害在獨立副本試算，比較雙方血量、增減益與擊倒收益。創意案分數落後不超過 3 分時優先採用。只有選中方案會改變戰場。這是單步評估，不預知傷害亂數與後續行動。

## 結算與限制

src/agents.py 負責解析指令與驗證模型回應。src/battle.py 負責結算。技能數值見[技能表](SKILLS.md)。威力浮動 ±10%，命中弱點乘 1.35。強化使下次攻擊增加 50%，受控使下次攻擊減半，防守使下次受擊減傷 60%。標記和腐蝕在減傷後額外扣血。同種效果刷新、不疊加。地形、掩護與預判由引擎記錄。

- 第一招隨時可用。第二、三招各冷卻一次自身行動，第四招冷卻兩次。冷卻中的招式在練習模式會被拒絕，AI 選到非法行動時會改用第一招並留下紀錄。
- 主動換手耗費一次行動，原先上場者移到隊尾，狀態保留，休息時冷卻暫停。接力技能可邊攻擊邊換手，沒有替補時只結算可用效果。主動換手不改變先手。
- 擊倒會結束回合，接替上場的一方取得先手，直到下次擊倒。若先手擊倒對方，該回合對方的命令不會執行。
- 執行 `uv run python balance.py` 可用固定亂數種子跑 1,320 場單挑和 3,000 場隨機組隊，輸出先手勝率、各怪獸單挑勝率百分比與團戰平均回合數。練習策略不會主動使用通用換手，結果僅供調整數值參考。

src/main.py 使用單一程序保存最多 512 場對戰。重新整理可透過同分頁的 sessionStorage 接續，重啟服務或舊對戰遭淘汰會失效。請使用單一 worker 並限於本機開發。對戰 ID 等同存取權，請勿分享存取紀錄。

舊版 /api/battle/turn 和 window.utterkin 已移除。新流程如下，完整欄位見 /docs 。

1. GET /api/options 讀取模型設定。
2. POST /api/battles 送出 {"team":[1,2,3],"mode":"practice"}，保存回傳的 id。
3. POST /api/battles/{id}/turn 送出 {"turn":1,"command":"震頻破陣"}。成功後使用回傳的 turn。模型錯誤回傳 502，原回合可以重試。
4. GET /api/battles/{id} 取回狀態。重複送出、回合過期或已結束會回傳 409。

## 驗證

```sh
uv run python -m unittest discover -s tests
uv run ruff check src tests
uv run ruff format --check src tests
uv run mypy src
```

測試使用模擬模型回應，實機請另確認模型載入與連續兩回合的推論結果。
