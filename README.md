# Utterkin

以繁體中文指揮怪獸，在雨後的高架站台進行 3 對 3 接力戰。選角順序就是上場順序。可以試著下令「借貨櫃遮蔽，繞到側翼等對方露出破綻」，再依戰況調整下一回合。

## 本機練習

需要 Python 3.13 與 uv。執行以下指令後開啟 http://127.0.0.1:8080 。

```sh
uv sync --locked
uv run uvicorn src.main:app --port 8080
```

未設定 LLM_API_BASE 時只提供練習模式。可直接點選技能，或輸入技能全名、防守、移動。其他指令會自動選擇能命中弱點的攻擊或輪流攻擊。練習對手也使用此規則。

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

- 模型別名由 LLM_MODEL 設定，預設 inkling-2-mini。LLM_API_KEY 預設 local。LLM_TIMEOUT 是整回合上限，預設 90 秒。
- 模型服務需支援 OpenAI chat completions 與 JSON Schema。原本的 PI_RPC_COMMAND 和 pi-models.json 已移除。
- 指令、雙方資料、站位、場景及最近六筆事件會送往指定端點。模型只能回傳單一行動、意圖、台詞、站位與地形。模型無法呼叫工具。
- AI 模式每方各推論一次。玩家先動，對手依更新後的戰況反應。任何一方倒下就結束該回合，依序換手，全隊退場即落敗。

## 結算與限制

src/agents.py 負責解析指令與驗證模型回應。src/battle.py 負責結算。前三招攻擊的預設威力為 24、29、34，隨機浮動 ±10%，命中弱點乘 1.35。第四招依技能類型套用支援、控制或防禦。移動和支援強化下次攻擊 50%，控制使敵方下次攻擊減半，防禦使下次受擊減傷 60%。同種效果不疊加。地形和站位由模型解讀，目前沒有格位碰撞或逐招模擬所有描述中的特殊效果。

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
