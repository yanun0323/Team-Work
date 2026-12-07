# Team Work 後端

單人在本機使用的 Go 伺服器：管理公司、員工、任務藍圖與任務，並讓員工真的呼叫模型、改檔案、跑指令。任務藍圖規則與前端模擬器（`frontend/src/core/domain/sim.ts`）相同，名詞以 `CONTEXT.md` 為準。Agent 迴圈、工具、模型串流與訂閱登入參考 `mho` 的實作。

`make dev` 會同時啟動後端和前端，前端直接接這個 API；`make dev-mock` 的前端用模擬器，不需要後端。

```bash
make server        # 只啟動後端，聽 127.0.0.1:8787
make test-backend  # 測試
make test-race     # 加上 -race 檢查同時存取，較慢，提交前跑
```

## 設定與儲存

`TEAM_WORK_HOME` 是資料目錄，預設 `~/.team-work`；必須是絕對路徑。`make dev` 沒有指定時改用 `~/.team-work-dev`，因此可以和 Mac App 同時執行。請勿同時開兩個伺服器使用同一份資料。

| 路徑（相對於 `TEAM_WORK_HOME`） | 內容 |
|---|---|
| `config.yaml` | 全域啟動設定 |
| `preferences.yaml` | 介面偏好：預設頁籤、紀錄排序、保留終端機、細節、陰影、民眾、飛機、雲朵與時間 |
| `company/<team_id>/config.yaml` | 公司名稱、專案位置、目標分支、逾時與費用限制 |
| `company/<team_id>/employee/<replica_id>.json` | 每位員工的名稱、藍圖、外觀、模型、思考等級 |
| `blueprints/<blueprint_id>.yaml` | 每份員工藍圖 |
| `workflows/<workflow_id>.yaml` | 每條任務藍圖 |
| `provider.json` | 供應商設定，以供應商 id 為鍵；含網址、登入方式 `authKind`、模型、`thinking` 與價格，不含憑證 |
| `data.db` | SQLite：任務、子任務、交接、流程快照、對話、用量、員工記憶、登入狀態、憑證、語言、公司位置與建築外觀，以及項目識別與建立時間 |
| `cache/worktrees/` | 任務工作目錄 |
| `cache/repos/` | Git 來源的快取：每個 repo 一份 mirror，每個 commit 一個資料夾 |
| `cache/attachments/` | 上傳的檔案，與交給員工的附件副本 |
| `cache/outputs/<task-or-chat-id>/` | `run_command` 太長的完整輸出；任務合併、取消或刪除時，以及刪除對話時一起刪掉 |
| `cache/airport/` | 機場服務人員的工作目錄 |
| `claude/` | Team Work 專用的 Claude Code 設定資料夾（子程序的 `CLAUDE_CONFIG_DIR`）：登入與 Claude Code 自己的對話紀錄，和使用者的 `~/.claude` 分開。對話紀錄用來讓之後的程序用 `--resume` 接上，快取從頭命中；`team-work-sessions/` 記下每段對話可以接的位置（只有指紋，沒有內容）。歷史被改過、設定變了或那一輪失敗時改用重建的紀錄；最後使用超過 1 小時（快取已失效）的會自動刪掉 |
| `cache/search-cooldown.json` | `web_search` 被 Exa 限流時的暫停期限，重啟後沿用 |

模型專用的對話歷史（SQLite 的 `conv` 紀錄）啟動時只載入索引；續聊、收回、分岔、回覆審核或恢復子任務時才讀取內容。執行期間保留解析後的歷史，成功儲存且沒有執行中的工作後釋放；不快取原始 JSON，也不刪除磁碟紀錄。讀取失敗或紀錄毀損會明確失敗，不當作新對話；儲存失敗的變更保留待重試，使用者操作則沿用原有回復機制。舊版內嵌圖片在啟動時逐筆遷移，不一次載入所有模型歷史。儲存格式不變，公開訊息與執行中的長對話仍佔用記憶體，這不是後端總記憶體的硬上限。公開對話用成功儲存的獨立快照偵測變更，不另常駐整份 JSON；未變對話不重新編碼或寫入。舊全文 API 與同步事件仍提供完整內容，尚未送出的全文事件也仍會占用記憶體。

設定檔不重複寫路徑已表達的 id：藍圖、流程與公司檔沒有 `id`，員工檔沒有 `id` 與 `teamId`。舊檔裡留著的這些欄位會被忽略，以路徑為準。啟動時會把舊版的 `teams/<team_id>/replicas/` 搬到 `company/<team_id>/employee/`；兩個資料夾同時存在時拒絕啟動，請手動合併。

公司共同指示仍在公司專案資料夾的 `AGENTS.md`，不放進設定檔。所有員工共用的指示在資料目錄的 `AGENTS.md`（預設 `~/.team-work/AGENTS.md`），可在「機場 → 設定 → 系統」編輯，每次開工和對話回覆都會重新讀，接在公司指示之前。憑證沒有加密，靠檔案權限保護。

第一次啟動建立全域設定：

```yaml
host: 127.0.0.1
port: 8787
allowedOrigins:
  - http://localhost:5173
  - http://127.0.0.1:5173
debug: false
memoryDiagnostics: false
```

`config.yaml` 修改後需要重啟，不由「重新載入設定」套用。可用 `TEAM_WORK_HOST`、`TEAM_WORK_PORT`、`TEAM_WORK_ALLOWED_ORIGINS`（空白分隔）、`TEAM_WORK_DEBUG`、`TEAM_WORK_MEMORY_DIAGNOSTICS` 覆寫；桌面版會覆寫自己的本機連接埠與來源，不改檔案。只允許本機監聽位址。Claude 執行檔仍用 `MHO_CLAUDE_EXECUTABLE` 指定，預設 `claude`。

### 記憶體診斷

預設關閉。需要採樣時，在啟動前設定 `TEAM_WORK_MEMORY_DIAGNOSTICS=true`，或在全域 `config.yaml` 加上 `memoryDiagnostics: true`；關閉也需要重啟。沿用原本的連接埠與 Host／Origin 保護，並額外檢查實際連線來自 loopback，不信任轉送標頭；未啟用時以下路徑回 404。不會開啟完整的 `/debug/pprof`、讀取登入憑證或輸出物件內容。

- `GET /api/v1/diagnostics/memory`：回傳 `pid`、`goVersion`、`goroutines`、`memProfileRate` 與 Go `runtime.MemStats` 的 `memory` 欄位，大小單位都是 bytes。不接受查詢參數，不主動觸發 GC。
- `GET /api/v1/diagnostics/heap`：下載 Go pprof 二進位報告，保留標準抽樣率。不主動觸發 GC，內容可能落後最近的配置／釋放；`?gc=0` 相同。明確加上 `?gc=1` 才先強制 GC，可能短暫影響回覆延遲；不強制歸還作業系統記憶體，也不修改 GC 設定。其他參數、重複參數與非 GET 方法會被拒絕。

採樣須使用包含這項功能的新版本；不要同時啟動兩個後端讀寫同一份資料。重啟會失去舊程序的記憶體現場，應記錄版本並在相同操作情境重測。先保存未強制 GC 的統計與報告，經同意後再取 GC 後的報告。以下命令供確認採樣時機後使用；桌面版通常是 18787，獨立後端是 8787：

```bash
umask 077
base=http://127.0.0.1:18787/api/v1/diagnostics
curl --fail "$base/memory" -o memory-before.json
curl --fail "$base/heap" -o heap-before.pprof
# 確認可接受一次強制 GC 後才執行：
curl --fail "$base/heap?gc=1" -o heap-after-gc.pprof
curl --fail "$base/memory" -o memory-after.json
go tool pprof -top -inuse_space heap-after-gc.pprof
go tool pprof -top -alloc_space heap-after-gc.pprof
```

`HeapAlloc` 是尚未釋放的 Go 物件（可能含等待 GC 的垃圾）；`HeapInuse - HeapAlloc` 是使用中堆區的未使用空間，不能直接當成可歸還量；`HeapIdle - HeapReleased` 是閒置但尚未歸還系統的堆空間；`Sys - HeapReleased` 可估算 Go 管理且尚未歸還的空間，但不等於 macOS physical footprint，也不涵蓋所有原生／映射記憶體。`StackInuse`、`MSpanInuse`、`MCacheInuse`、`GCSys`、`OtherSys` 可協助檢查執行環境開銷。pprof 的 `inuse_space` 按配置堆疊估算仍存活物件；`alloc_space` 是程序啟動以來的累計配置，不是目前用量，也不能直接指出是哪個引用持有物件。報告含函式與程式路徑，應保留在本機，不要直接公開。

### 介面偏好與地圖

Mac App 和網頁版使用同一個 `TEAM_WORK_HOME` 時，共用介面偏好及地圖位置。`preferences.yaml` 在介面修改後立即儲存；手動編輯後按「重新載入設定」，不必重啟。省略的欄位使用預設值，未知欄位、`null`、錯誤型別或不存在的頁籤會被拒絕。

偏好欄位的預設值：`logOrder: newestFirst`（也可用 `newestLast`）、`defaultTab: tasks`（`chats`、`tasks`、`crew`、`terminal`、`settings`）、`defaultAirportTab: providers`（`chats`、`providers`、`blueprints`、`flows`、`sources`、`stats`、`terminal`、`prefs`、`about`）、`autoTab: chats`（`off`、`chats`、`tasks`：打開公司或機場時先顯示有事待處理的頁籤，兩者都有時先顯示選的那個；`off` 一律用預設頁籤。舊欄位 `openWaitingTab` 讀取時會自動換成它）、`chatTitleModel: ""`、`chatTitleEffort: ""`（有模型時，公司和機場的新對話會把第一則訊息最多約 2,000 字送給這個模型取一次名字，沒有工具，30 秒逾時、失敗不重試，用量算進該對話；空字串表示關閉，`effort` 空白或模型不支援就不指定思考等級）、`imageProvider: ""`（生圖供應商 id，搭配 `imageModel`（ChatGPT 訂閱留空；自架供應商填模型 ID），空字串表示沒有 `image_gen`，見「訂閱登入」）；`detail`、`shadows`、`crowd`、`planes`、`clouds` 預設 `true`，`autoView` 預設 `panZoom`（也可用 `pan`、`off`；舊欄位 `autoZoom` 讀取時會自動換成它），`busyAnimation` 預設 `money`（也可用 `shout`，公司工作中時建築旁的動畫），`daylight` 預設 `minecraft`（也可用 `real`、`day`、`night`，小島的時間），`zoomSensitivity` 預設 100（接受 20–300 的整數），`idleFollow` 預設 15（主畫面閒置幾秒後鏡頭跟隨一位民眾，只接受 0、5、15、30、60、300、900、1800、3600、10800，0 表示關閉），`idleFollowTarget` 預設 `map`（閒置鏡頭僅跟隨地圖人物；`all` 包含辦公室員工；地圖民眾關閉且選 `map` 時不跟隨），`terminalCommand` 預設空字串，`keepTerminals` 預設 `false`，`mapClick` 預設 `sheets`（有詳細頁開著時點地圖先關掉所有詳細頁；`home` 時點地圖直接關掉公司或機場。舊欄位 `mapClickLeaves` 讀取時會自動換成它）。語言沿用 SQLite 儲存。聲音偏好 `muteInBackground`（預設 `true`）、`musicVolume`（預設 50）、`effectsVolume`（預設 100）接受 0–100 的整數，0 為靜音；`musicMuted`、`effectsMuted`（預設 `false`）直接靜音該聲道並保留音量；`soundTakeoff`、`soundLanding`、`soundFlyover`、`soundUI`、`soundNotice`、`soundOpenTeam`、`soundOpenAirport`、`soundOpenTower`、`soundOpenStaffing`、`soundWaves` 分別控制起飛、降落、飛越、介面、通知（待回覆任務與對話回覆）、打開公司、打開機場、打開基地台（電流滋滋）、打開移民署（蓋章）音效和持續循環的海浪聲，預設皆為 `true`。`systemNotices`（預設 `true`）讓 Mac App 在不在前景時，為待回覆的任務和對話發 macOS 通知，並在 Dock 圖示上顯示待回覆數量。`musicStyle` 可選 `bossa`（預設）、`chiptune`、`piano`、`ambient`。`codeMode`（預設 `true`）開啟實驗性的唯讀腳本工具 `exec`，見「唯讀腳本工具 exec（實驗性）」；切換後下一次呼叫模型就生效，不必重啟。舊偏好檔缺少的欄位會補上預設值。

公司位置、建築樣式和配色種子存在 SQLite 的公司記錄，建立與移動時儲存，解散時一起移除。位置必須為整數格、兩軸各介於 -512 到 512，不可重疊公司或機場，並且整塊 16×16 用地都必須落在現有陸地格子向八個方向擴張 32 格的範圍內。搬家以搬動前的陸地計算，包含所選公司的原有陸地；機場保留兩格間距。前後端以相同的陸地格子（含連接陸地與填平的內湖）驗證。不讀取或搬移舊的網頁 `localStorage`；沒有共用位置的公司會重新配置位置與外觀。`make dev-mock` 的偏好和地圖只存在記憶體。

已連到同一個後端的頁面會同步更新；這不代表可以讓兩個後端同時使用同一資料目錄。

### 編輯與匯入

先啟動一次產生檔案，再直接編輯。YAML 使用和 API 相同的 camelCase 欄位；藍圖和流程的 id 就是檔名，檔案內不用寫 `id`（寫了也會被忽略）；公司設定和員工 JSON 內的 `id` 必須與公司資料夾或檔名一致。id 只允許英文字母、數字、底線與連字號。

- 複製一份藍圖或流程 YAML，修改檔名，放進 `blueprints/` 或 `workflows/`，即可匯入。更新既有項目使用原本的檔名。這些檔案是完整實體欄位，並非新增藍圖表單的精簡 YAML 格式。
- 員工 JSON 的 `teamId` 必須和所在公司資料夾一致。`effort` 必須在供應商該模型的 `thinking` 清單或相容 API 的備用清單內；`default` 表示不送等級，不必列進清單。
- 供應商模型與思考等級可手改；按「重新取得模型」會以供應商回報取代它們。
- 新增公司、員工、供應商，以及刪除項目、修改登入方式，仍使用介面。公司資料夾不能透過設定檔搬移。刪除檔案不會觸發刪任務或清理 work tree，而是回報缺少設定。

儲存後到 **機場 → 設定 → 設定檔 → 重新載入設定**，或呼叫 `POST /api/v1/settings/reload`。所有實體設定整批驗證後才一起生效；失敗保留原本有效設定。既有任務保留流程快照，正在執行的模型請求不改動。啟動也會讀取設定，不自動監看檔案。

每個實體設定檔上限 16 MB，不接受符號連結、未知欄位或多份 YAML 文件。未改動的 YAML 保留註解與格式；從介面修改該項目時會重新序列化該檔案，註解不保留。

外部修改尚未載入時，介面儲存設定回傳 `conflict`，不覆蓋檔案；任務與記憶仍可寫入 SQLite。先重新載入，再重開編輯表單。避免同時在編輯器與介面儲存：外部編輯器不參與程式的鎖，程式只能在替換前再次檢查。

多檔更新有暫存寫入紀錄，和 SQLite 執行資料一起提交；重啟會完成中斷的寫入。這是當前格式的故障恢復，不是舊版遷移。若恢復期間發現外部修改，會停止並提示保留手改副本、還原該檔案再重啟。

**沒有舊格式相容、升級或搬移功能，也不讀取舊資料目錄。** 請使用新的資料目錄。備份前先關閉程式，備份整個 `TEAM_WORK_HOME`，還原時設定、SQLite 與 work tree 必須來自同一份備份。

## 安全

- API 沒有登入。所以只聽本機，並檢查 `Host` 與 `Origin`，別的網站不能透過使用者的瀏覽器連進來。
- API Key 和 ChatGPT Token 只存在 `data.db`（權限 `0600`）的 `secrets` 表，不會出現在任何回應或事件裡，API Key 對外只有最後 4 碼。工具紀錄（對話、任務和合併的工具列）裡，名稱含 `api_key`、`token`、`secret`、`password` 的參數只顯示最後 4 碼，不論在參數的哪一層（例如 `save_setting` 的 `data.api_key`、陣列裡的物件）；這種名稱下若是物件或陣列，裡面每個字串都只顯示最後 4 碼。例外是使用者在對話裡打給員工的 Key，它和其他訊息一樣留在紀錄裡；模型自己的對話歷史也保留完整參數。
- `read_file`、`write_file`、`edit_file` 限制在任務的 work tree 內（技能資料夾可讀），符號連結也擋。有寫入檔案權限就同時有 `edit_file`（只替換檔案中一段唯一的文字，保留 BOM 和 CRLF）。`read_file` 依行讀取（一次最多 2000 行或 50KB，用 `offset`、`limit` 續讀），也能讀 PNG、JPEG、GIF、WebP 圖片（最大 3.75MB、2000 萬像素，壞掉的圖檔會被拒絕），圖片會交給模型看。
- `run_command` 優先用 `bash`，輸出超過 2000 行或 50KB 時只回最後一段，完整輸出存到資料目錄的 `outputs/<task-or-chat-id>/` 並附上路徑，員工可用 `read_file` 讀取。語意搜尋開著時，改檔的指令結束後會在背景重新掃描該資料夾（`git ls-files`）；明確只讀的指令不觸發掃描：`pwd`、`ls`、`cat`、`head`、`tail`、`wc`、`grep`、`stat`、`du` 等沒有任何會寫檔或執行其他程式選項的指令；`rg`、`find`、`diff`、`file`、`tree` 和 `git status`、`git log`（不含顯示改動的選項）、`git rev-parse`、`git ls-files` 只在每個選項都在各自的安全清單裡時才算（例如 `tree -o`、`file -C`、`rg -z`/`--pre`、`find -delete` 都不在清單裡）；用 `|` 或 `;` 串起來也算。有重導向、`$`、反引號、萬用字元、`&&`、`||`、`&`、括號、不認得的指令或選項時一律當作可能改檔。`git diff`、`git show`、`git blame`、`git grep` 不算唯讀：依倉庫設定或屬性它們可能執行外部 diff、textconv 或 `-O` 指定的程式。除了指令文字，也看實際執行時的環境與設定，任何一項可能讓它執行別的程式就當作可能改檔：有 `BASH_ENV`、`ENV`、匯出的 shell 函式（`BASH_FUNC_*`）或 `PATH` 有相對路徑時；指令在 `PATH` 找到的位置在工作資料夾內時；`cd` 不在管線裡、只有一個存在的資料夾參數且沒有 `CDPATH` 才算，之後的指令依 `cd` 後的資料夾判斷；`rg` 在 `RIPGREP_CONFIG_PATH` 指的設定檔有安全清單以外的選項（例如 `--pre`）時（相對路徑和 `rg` 一樣，從指令實際執行的資料夾找，包括 `cd` 之後）；`git` 在環境有 `GIT_` 開頭的變數（作者、編輯器、`GIT_TERMINAL_PROMPT` 等除外）、或在該資料夾 `git config --list` 看到的設定有 `core.fsmonitor`、`trace2.*` 時，`git status`、`git ls-files` 另外遇到 `filter.*`、`diff.external`、`diff.*.textconv`／`diff.*.command` 或有子模組時，`git log` 另外遇到 `log.showSignature`，或格式（參數、`format.pretty`、`pretty.*`）含 `%G` 會驗證簽章時。這些檢查本身只讀設定，不改變指令的行為；查不到設定時一律當作可能改檔。所以全域設定了 Git LFS（`filter.lfs.*`）的電腦上，`git status` 每次都會觸發掃描。同一個資料夾的背景掃描一次只跑一個，掃描中又有變動時最多再補掃一次。搜尋前本來就會先掃描，所以略過不會搜出舊內容。
- **背景指令**：`run_command` 帶 `background: true` 時立即回傳 `job_id`（如 `job-3`）並在背景執行（獨立的程序群組，輸出同樣寫進上面的檔案，`timeout` 秒數到了就停止，省略則不限時）。之後用 `job_id` 加 `action`：`status` 立刻回目前狀態和輸出尾端，`wait` 等它結束（帶 `timeout` 時最多等這麼久，沒結束就回「還在跑」、不停止它），`kill` 用 `SIGKILL` 停掉整個程序群組（含孫程序）。程序群組由一個只等待、不做事的守門程序帶頭，背景指令結束前不回收它，所以群組編號在這段期間只屬於這個背景指令；背景指令結束後就不再對它的群組送任何信號。殼層先結束但它啟動的程序還在群組裡（例如 `cmd &` 後殼層退出）時，背景指令仍算執行中，等整個群組都沒有程序才算結束、才通知語意搜尋和送出結束通知，`status`、`kill` 和逾時也照樣作用在這些程序上。查不到群組裡還有哪些程序時（作業系統查詢失敗），趁守門程序還在、群組編號還屬於它時停掉整個群組，並持續重查（間隔逐步拉長到 1 秒）直到確認群組空了才算結束，狀態是 `killed` 並註明無法查詢；查不到的期間它一直算執行中，不會通知、不能交接；用 `setsid` 等方式離開群組的程序不在管理範圍內。同一個任務步驟執行或同一個對話同時最多 8 個（`MaxJobs`），超過回錯誤並列出還在跑的 `job_id`；只能操作自己這次執行或這個對話的背景指令；任務步驟這次執行結束、對話刪除或伺服器關閉後，就不再接受新的背景指令；結束時等一下（約 5 秒）讓背景指令停下，還無法確認停下的仍記為執行中（伺服器關閉也一樣，不會先清掉再當作都停了），確認後才移除並送出結束通知（只送一次）（同時進行中的啟動要嘛被一起停掉，要嘛不會啟動），執行已被停止時也不啟動。結束狀態是 `exited`（附結束碼）、`timed_out`、`killed` 或 `failed`；結束後會照改檔指令的規則通知語意搜尋。
  - **任務步驟**：背景指令屬於該步驟這一次執行。結束時，下一輪工具結果之後由 `steer` 把結果（`job_id`、狀態、結束碼、輸出尾端、完整輸出檔路徑）帶進對話，已用 `wait`、`kill` 拿到最終結果的不再重複；`status` 只是查看，結束後仍會通知一次。模型沒有呼叫工具、也還沒交接，但還有背景指令在跑時，不算「沒有交接就停下來」：等到有背景指令結束、負責人送來訊息，或步驟逾時／被停止。這一步任何一次執行（包括被取代的上一次），或同一任務其他已停止、已結束的執行，還有背景指令在跑時，`submit_handoff` 和 `send_back` 會被拒絕並列出 `job_id`，避免把寫到一半的產物提交進分支。步驟結束、交接、`ask_user` 暫停、重試、失敗、逾時或被停止時，這次執行的所有背景程序群組都會被終止。同一任務的工作步驟共用一個 work tree，所以只要有一次被停止、被取代或已結束的工作步驟執行還有背景指令在跑或無法確認已停下（被停止的執行立刻不再接受新的背景指令，已在跑的在它收尾時終止），這個任務就不開始任何工作步驟的執行（包括同一步的重試、恢復暫停後重新開始、重做和負責人派的新步驟），也不開始合併；舊制與負責人主導的任務都一樣，討論步驟不受影響。舊制任務裡同時進行的平行步驟照舊各自執行；同一步的自動重試等失敗的那次執行收尾完才開始。執行的收尾確認背景指令都停了，才算結束（才標成已停止、套用暫停或停止操作）；無法確認的，步驟紀錄寫一行「尚未確認結束」，之後能查到群組、確認都停了，再寫一行「已確認結束」並繼續派工。負責人主導的任務中，被停止的執行若有背景指令無法確認已停下，標成 `uncertain` 並問使用者；使用者回答後，下一個工作步驟仍要等背景指令確認停下才開始。
  - **對話**：背景指令屬於對話，員工回覆結束後仍繼續跑；刪除對話或伺服器關閉時終止；刪除時無法確認已停下的，仍記為執行中、保留輸出檔，確認停下後才刪掉輸出，不會喚醒任何人。結束時若員工正在回覆，結果在下一輪工具結果後帶入；若對話閒置，先加一筆工具列（`From: "tool"`，內容如 `run_command {"job_id":"job-3","state":"exited","exit_code":0}`），再請最後發言的員工（機場對話是服務人員）回報結果。對話正等使用者回答 `ask_user` 或確認修改時加工具列並把完整結果立即存進對話紀錄、不喚醒（伺服器重啟後也不會遺失），員工在使用者回答後的那一輪讀到一次，排在該問題或確認的工具結果之後；略過問題不會喚醒，員工在使用者下一則訊息時讀到一次。使用者停止回覆只停止這一輪，不會停止背景指令：停止時已經結束的結果加工具列並存進對話紀錄、不立即喚醒，員工在使用者下一則訊息時讀到；停止之後才結束的照閒置對話的規則通知並喚醒員工。
- `web_search` 使用 Exa 免金鑰的公開服務，有使用額度。所有員工共用一個佇列，一次只送一個請求；Exa 回報額度用完（HTTP 429 或免費額度提示）時，工具回傳 `rate_limited` 錯誤，並依 `Retry-After` 暫停，沒有給時暫停 30 秒；暫停期限存在 `search-cooldown.json`，重啟後沿用。每次嘗試、限流和被暫停擋下都會寫進伺服器 log，不記搜尋內容。有網路搜尋權限就同時有 `web_fetch`：把公開網頁轉成編號段落（一次最多 100 段，用 `offset`、`limit` 續讀），只支援 HTML 和純文字、最大 2MB，不執行 JavaScript。連線前會檢查實際 IP，擋掉內網、本機和非 80、443 的連接埠，轉址也一樣檢查。
- `exec`（實驗性，預設開啟）只能呼叫員工當下已有的唯讀工具，腳本本身碰不到檔案、網路、環境變數、程序或計時器；但它隔離的是能力，不是資源：直譯器沒有記憶體上限，跑在後端同一個程序裡。詳見「唯讀腳本工具 exec（實驗性）」。
- `run_command` **沒有沙盒**：員工能做到伺服器使用者能做的任何事。只雇用你信任其指示的藍圖，也留意任務內容與網頁可能夾帶指示。
- **修改確認可以被 `run_command` 繞過**（已知限制）：有這個工具的員工仍可能直接改藍圖或流程的設定檔，再觸發重新載入（`POST /settings/reload`，即 `ReloadSettings`），不會出現確認卡。確認只約束 `save_setting` 的寫入。

## API

路徑前綴 `/api/v1`。錯誤一律是 `{"error":{"code","message"}}`，`code` 是 `invalid_request`（400）、`forbidden`（403）、`not_found`（404）、`conflict`（409）、`unavailable`（502）或 `internal`（500）。

| 方法與路徑 | 說明 |
|---|---|
| `PUT /settings/language` | 設定 App 語言與員工回覆語言（`zh` 或 `en`），存在 SQLite；世界資料的 `language` 會更新 |
| `PATCH /settings/preferences` | 部分更新介面偏好；讀取包含在 `/world`，更新透過事件同步 |
| `GET`/`PUT /settings/global-prompt` | 讀寫全域 `AGENTS.md`，內容在 `prompt` 欄位 |
| `POST /settings/open-folder` | 在 Finder 打開設定檔資料夾（`TEAM_WORK_HOME`） |
| `POST /settings/reload` | 驗證並重新載入實體設定檔（不含全域 config.yaml）；成功回 204，錯誤保留現有設定 |
| `GET /world` | 整個世界，欄位與前端 `types.ts` 相同 |
| `GET /events` | WebSocket：先送 `snapshot`，之後送 `patch`（實體異動）、`delta`（對話或討論裡員工正在寫的文字，`subId` 是對話或子任務的 id）、`deltaReset`（重試時收回已寫的文字）、`toolOutput`（對話裡正在跑的指令最後幾行輸出，取代上一次的內容；`text` 為空表示指令結束）、`notice`（`review`、`awaitMerge`）。斷線重連會拿到新的 snapshot，以及寫到一半的文字和正在跑的指令輸出 |
| `POST /teams`、`PATCH`/`DELETE /teams/:id` | 公司；建立與修改可帶 `plot: {at: [x,z], style, seed}`（省略時建立自動配置）；資料夾沒有 git 時會初始化並建立 `master`。建立時在 `.gitignore` 补上 `.team-work/` 與 `.team-work-save-*`：App 自己新建的 repo 會連同第一個 commit 一起提交（工作區保持乾淨），使用者原有的 repo 只补規則、留給使用者決定要不要提交。關閉公司不會刪資料夾，但會刪它的任務分支與 work tree（只刪任務自己建的 work tree 所在的分支；同名但不是任務建的分支會留著）。`DELETE` 可帶多個 `?keep=員工ID`，把這些直屬員工移到移民署（新 ID、保留個人記憶與自訂藍圖，舊對話不帶走）；其他直屬員工、公司記憶與對話隨公司刪除，移民署來支援的員工不受影響。`keep` 有不存在、非這間公司直屬或重複的 ID 時回 400，什麼都不改 |
| `GET`/`PUT /teams/:id/notes` | 讀寫公司筆記（專案資料夾的 `.team-work/NOTES.md`），內容在 `text` 欄位；沒有檔案就是空的 |
| `GET /branches?folder=` | 查資料夾的分支（只讀），`repo` 是它是不是 git repo |
| `POST /teams/:id/prompt/refresh` | 重新讀專案的 `AGENTS.md`。公司的 `prompt` 就是這個檔案：`PATCH` 會寫回檔案（不會 commit），建立公司、啟動和員工開工時都會重新讀 |
| `POST /folder-picker` | 開系統的選擇資料夾視窗（目前只有 macOS），回傳完整路徑 `path`，取消時是空字串 |
| `POST /workflows`、`PUT`/`DELETE /workflows/:id`、`POST /workflows/:id/duplicate` | 任務藍圖，所有公司共用；不允許迴圈，內建的只能複製 |
| `POST /providers`、`PATCH`/`DELETE /providers/:id` | 模型供應商；模型清單由供應商提供，`prices` 是每百萬 token 的美元價格。ChatGPT 訂閱可帶 `imageDefault`：`true` 設成生圖供應商，`false` 且它原本是生圖供應商時清空 |
| `POST /blueprints`、`PUT`/`DELETE /blueprints/:id`、`POST /blueprints/:id/update` | 藍圖；`update` 把 Git 來源移到最新版 |
| `POST /replicas/replace-model` | 以模型識別碼替換全島員工（含移民署）的模型。`from` 可已下架，`to` 必須仍可選；省略 `effort` 時各自保留原等級，不支援則用 `default`。指定等級時必須是新模型支援的等級。一次套用，回傳 `{"changed": 人數}`，沒有符合者為 0。不打斷進行中的回覆。 |
| `POST /replicas`、`PATCH /replicas/:id`、`DELETE /replicas/:id?heir=` | 雇用、修改（含記憶）、離職交接 |
| `POST /tasks`、`PATCH`/`DELETE /tasks/:id` | 任務；新任務留在待辦（`paused: true`、沒有 `pausedAt`），用 `resume` 開始；建立時可附 `images` 和 `files`；帶 `workflow`（完整流程）時任務用這份自訂流程、`workflowId` 為空，流程照任務藍圖的規則檢查，但不會存成任務藍圖；`PATCH` 改標題、說明、人員、負責人，不存在的節點 id 或把節點改成沒有人都會被拒絕；帶 `workflow`（完整流程）時整份換掉任務自己的流程（`staff` 再套在上面），只限負責人主導、還在執行中（含待辦、暫停）或等待合併的任務：檢查規則同建立時的自訂流程，另外每個步驟要有名稱、要有人，執行過的步驟不能移除（回 `conflict`），共用的任務藍圖不變。步驟或連線有變時清空 `workflowId`、流程名稱加上「（自訂）」，等待合併的任務回到執行中並收掉合併卡；負責人主導的任務每次修改 `planVersion` 加一，對話留一則 `editedByUser`（`args` 有 `what`，改流程時再加 `added`、`removed`、`changed`、`restaffed`、`linked`、`unlinked`），已開始的會叫醒負責人。帶 `planVersion`／`controlVersion` 且和目前不同時回 `conflict`。由員工或對話建立的任務有 `origin`（`kind` 為 `employee`、`chat` 或 `airport`，加 `id`、`name`、`depth`） |
| `POST /tasks/:id/{pause,resume,cancel,merge}` | 暫停、恢復、取消（要先暫停）、合併。負責人主導的任務：開始時要有同公司的負責人；暫停會立刻停止執行；合併要等負責人提交完成，且沒有負責人處理中、未答問題、未處理訊息、停止中或待重新確認的成果 |
| `POST /tasks/:id/return`、`POST /tasks/:id/workflow` | 退回（`feedback`）、更換任務藍圖（`workflowId`，要先暫停）。負責人主導的任務不能用這個退回（要用 `control` 指定步驟），開始後也不能更換任務藍圖 |
| `GET /tasks/:id/activity?before=&limit=&version=` | 負責人主導任務的對話，分頁、依 `seq` 由舊到新：`{ version, total, items, hasMore }`。省略 `before` 取最新 50 筆，`limit` 1–100；`version` 不是目前版本時回 `conflict`。舊制任務回 `conflict` |
| `GET /tasks/:id/activity/:activityId`、`GET /tasks/:id/operations/:operationId` | 讀一則對話紀錄、讀一個操作的狀態（斷線後補查用） |
| `POST /tasks/:id/messages` | 寫給負責人：`requestId`（1–128 字元）、`text`、`images`、`files`，回 202 `{ operation, activity }`。帶 `mentions`、`replicaId`、`subId` 會被拒絕，訊息只給負責人。同一個 `requestId` 同內容重送回原本那筆，不同內容回 `conflict`。已結束或合併中的任務不能留言；等待合併時留言會回到執行中，要負責人重新提交完成 |
| `POST /tasks/:id/control` | 使用者操作，回 202 `{ operation }`：`action` 為 `pause`（不需版本）、`resume`、`return`（`subId`、`reason`）、`retry`（`operationId`，只限失敗的負責人處理）或 `answer`（`questionId`、`optionId`、`note`）。除了 `pause` 都要帶 `planVersion`、`controlVersion`，和目前不同時回 `conflict`；`requestId` 規則同上 |
| `GET /subtasks/:id/file?path=` | 讀子任務交接的檔案（該次 commit 的內容，上限 1 MB，只限文字檔） |
| `GET /subtasks/:id/diff?path=` | 交接的檔案和子任務開始時的版本逐行比對：`{ lines: [{ op: "same" \| "add" \| "del", text }] }`；檔案是這一步新增的、或子任務開始時沒記下版本就是 `{ lines: null }` |
| `GET /subtasks/:id/image?path=` | 讀子任務交接的圖片（該次 commit 的內容，上限 25 MB，只限 PNG、JPEG、GIF、WebP），直接回傳圖片本身 |
| `POST /subtasks/:id/review` | 回覆審核（`optionId`、`note`）；修改確認（`review.kind` 為 `change`，內容在 `review.change`）的 `optionId` 是 `approve` 或 `reject` |
| `POST /subtasks/:id/talk`、`POST /subtasks/:id/talk/end` | 討論發言（`text`；會議裡 `mentions` 是要回話的員工 id，依序回話，空的就由主持人回話）、結束（`kind`: `continue`/`back`/`stop`，`to`、`reason`） |
| `GET /teams/:id/uncommitted` | 公司資料夾有沒有未提交的改動 |
| `POST /teams/:id/open-folder?path=` | 在 Finder 打開公司資料夾，有 `path` 時打開其中的子資料夾 |
| `GET /teams/:id/file?path=` | 讀公司資料夾裡現在的檔案（訊息提及的 `#檔案`，上限 1 MB，只限文字檔；不能經由 `..` 或連結跑出資料夾） |
| `GET /teams/:id/image?path=` | 同上，讀圖片（PNG、JPEG、GIF、WebP，上限 25 MB） |
| `GET /chats/:id/skill?name=` | 讀對話裡提及的技能：從主持人開始，第一位有這個技能的人的 `SKILL.md` |
| `GET /teams/:id/health` | 公司資料夾現在的狀態：`folder` 存在、`repo` 是 git repo、`targetBranch` 目標分支還在 |
| `GET /teams/:id/terminal?cols=&rows=` | WebSocket：在公司資料夾開一個載入 `~/.zshrc` 的 zsh。二進位訊息是輸入與畫面輸出，文字訊息 `{"cols","rows"}` 調整大小；斷線時結束 shell 和它的工作 |
| `GET /airport/terminal?cols=&rows=` | WebSocket：機場的終端機，在家目錄開 zsh，其餘和公司的相同。機場對話裡藍圖有讀取檔案或執行指令的機場服務人員可用 `read_terminal` 讀它 |
| `POST /attachments` | 上傳一個檔案（請求內容就是檔案本身，最大 25MB），回傳放進 `images` 或 `files` 的 `url` |
| `GET /attachments/:hash` | 讀取附件；PNG、JPEG、GIF、WebP 可直接預覽，其他格式強制下載 |
| `POST /chats` | 開始對話（`teamId`、`replicaId`、`text`、可選的 `images` 和 `files`），用員工當下的模型，員工開始回覆。加上 `guests`（同公司員工的 id）就是會議，`replicaId` 是主持人；`mentions` 同 `say` |
| `POST /chats/:id/say`、`POST /chats/:id/stop`、`DELETE /chats/:id` | 對話發言（`text`、`images`、`files`：附件格式見下方；`mentions` 見會議）、中斷回覆、刪除。回覆中發言會排進對話的 `queue`，回覆正常結束後依序送出；中斷或失敗時留在 `queue` |
| `POST /chats/:id/queue/:queued/steer`、`DELETE /chats/:id/queue/:queued` | Steer：把排隊的訊息標成 `steer` 並排到其他排隊訊息前面，在下一次工具呼叫結束後送出；沒有回覆進行中就立刻送出。刪除：把訊息移出 `queue` |
| `GET /replicas/:id/skills` | 員工藍圖的技能（`name`、`description`），對話輸入框的 `$` 選單用 |
| `GET /blueprints/:id/skills` | 藍圖每個技能來源實際讀到的技能名稱，依來源順序；讀不到的來源是 `null`。藍圖詳情用 |
| `GET /teams/:id/files?q=` | 公司資料夾裡符合 `q` 的檔案和資料夾（`path`、`dir`，最多 50 筆，git 忽略的也列，只略過 `.git`），對話輸入框和任務說明的 `#` 選單用 |
| 對話裡的 `ask_user` | 員工可隨時用這個工具請使用者選擇：`chat.question.options` 是選項（至少一個，沒有選項的呼叫會被退回）。工具必填 `reply`（完整回覆）和 `options`；缺少、空白或型別錯誤的 `reply` 會被退回，即使先前已寫過文字也一樣。`reply` 以一般員工訊息存下並顯示在選項前，也保留在模型的對話文字中，讓接手的員工看得到。員工應把答案、建議和問題寫在 `reply`，不另寫一份相同回覆；這只保證有文字，不保證模型回答完整。舊對話和已開啟的選項仍可讀取及回答。下一則 `say` 的文字剛好是其中一個選項（不帶附件）才算回答；其他訊息都是新訊息，問題一樣結束，模型會被告知使用者沒有選 |
| `POST /airport/chats` | 開始機場對話（`model`、可選的 `effort`、`text`、`images`、`files`）：對象固定是機場服務人員，回傳的 `teamId` 為空。工作資料夾是資料目錄的 `airport/`，可用讀寫檔案、網路搜尋和執行指令；指令沒有沙盒。指示只有固定規則和全域 `AGENTS.md`。`say`、`stop`、`read`、`rewind`、`handoff`、刪除和公司對話共用，`task-draft` 會拒絕 |
| `POST /chats/:id/change` | 回答對話的修改確認（`approve`、可選的 `note`；內容在 `chat.change`），員工接著回覆。等待確認時改用 `say` 發言視為拒絕 |
| `PATCH /chats/:id/title` | 改對話名稱（`title`）：多個空白合成一個，最多 80 字，空字串清除名稱、改回顯示第一則訊息。手動取的名字不會被自動命名蓋掉 |
| `PATCH /chats/:id/pin` | 釘選或取消釘選對話（`pinned`）：釘選的對話記下 `pinnedAt`，在列表排最上面；已經釘選的再釘一次不改時間 |
| `PATCH /chats/:id/mind` | 更換機場對話下一次回覆的 `model` 和 `effort`；回覆中或公司對話會拒絕 |
| `POST /chats/:id/read` | 標記已讀，清除對話的 `unread` |
| `POST /chats/:id/question/skip` | 略過等待中的 `ask_user`：清除 `chat.question`，不喚起員工；這次提問的工具結果記為使用者略過，員工在下一則訊息時讀到。回覆中或沒有提問時不做事 |
| `POST /chats/:id/rewind` | 收回第 `index` 則使用者訊息和它之後的所有內容，並中斷回覆；資料夾裡的改動不會還原 |
| `POST /chats/:id/handoff` | 把對話複製到第 `index` 則訊息為止，交給同公司的員工 `replicaId`（原本的員工就是單純複製；機場對話傳空字串），回傳新對話；從員工訊息複製會保留到該段回覆結束，只有正在寫的那段回覆不能複製。交給別人時新對話的 `handoffs` 記下從哪則訊息起換人（`before`、`replicaId`、`name`），接手的員工會被告知前面哪些回覆不是自己寫的；員工離開公司後，對話仍可交給別人 |
| `POST /chats/:id/task-draft` | 把對話整理成任務的 `title` 和 `description`，不會建立任務；會議由這一輪能對外動作的人整理 |
| 會議 | 對話有 `guests` 就是會議，最多 6 位員工。`say` 的 `mentions` 是這則訊息要給誰（員工 id，依序回覆），不在對話裡的人會被邀請加入；沒有 `mentions` 時所有人依序回覆，主持人最後。每人用自己加入時的模型，看得到前面的人說了什麼，但看不到別人用的工具。對外動作（建立或修改任務、藍圖、流程、`ask_user`）每輪只給一人：單獨被提及的人，否則是主持人。訊息的 `by` 是誰說的，`chat.speaker` 是這一輪正在或最後回覆的人，`chat.next` 是還沒輪到的人。`stop` 會停掉整輪；某人失敗時下一位照常回覆。從會議交給主持人是複製整場會議，交給其他人就變成和那個人的一對一對話 |
| `PATCH /chats/:id/chair` | 把會議的主持人換成來賓 `replicaId`，原主持人變成來賓；回覆中會拒絕 |

對話分頁是選用協定，不改 SQLite 紀錄。`GET /world?chats=paged` 和 `GET /events?chats=paged` 的對話只有摘要，`messages` 為空陣列；`history` 提供總數 `count`、版本 `version`、列表／通知預覽和教學狀態。沒有參數的舊 API 仍回傳全文。建立公司／機場對話與 `handoff` 也可加 `?chats=paged`，避免回傳整段複製歷史。

`GET /chats/:id/messages?before=N&limit=100&version=V` 回傳 `[start, before)` 的訊息、`start`、`total`、`version`，以及範圍內交接與加入紀錄；`before` 為不含在本頁內的原始訊息位置，`limit` 必須是 1–100（預設 100）。分頁交接紀錄的 `to` 是接手者名稱。版本不符回 `409 conflict`，參數不合法回 `400 invalid_request`，對話不存在回 `404 not_found`。省略版本可讀取當下的範圍，但跨頁應傳版本以防收回／修改造成混用。

摘要更新帶 `previous` 與 `changedFrom`，表示從哪個歷史版本、哪個位置開始改變；前端只在版本連續時重用未變前綴，再分頁取得變更尾端。未讀、名稱等變動不改歷史版本。重連丟棄前端分頁並重新讀取最新一頁。`rewind`、`handoff` 的 JSON 可帶 `version`，伺服器在修改鎖內檢查，不符就拒絕；舊呼叫不帶版本仍維持原行為。這減少前端傳輸與保留；畫面用的公開訊息仍完整保留在後端記憶體。

任務與對話的 `images`、`files` 都是 `{ "name": "檔名", "url": "…" }` 陣列，合計最多 6 個。`images` 接受 PNG、JPEG、GIF、WebP，每個最大 3.75MB；先上傳後使用附件網址，並帶上 `mimeType`（例如 `image/png`）。舊的 data URL 仍可送出。`files` 接受一般檔案，每個最大 25MB：`url` 是上傳後拿到的網址；舊資料的 data URL 仍可讀取，每個最大 3.75MB，省略 `files` 也可以。只有附件、沒有文字的對話也能發送。

圖片與上傳的檔案存於資料目錄的 `cache/attachments/uploads/`，內容相同只留一份；目前刪除任務或對話時不會清掉附件。公開對話與模型歷史只留圖片參照，送模型前才讀回原始圖片。啟動時會將既有內嵌圖片存成附件後更新紀錄，不刪除訊息或原圖；備份必須包含整個資料目錄，尤其是這個附件資料夾。新版紀錄不應交給不支援圖片參照的舊版後端讀取。

一般檔案另外存於資料目錄的 `attachments/<task-or-chat-id>/`，不會寫入或提交到公司專案。員工會收到檔名、絕對路徑和文字預覽（最多 50KB），可用藍圖允許的讀檔工具繼續讀取；二進位文件須使用可用的命令與解析工具，沒有內建 PDF／Office 轉換。介面支援下載、移除待送附件、複製任務附件及收回訊息後重新編輯附件。

## 員工的管理工具

任務中的員工、公司對話的員工和機場服務人員，可以用工具讀取任務、藍圖、任務藍圖、模型供應商和員工，並新增或修改。能用哪些工具由藍圖勾選的工具決定，藍圖可選的工具仍是原本四個；實作在 `internal/usecase/manage.go`。

| 藍圖勾選 | 可使用 |
|---|---|
| `read_file` | `list_tasks`、`read_task`、`list_blueprints`、`read_blueprint`、`list_workflows`、`read_workflow`、`list_employees`、`read_employee`、`list_companies`、`read_company`、`list_providers`、`read_provider`、`read_chat` |
| `write_file` 或 `run_command` | 上面的讀取工具，加上 `create_task`、`update_task`、`save_setting` |
| `web_search` | 沒有額外工具 |

機場服務人員四個工具都有，所以擁有全部能力。內建的 15 個藍圖都有讀寫能力。任務藍圖的「開會討論」步驟只有讀取工具。沒有刪除工具。錯誤和拒絕都以工具結果回傳給模型。

- **列出與讀取**：`list_*` 只回傳分辨用的欄位：`id` 和 `name`；`list_tasks` 是 `id`、`number`、`title`、`stage`、`status`。機場服務人員呼叫時，`list_tasks` 和 `list_employees` 多一個 `teamId`。細節和修改要用的 `version` 用對應的 `read_*` 帶 id 讀一項，看不到的項目（別家公司的任務、員工、公司，員工的自訂藍圖、隱藏的藍圖和任務藍圖、機場服務人員的藍圖）和不存在的一樣回 `no <種類> <id>`。
- **讀任務**：`read_task` 帶 `task_id`，先回任務細節（說明、步驟和人員、負責人、來源等），再列每個步驟各次執行的狀態和交接標題，最後是任務對話：負責人主導的任務從最新的往前放，預設 30 則（`limit` 最多 100），整次回傳不超過 50KB，放不下時附上 `before=<編號>`，帶 `before` 只回更早的對話；單一則比整次上限還大才截斷，說明超過 32KB 也會截斷。舊制任務沒有任務對話，會直接說明。不含步驟的指示和執行紀錄。
- **讀對話**：`read_chat` 用對話 ID（對話下方可複製，例如 `chat-805`）讀整段對話：誰說了什麼、員工跑了哪些工具，由舊到新，每次最多 50KB，用 `offset`、`limit` 往下讀。任何員工都能讀任何公司和機場的對話，不受下面的公司範圍限制。
- **範圍**：公司的員工只能讀取、建立、修改自己公司的任務，也只列得到、只能雇用和修改自己公司的員工；機場服務人員可以跨公司，`create_task` 和 `save_setting` 雇用員工時要帶 `team_id`。藍圖、任務藍圖和供應商由所有公司共用，修改會影響每間公司。
- **`save_setting`**：藍圖、任務藍圖、供應商和員工共用這一個工具，參數只有 `target`（`blueprint`、`workflow`、`provider`、`employees`）、`action`（`schema`、`save`）和 `data`。`action: "schema"` 只回傳該目標的完整規則與 `data` 的 JSON Schema（含機場服務人員雇用時要帶的 `team_id`），不改任何東西、不出確認卡；`action: "save"` 把 `data` 交給原本的寫入邏輯，以下各目標的規則不變。四個目標的長說明不放在工具清單裡，工具清單不會因此變動，供應商的前綴快取和 Claude 訂閱子程序都不受影響。舊版的 `save_blueprint`、`save_workflow`、`save_provider`、`save_employees` 已不再提供，但升級前存下、還在等同意的確認卡仍能照常同意或拒絕。會議中只有這一輪的行動者能用 `save_setting`（含 `schema`）。對話裡新增的項目釘在 `save_setting` 那一行工具列下。
- **直接生效**：新增藍圖、新增任務藍圖、新增供應商、雇用員工、`create_task`、`update_task`。`update_task` 不用確認是暫定做法：舊內容會被直接蓋掉，員工也能換掉負責人和節點員工。正在執行的工作不受影響，之後的步驟會看到新內容。負責人主導且已開始的任務只有使用者能改，`update_task` 會被拒絕。
- **要確認**：`save_setting` 的 `data` 帶 `id` 時（修改藍圖、任務藍圖、供應商或員工），包括員工修改自己用的藍圖。後端先檢查內容並算出差異，然後暫停，同意前不會寫入。任務的子任務進入等待回覆（`review.kind` 為 `change`），對話則是 `chat.change`；兩者都會保存，重新啟動後還在。同意或拒絕都會回傳給模型，模型接著工作。內容沒有差異時不會暫停。同一輪在這個呼叫之後的工具不會執行，模型會收到 `interrupted`。
- **不能修改**：`preset-` 開頭的內建項目和來源帶來的（id 含 `--`，例如官方的 `team-work--assistant`）項目（要新增一份自己的）、Git 來源的藍圖。修改要帶 `read_*` 回傳的 `version`，不符就拒絕；等待確認期間內容被改過或刪除時，同意也不會寫入，模型會收到原因。
- **設定檔**：寫入藍圖、任務藍圖和供應商的規則和介面相同：有外部修改尚未載入時回傳 `conflict`。
- **生效範圍**：任務建立時留一份任務藍圖，修改共用流程不影響進行中的任務。藍圖不同：同意後正在進行的步驟不變，但每次開始步驟都讀最新藍圖，所以同一任務之後的步驟會用新藍圖。
- **`create_task`**：帶標題、說明，以及已存的任務藍圖（`workflow_id`）或只給這個任務用的流程（`workflow`，格式同 `save_setting` 的 `workflow` 目標，不會加進任務藍圖列表，沒給名稱時用標題），兩者擇一，立即建立，不需要確認；任務和使用者建立的一樣留在待辦（`paused: true`、沒有 `pausedAt`），等使用者按開始（`POST /tasks/:id/resume`）。內建流程的步驟沒有指定員工，有步驟沒有人、或沒帶 `owner_id`（沒有負責人的任務無法開始）時會失敗並列出缺的部分，模型應該問使用者後再用 `staff` 和 `owner_id` 重試；負責人用 `create_task` 時負責人預設是自己，不受這條影響；模型自己填人選時後端無法分辨。
- **連鎖深度**：任務中的員工建立的任務，深度是來源任務加 1，最多 3 層（`maxTaskDepth`，暫定值），超過就拒絕並告知模型。從對話建立的任務深度是 0。同時執行的任務數量沒有限制。
- **藍圖（`blueprint`）**：模型不能設定外觀，新藍圖的外觀取自 `presets.json` 的 `looks` 之一。技能用 Git 來源時不會在儲存當下解析 commit，執行時才取 `origin/HEAD`，也不會套用 `ref`；要固定版本請呼叫 `POST /blueprints/:id/update`。
- **任務藍圖（`workflow`）**：`nodes`、`edges` 是完整的新清單，已存在的節點 id 沒帶的欄位保留原值。模型不指定座標，新節點由後端排版。有迴圈等無效內容會被拒絕。
- **供應商（`provider`）**：新增時帶 `name`、`kind`、`api_key`（`compatible` 另帶 `base_url`），和介面新增一樣先向供應商查模型清單，Key 或網址錯誤就失敗。修改可改 `name`、`base_url`、`api_key`、`prices`（`prices` 是整份取代），不能改 `kind` 和登入方式；查模型清單在送出確認卡之前做；但只改 `base_url` 而沿用已存的 Key 時，確認前不連新網址，同意寫入後才用已存的 Key 到新網址重新讀模型清單。確認卡列出名稱、網址、Key 最後 4 碼、價格和模型清單的差異。新的 Key 在等待確認期間只放在記憶體，不寫進確認卡和狀態檔，所以重新啟動後同意會失敗並告知模型。訂閱登入要開瀏覽器，工具做不到：可用 `login: subscription` 新增，再請使用者到設定頁登入。`read_provider` 只回傳 Key 最後 4 碼。
- **員工（`employees`）**：`employees` 陣列一次處理多位。沒有 `id` 是雇用，要帶 `name`、`blueprint_id`、`model`，`effort` 沒給用 `default`，立即生效；有 `id` 要帶 `read_employee` 回傳的 `version`（只由名字、藍圖、模型、思考等級算出，記憶變動不影響），可改 `name`、`blueprint_id`、`model`、`effort`，同一次呼叫的修改合成一張確認卡，每行標出是哪位員工。任何一項檢查不通過就全部不寫入，包括雇用。同一次呼叫有雇用又有修改時，雇用先生效，使用者拒絕修改也不會撤銷雇用，模型在收到同意或拒絕時一併得知雇了誰。不能設定外觀、自訂藍圖，也不能解雇。`read_provider` 會列出每個模型的思考等級。
- **請使用者輸入答案**：`ask_user` 一定要有選項，所以需要使用者打字的答案（例如名字、API Key），員工會在回覆裡直接問。輸入的內容和一般訊息一樣，會留在對話紀錄並交給模型；員工呼叫 `save_setting` 新增供應商時，對話裡顯示的工具參數只有 Key 最後 4 碼，但使用者打的那則訊息仍是全文。

## 唯讀腳本工具 exec（實驗性）

偏好 `codeMode` 開啟時，員工多一個 `exec` 工具：模型寫一段 JavaScript（函式本體，可 `return`），在純 Go 的直譯器（[goja](https://github.com/dop251/goja)）裡同步呼叫 `tools.<名稱>(參數)`，拿到 JSON 物件或陣列，在腳本內篩選、統計，只有 `text(...)`（`console.log` 相同，非字串轉成 JSON）寫出的內容和 `return` 的值（JSON）交回模型。工具回傳的中間資料不進對話紀錄。實作在 `internal/codemode/` 和 `internal/usecase/codemode.go`。

- **誰有**：任務步驟、討論步驟、負責人、負責人召開的會議、公司和機場的對話，只要當下有下列任一工具就有 `exec`；藍圖沒勾 `run_command` 的唯讀員工和討論步驟也有。每次呼叫模型前（包括同一輪的下一次、重試和整理摘要後重送）都重新讀偏好，所以切換後下一次呼叫就生效；同一次回覆裡已發出的 `exec` 照該次呼叫時的工具清單執行，關閉後模型再送 `exec` 會收到 `unknown tool exec`。Claude 訂閱的工具清單因此改變時，子程序以 `settings_changed` 重開，不沿用舊的 `--resume` 紀錄。
- **能呼叫什麼**：只有當下已獲准、且列在白名單裡的唯讀工具：`read_file`（只讀文字檔，圖片請直接用 `read_file`）、`semantic_search`（語意搜尋開著時）、上表 `read_file` 那一列的讀取工具，負責人和負責人主導任務步驟的 `read_step`，負責人的 `read_task_history`、`read_task_entry`，以及有網路搜尋權限時的 `web_search`、`web_fetch`（與直接呼叫共用同一個佇列、限流冷卻和內網阻擋）、有記憶工具時（公司任務步驟、負責人、公司對話；機場和討論步驟沒有）的 `search_memory`（一樣只搜該公司和自己的筆記）、對話裡有的 `read_terminal`（公司對話讀公司的、機場對話讀機場的）。寫入、指令、提問、記住或刪除筆記和需要確認的工具一律不在裡面。`exec` 的說明會依當下可用的工具產生 TypeScript 宣告，沒列出的工具在腳本裡是 `undefined`。讀取範圍、公司範圍與直接呼叫完全相同：`read_file` 一樣只讀 work tree 和原本允許的資料夾，`list_tasks` 一樣只列自己公司的任務，`read_provider` 一樣只有 Key 最後 4 碼。
- **回傳格式**：`read_file` 回 `{path, startLine, endLine, totalLines, truncated, content}`（`content` 不帶行號，截斷時從 `endLine+1` 續讀）；`semantic_search` 和 `list_*`、`read_blueprint`、`read_workflow`、`read_employee`、`read_company`、`read_provider` 回與直接呼叫相同的 JSON；`read_task` 回 `{id, number, title, teamId?, stage, status, text}`，`read_chat` 回 `{id, title, teamId?, total, text}`，`read_step` 回 `{subId, taskId, nodeId, replicaId?, status, text}`，`read_task_history` 回 `{taskId, text}`，`read_task_entry` 回 `{activityId, text}`，`web_search`、`search_memory`、`read_terminal` 回 `{text}`，其中 `text` 是直接呼叫看到的全文。`search_memory` 每頁回傳最多 5 筆；若有更多結果，以相同的 `query` 及回傳提示中的 `offset` 續查；`web_fetch` 回與直接呼叫相同的 JSON（`next_offset` 讀完時是 `null`）。工具本身的錯誤（找不到、參數錯、路徑不允許）在腳本裡是可以 `try/catch` 的 `Error`。
- **上限**：每次 `exec` 最多 60 秒、呼叫工具 64 次、輸出 2000 行或 50KB。逾時、按下停止、超過次數或輸出、負責人用完額度時，腳本立即中止，`try/catch/finally` 攔不住，之後的工具呼叫和輸出都不再進行。失敗回 `exec failed (<原因>): <訊息>`，原因是 `invalid_arguments`、`timeout`、`call_limit`、`output_limit`、`owner_limit`、`script_error`（附行、欄），已有的輸出接在 `Output before the failure:` 後面；訊息最多 20 行或 2KB，整段失敗結果同樣不超過 2000 行或 50KB（超出時截掉輸出的尾端）。`return` 值或丟出的值在轉成文字時（`toJSON`、`toString`）仍受同樣的時間與停止限制；轉文字用的是腳本開始前的 `JSON.stringify`、`String`，腳本換掉它們也沒有影響。按下停止時這一輪照常結束，不寫工具結果。沒有輸出時回 `(no output)`。
- **平行查詢**：`parallel([{tool: "read_file", args: {...}}, ...])` 同時執行一批互不相依的呼叫（一次最多 8 個同時跑），依輸入順序回傳 `{ok: true, value}` 或 `{ok: false, error}`，單一呼叫自己的錯誤（找不到、參數錯）不會丟出、也不影響其他項；格式錯誤（不是陣列、未知工具、參數不是物件）會丟出可攔截的 `TypeError`。批次裡每一項都算一次呼叫，在任何一項開始前一起預留 64 次上限和負責人額度，超過就整個腳本中止、一項都不執行；逾時或按下停止也立即中止整批，還在排隊的項目不再開始。預留的額度照算，但紀錄裡的次數只算真正執行的呼叫。工具只在背景平行執行，直譯器本身只在原本的執行緒操作。原本的 `tools.<名稱>(參數)` 同步寫法不變。
- **負責人的 32 次**：`exec` 本身算 1 次，腳本裡的每次工具呼叫在執行前再算 1 次；第 33 次不執行並以 `owner_limit` 結束腳本，同一則回覆中 `exec` 之後的工具回 `owner tool limit reached; not run`，這一輪隨即停下等使用者決定，不再呼叫模型。腳本剛好用完 32 次而正常結束時也一樣：同一則回覆的下一個工具不執行、回同樣的訊息，這一輪停下等使用者決定。
- **不是資源隔離**：沒有記憶體上限，腳本在 60 秒內可以配置大量記憶體。工具交回腳本的資料不一定受 50KB 限制：`read_file`、`read_task`、`read_chat` 有上限，`list_*`、`read_blueprint`、`read_workflow` 等沒有；只有交回模型的輸出受 2000 行／50KB 限制。只在使用者開啟偏好時提供。
- **紀錄**：任務、對話和合併紀錄裡，`exec` 不顯示程式碼。執行前的那一行是從程式碼猜的預覽，只列腳本裡寫明的可呼叫工具名稱和字數，例如 `exec list_tasks, read_task (312 chars)`，用了 `parallel` 時是 `exec parallel: read_file, web_search (…)`（工具名稱也從 `{tool: "<名稱>"}` 找，動態組出的名稱看不到）；任務步驟和對話在執行後再加一行實際結果，例如 `ran by exec: list_tasks ×1, read_task ×3, in 1 parallel batch`，失敗時接 `(failed: <原因>)`，只算真正執行過的呼叫（含動態名稱）。模型自己的對話歷史保留完整參數。`backend.log` 每次記一筆 `codemode_done`（info）或 `codemode_failed`（warn），欄位有 `source`（`step`、`talk`、`owner`、`meeting`、`chat`）、`task`、`chat`、`replica`、`calls`、`parallel`（呼叫 `parallel` 的次數）、`tools`（如 `list_tasks:1,read_task:3`，含 `parallel` 裡的呼叫；只算真正執行過的，被額度擋下或批次中止時還沒開始的不算）、`ms`、`out_bytes`、`out_lines`，失敗另有 `reason`、`line`、`column`；不記程式碼、參數、結果或錯誤訊息原文。

## 訂閱登入

用 `{"login":{"kind":"subscription"}}` 建立供應商後再登入，只有 `anthropic` 和 `openai` 可以。登入狀態在供應商的 `auth.signedIn`，進行中或失敗的登入在 `auth.login`，都會透過事件更新。啟動時和重新讀取模型清單時，供應商回報登入已失效就會改成未登入；網路等暫時性的錯誤不會。

| 方法與路徑 | 說明 |
|---|---|
| `POST /providers/:id/login` | 開始登入（`method`: `browser` 或 `device`），回傳使用者要做的事 |
| `POST /providers/:id/login/paste` | 瀏覽器回不來時，貼上它停留的網址（`value`） |
| `DELETE /providers/:id/login` | 取消登入 |
| `POST /providers/:id/logout` | 登出 |
| `GET /quotas` | 各供應商的額度，以供應商 id 為鍵：訂閱回報 `fiveHour`、`weekly`（已用 %，0–100）與 `fiveHourResetAt`、`weeklyResetAt`（重置時刻，Unix 秒），來自 Claude Code 與 ChatGPT 的非公開用量端點；API Key 只有 OpenRouter（金鑰自身的額度上限）和 DeepSeek 回報 `balance` 與 `currency`。查不到的欄位或供應商不出現 |
| `POST /providers/:id/models` | 重新取得模型清單 |
| `GET /usage?since=&offset=` | 模型用量統計：`since` 是起始時刻（Unix 秒，0 為全部），`offset` 是時區（比 UTC 快幾分鐘）。回傳總計 `total`、依供應商再依模型的 `providers`（Token 多的在前）和逐日的 `days`（含沒有用量的日子；每天的 `parts` 是各 `providerId` 與 `model` 的 `tokens`）；每筆都有 `calls`、`input`（含快取）、`output`、`cacheRead`、`tokens`（不含快取讀取）、`costUsd` 和 `unpriced`（沒有價格的呼叫數）。每次呼叫模型時記在 `data.db` 的 `usage` 表，費用照當時的價格算；上線前的用量沒有記錄 |

- **ChatGPT（`openai`）**：以 Codex CLI 的方式走 OAuth。`browser` 會在伺服器這台電腦打開登入頁，並用 `127.0.0.1:1455` 等它回來（這個連接埠被占用時可以貼網址）；`device` 回傳一組代碼。Token 存在 `data.db` 的 `secrets` 表，到期前自動更新。
- **Claude（`anthropic`）**：透過本機的 Claude Code（`claude` 執行檔），登入由它自己管，這裡不保存憑證。它用 `TEAM_WORK_HOME/claude` 當設定資料夾（環境裡原有的 `CLAUDE_CONFIG_DIR` 會被蓋掉），所以要在 Team Work 裡另外登入一次，和終端機裡的 `claude` 互不影響；用下面的 `/claude-code` 檢查、安裝和登入。已有的 Claude 供應商呼叫 `POST /providers/:id/login` 時先檢查，沒登入就執行 `claude auth login --claudeai` 開瀏覽器，與 `/claude-code/login` 一次只能跑一個。登出只影響這個供應商，不會登出 `claude`。可用 `MHO_CLAUDE_EXECUTABLE` 指定執行檔。設定了 `ANTHROPIC_API_KEY` 等環境變數時會拒絕執行，避免請求被轉到別的帳務。Claude 自己的工具全部關閉，只會用這裡提供的工具。
- 訂閱的模型 id 有前綴（`openai-codex/…`、`claude-code/…`），不會和同名的 API Key 模型混淆。
- **生圖**：偏好 `imageProvider` 指向一個已登入的 ChatGPT 訂閱時，所有員工（含 Claude 員工和機場服務人員）在任務和對話裡都多一個 `image_gen` 工具；討論步驟沒有。它呼叫 ChatGPT 後端的 `/codex/images/generations`（有來源圖時改用 `/codex/images/edits`），模型是 `gpt-image-2`。參數是 `prompt`、可選的 `images`（來源圖，1–5 張 PNG／JPEG／GIF，每張最大 5MiB）、`output_path`（工作目錄內的 `.png`，不覆蓋已有檔案；省略時存到 `generated-images/<隨機>.png`）、`transparent_background` 和 `size`（`WIDTHxHEIGHT`，最多 2000 萬像素；省略時 ChatGPT 送 `auto`，自架供應商不送、用伺服器的預設值；gpt-image-2 的規則是 16 的倍數、比例不超過 3:1、最大 3840x2160）。回傳的圖最大 96MB，每張圖最多等 15 分鐘；自架供應商的請求不設回應標頭逾時，因為 sd-server 這類伺服器畫完整張才回應。在對話裡，每張生成的圖會另存一份到上傳附件，附在一則 `from: tool` 的訊息（`text` 是檔案路徑，`images` 是這份副本；超過 25MB 的圖改存給模型看的預覽），之後資料夾裡的檔案改掉或刪掉，對話仍看得到。自架 OpenAI 相容供應商若在 `/models` 的 `capabilities` 陣列列出 `image_generation`，也可選該模型：使用它的 API Key 呼叫 `/images/generations`，只支援文字生成 PNG（`b64_json`），不提供改圖或 GIF。只宣告生圖而沒有 `chat` 的模型不列在員工選單。該供應商被刪除或改成不能生圖時，設定會清空。
- 訂閱不是按 token 計費，所以費用記為 0，**費用上限對它無效**；消耗的 token 數照常記錄。

Claude Code 的設定：

| 方法與路徑 | 說明 |
|---|---|
| `GET /claude-code` | 檢查是否安裝、版本、是否已登入訂閱，以及可用的模型 |
| `POST /claude-code/install` | 下載並執行 [Anthropic 的安裝程式](https://code.claude.com/docs/en/install)（`curl -fsSL https://claude.ai/install.sh \| bash`）。要帶 `{"consent":true}`，表示使用者同意了；已安裝時不會重裝 |
| `POST /claude-code/login` | 執行 `claude auth login --claudeai`，會開瀏覽器，完成後才回應 |

後兩個會等到做完才回應（安裝最多 10 分鐘、登入最多 15 分鐘），一次只能跑一個；用戶端中斷請求就會停止它們。

## 語言

給使用者看的訊息和錯誤，寫入當下依 App 語言產生，以繁中為 key，英文在 `internal/i18n/en.go`；已寫入的紀錄不會改變。繁中文字都要經過 `i18n.T` 或 `model.Errorf`，測試會檢查是否都有英文。給員工的固定指示和交接內容一律是英文，不經過這裡。

## 預設內容

App 帶的十二個員工藍圖（通才、功能規劃、通用工程師、研究員、寫手、媒體設計師、介面設計工程師、審查與測試、前端工程師、後端工程師、SRE 工程師、Poteto）和四條任務藍圖（「一般任務」「修 Bug」「功能開發」「程式審查」）來自官方來源 [Team-Work-Source](https://github.com/yanun0323/Team-Work-Source)，見下方「官方來源」。真正內建的只剩機場服務人員專用的 `preset-airport`（設定頁看得到，但不能拿來新增員工，`list_blueprints` 也不列，`read_blueprint` 也讀不到），和 App 自己寫的固定文字（「整理需求」「驗收」範本、討論步驟的指示、員工自己做的藍圖可用的外觀），各語言都在 `internal/usecase/presets.json`。`preset-` 開頭的 id 不存進設定檔，也不能修改或刪除；世界資料裡是目前語言的版本，員工收到的一律是英文。自訂項目不能用這個開頭的 id。舊版內建的藍圖（例如 `preset-assistant`）不會自動換成官方來源的那份。

員工的藍圖不存在時（舊版內建的、來源不再帶來的、檔名改了或手動改了員工檔），設定照常載入，員工保留原樣：前端標「藍圖已不存在」，他負責的步驟開工時直接停下來問使用者（`ReviewFailed`，不重試），對話回覆也會失敗，都說明要編輯這位員工重新選擇藍圖。來源更新時拿掉某個藍圖，用它的員工仍會改成自訂設定（見 `putSourced`），不算在內。

任務藍圖由所有公司共用，任務開始時留一份，之後改任務藍圖不影響它。任務藍圖不指定員工，由每個任務決定。

## 官方來源

`team-work` 是固定 id 的 Git 來源，指向 `https://github.com/yanun0323/Team-Work-Source`，每個世界都有（設定檔沒有就補上），預設自動套用更新，不能刪除（`DELETE /sources/team-work` 回 409）。它帶來的藍圖和流程 id 是 `team-work--<檔名>`，所以每台電腦都一樣。App 不內附它：一開始沒有版本，伺服器啟動後檢查一次時下載，之後和其他 Git 來源一樣，每小時檢查。檢查時，新版要下載並讀完才會換過去，讀不到就留在原本的版本、記下錯誤；正在用的版本不在 `cache/repos/` 時（快取被刪掉），即使沒有新版也會重新下載。這兩條對所有 Git 來源都一樣。測試和模擬模式讀 `internal/usecase/testdata/official/` 那份，`make official-source`（`REF=` 可指定分支或 tag）從 GitHub 更新它。

來源的 YAML 裡，員工藍圖的 `name`、`prompt`、`comment`，以及流程和每個節點的 `name`、`prompt`，可以寫一段文字，也可以寫 `en`、`zh`、`zh-Hans`、`ja`、`ko` 對文字的對照；其他語言代碼或不是文字時，該檔案列在來源的讀取問題裡。世界資料用目前語言，沒有就用英文，再沒有就用檔案裡第一個；給員工的角色說明和流程（任務的那份也是）有英文就用英文。任務留的流程副本換語言時，只換名稱仍是來源寫的那幾個節點。

員工藍圖和流程的檔案可以寫 `order:`（任意數字，可以是負數或小數）決定在同一個來源裡的排列順序，小的排前面；沒寫的排在有寫的後面，彼此之間照目前語言的名稱排序。複製出來的流程和員工因來源拿掉藍圖而改成的自訂設定，都不帶 `order`。

來源的 YAML 裡 App 不認識的欄位（包括技能來源和節點裡的）直接略過，其餘照常讀取，所以來源可以先寫給較新的 App 用的欄位，不會讓舊版 App 整份讀不到。認識的欄位寫錯（例如 `tools` 不是清單、不認識的工具或語言代碼）仍會讓該檔案列在讀取問題裡。

偏好 `codexSkills`、`claudeSkills` 關掉時，所有藍圖都不讀 `~/.codex/`、`~/.claude/`（和它們底下的資料夾）的技能，藍圖的技能清單不變，`GET /blueprints/:id/skills` 那一格是空的。

## 藍圖來源

從 Git 來的藍圖如果沒有寫 `prompt`，執行時會讀那個 repo 的 `AGENTS.md`；技能來自它的 `skills/`。

技能來源（Git 或本機資料夾）裡，有 `SKILL.md` 的資料夾就是一個技能。Git 來源可以用 `path` 指定 repo 裡的子資料夾，就從那裡開始找；貼上 `/tree/main/pstack` 這種網址時，第一段是版本，其餘是子資料夾。若起點本身有 `SKILL.md`，就只載入這個技能；否則先找 `skills/` 底下，找不到才從起點往下找；可以分類放（如 `skills/engineering/tdd/SKILL.md`），最多往下四層，會跟著符號連結，略過 `.` 開頭的資料夾和 `node_modules`，技能資料夾裡面不再往下找。`SKILL.md` 開頭設定區寫了 `disable-model-invocation: true` 的技能不列進員工的系統提示，只有使用者用 `$名稱` 點名時才交給員工。

## 負責人主導的任務

新建立的任務（含員工用 `create_task` 建立的）有 `orchestration: "owner"` 和 `coordination`；之前建立、沒有這個欄位的任務照下一節的舊方式執行到底，不會中途切換。

- **計畫與授權**：任務藍圖是開始時的計畫。負責人和流程上指派的員工就是使用者授權的名單（`coordination.authorization`）。負責人可以在名單內派工、改派、加步驟或拿掉沒執行過的步驟（`revise_plan`），每次改動都留紀錄與快照，`planVersion` 加一，只改這個任務的流程副本，不改共用的任務藍圖。要加入名單外的員工、增加預算或修改設定，要問使用者；使用者在 `PATCH` 裡加的人會加入名單。
- **負責人怎麼工作**：負責人是一位員工，用自己的模型，只有讀取工具和受檢查的調度工具（`read_task`（不帶 `task_id` 讀自己的任務：正式現況加上對話；帶 `task_id` 讀同公司的其他任務，和員工讀到的一樣）、`read_task_history`、`read_task_entry`、`read_step`、`dispatch_step`、`review_step`、`stop_step`、`return_step`、`answer_employee`、`message_step`、`hold_meeting`、`revise_plan`、`ask_user`、`record_task_fact`、`submit_complete`、`create_task`），不能改檔或執行指令。`message_step` 是插話：對正在執行的工作步驟說話，步驟不停下來，訊息存在 `taskLog` 等待，員工在下一輪工具結果之後讀到（只回文字、系統要催交接時也先送出；Claude 供應商把插話先送進正在等工具結果的程序再回工具結果，同一輪讀到，不重開程序），讀到不會喚起負責人，也不算進來回問答的次數；執行在讀到之前就交接、提問、停止或失敗時，對話留一行 `messageUndelivered`，並喚起負責人告知未送達。伺服器重新啟動時還沒讀到的插話留著，那次執行用 `dispatch_step` 帶 `sub_id` 接著做時一起送出。會議、排隊中、已停止或已交付的執行不能插話。`create_task` 只在使用者要求或同意時，把任務範圍外的工作開成同公司的新任務（留在待辦，負責人預設是自己，連鎖深度照員工的上限），並在對話留一行 `taskCreated`。負責人不能自己合併：使用者要合併時，`submit_complete` 帶 `ask_merge` 會送出 `merge` 類的問題卡，使用者選「合併」就直接開始合併，不再喚起負責人；這張卡不算擋住合併的未答問題，使用者再留言讓任務回到執行中時會一起收掉。`submit_complete` 的摘要就是給使用者的回報：成功後這一輪直接結束，不再呼叫模型。負責人這一輪的對話接近或超過模型上限時，保留喚起時的現況，把較早的工具往來整理成摘要再繼續。每次被喚起都先讀正式現況（目標、原始說明、授權、限制與決策、計畫、各步驟、未答問題）和喚起它的事件，舊紀錄用工具查。只有任務開始、使用者留言或回答、員工交接或提問、重試後仍失敗、會議結束、停止或退回完成、恢復時才喚起；同一任務一次只有一輪，處理中到的事件留到下一輪。使用者在負責人處理中留言或操作時，`controlVersion` 加一，負責人這一輪之後的改動都會被拒絕，再以新事件重來。
- **步驟**：員工照派工時的指示（`instruction`）工作，交接後等負責人審核（`ownerReview`），不會自動交給下一步；只有被接受的成果能當上游。派工時計畫裡排在前面的步驟要先有被接受的成果（`join: any` 的步驟只要一個），負責人沒指定上游時系統補上最新被接受的那次；要略過得先用 `revise_plan` 改計畫。計畫裡每一步都要有被接受的成果、沒有被拒收或停下未完成的執行，負責人才能提交完成，使用者才能合併。員工可以用 `ask_owner` 問負責人，用 `read_step` 讀同一任務任一次執行的指示和交接，執行紀錄要帶 `log: true`（或 `log_offset`）才分頁附上；派工時第一則訊息列出上游交接的執行 ID 和這一步以前跑過的幾次。`ask_user` 和修改確認只有使用者能回答，顯示在 `coordination.questions`。同一任務的工作步驟一次只有一個在寫 work tree，會議和負責人可以同時進行。工作步驟的對話接近或超過模型上限時，保留第一則訊息（指示和上游交接），把較早的內容整理成摘要接在後面，並以縮短後的對話繼續和保存，執行紀錄留一行說明；摘要用掉的 Token 算進這一步。
- **暫停與退回**：暫停立刻停止所有執行並阻止新派工，執行真的結束才把操作標成 `applied`；暫停時仍可和負責人討論（可開唯讀會議），但要使用者恢復才會繼續。退回選定的那次執行：任務暫停，該次執行標為 `superseded`，用到它的成果標成 `needsRevalidation`，建一個重做等使用者恢復。重做是新的對話：第一則訊息附上退回原因和上一次的完整交接（沒交接就說明它中途停止），並說明上次的成果已在 work tree，只改原因指出的地方（舊制任務的退回也一樣）。負責人用 `return_step` 退回時，建在它上面、還在做的工作步驟不會马上被停掉：系統用插話請它們立刻交接（`pendingSteer.system`，員工在這輪工具之後讀到），對話留一行 `returnWaiting`，等它們都不再工作（交接、提問、失敗或停止）才退回，交出的成果保留、標成 `needsRevalidation`。排隊還沒開始的直接停掉；等待的退回存在 `taskLog.returning`，等待中那一步不能再派工、負責人也不能提交完成。超過 5 分鐘還在等，系統直接問使用者（`returnWaitLong`，選項 `returnNow`、`waitMore`）。使用者暫停、費用到上限或伺服器重新啟動時，等待中的退回立刻執行；使用者自己退回同一步時，取代負責人那一筆。不會刪除紀錄、還原檔案或改寫歷史；停止也不會還原已改的檔案或外部操作。執行超過 30 秒沒結束，或伺服器重新啟動時正在執行，標成 `uncertain` 並問使用者，確認前不能恢復；使用者確認已停止或要重做後，等它的暫停、退回或停止操作才標成 `applied`。負責人處理失敗時留下一個失敗的 `retry` 操作，重試沿用同一個操作，成功標成 `applied`、再失敗就回到 `failed` 可再重試。
- **限制**：負責人的用量算進任務費用。達到上限、一輪呼叫超過 32 個工具、負責人和員工來回問答 8 次、退回 2 次，或步驟重試後仍失敗連續 3 次（不論是接著做還是重新派工）後，負責人停下來問使用者，使用者同意後才重新計算。
- **紀錄**：操作、待處理事件、計畫快照、原始說明和對話最新的幾則存在 SQLite 的 `taskLog` 紀錄，其餘對話存在 `taskActs`，都不放進世界快照。`taskActs` 和對話歷史一樣用到才讀，存好且負責人不在處理時就從記憶體釋放；舊版整段放在 `taskLog` 的對話讀到時會搬過去。計畫變更事件記下版本、新增、略過、改派（誰換成誰）和增減的依賴。負責人的模型歷史存在 `conv` 的 `owner:<任務 id>`；摘要裡截短的訊息可用 `read_task_entry` 讀全文與附件。

## 執行方式

以下是舊制任務的規則；負責人主導的任務照上一節。

- **起點與完成**：任務藍圖沒有固定的頭尾。沒有上游的節點都是起點，任務開始時同時啟動，各自直接拿到任務說明。所有實際啟動的支線都完成才進入等待合併，條件分支沒選到的不用等；`join: all` 的節點遇到確定不會啟動的上游時，把它當作已結清。負責人只代表誰對任務負責，不會自動接手任何節點。舊資料裡的 `kind: task` 讀入時當作工作節點。
- **退回**：只有一個上游、且該上游只交給這個節點的工作節點都可以把工作退回上游重做，執行時依任務藍圖的形狀判斷；起點和討論節點不能退回。舊資料裡節點的 `sendBack` 仍讀得進來，但不再使用，讀取時就丟掉。退回不會取消其他支線，一個任務最多退回兩次。多個終點時，等待合併的「退回」和合併由最後完成的終點決定，有上游的終點優先。
- **Work tree**：任務第一次開工時從目標分支開 `task/<編號>`，work tree 放在資料目錄。所有步驟共用它，每次交接自動 commit，同時進行的步驟會改到同一份檔案。這些 commit 一律用該資料夾自己的 git 身分（repo 設定，沒有就用全域；都沒有時 git 自己推斷），不寫員工名字或 Team Work 的網址，使用者專案的歷史不會出現 App 的痕跡。
- **合併**：使用者按合併後，先把目標分支合進任務分支（merge commit 的訊息照 git 自己的寫法 `Merge branch '<目標分支>'`，不出現 `task/` 分支），有衝突由負責人解；再以 fast-forward 更新目標分支，然後移除 work tree 與分支。目標分支所在的資料夾有會被覆蓋的未 commit 變更時，合併會失敗並回到等待合併；唯一的例外是 App 自己補進 `.gitignore`、使用者還沒提交的忽略規則：如果擋路的只有這幾行，App 會先把它們拿開、合併完再補回缺的部分，使用者自己在 `.gitignore` 的未提交改動仍會讓合併停下。取消或更換任務藍圖會直接刪除任務分支與 work tree。
- **失敗**：供應商暫時性錯誤先重試 3 次；之後依公司的「重試次數」重跑，再不行就等使用者選重試或略過。逾時（公司的 `timeoutMin`）同樣處理。
- **呼叫方式**：ChatGPT 訂閱和 OpenAI API Key 走 Responses API（`/codex/responses`、`/v1/responses`），`store: false`，每次送整段對話；系統提示放在 `input` 開頭的 developer 訊息，模型寫的訊息（含 `phase`）、工具呼叫（含參數原文）和推理原樣保存，同一個模型再原樣送回，讓快取從頭命中。不會推理的模型（`gpt-3`、`gpt-4`、`chat` 開頭或名稱含 `-chat`）不要求加密推理。Google 和相容 API 走 `/chat/completions`。ChatGPT 訂閱照 Codex 的做法送回 `x-codex-turn-state`：只在同一輪（送工具結果的請求）裡帶，新的一輪不帶。任務負責人每次被喚醒都用同一個 session `owner:<任務 id>`（`prompt_cache_key` 因此跨喚醒穩定，工具與系統提示的前綴快取可以命中），新的一次喚醒只有一則新的說明，不帶上一次的 turn state；Claude 訂閱遇到同一 session 的新對話時，直接關掉上一次的閒置程序並刪除它的續接紀錄，再開新的程序。API Key 的供應商共用一個連線池。任何供應商的回覆超過 5 分鐘沒有新資料就中斷，當作暫時性錯誤重試。
- **費用**：依供應商的 `prices` 計算。**沒設定價格的模型費用算 0，費用上限對它無效**，子任務 log 會提醒一次。
- **重新啟動**：進行中的工作回到佇列，從保存的對話接著做（負責人主導的任務改標成 `uncertain`，見上一節）。

## 思考等級

每個模型能選的等級預設由供應商回報，也可在 `provider.json` 的 `thinking` 手動設定：Claude 訂閱的 `supportedEffortLevels`、ChatGPT 訂閱的 `supported_reasoning_levels`、Anthropic API 的 `capabilities.effort`、相容 API 的 `effort.supported_levels`。回報的內容存在供應商的 `thinking`（模型 → 等級）。

員工預設是 `default`，也就是不送等級，交給供應商決定。不在可選清單的等級會被拒絕；換模型或重新取得清單後，原等級不再可選時會回到 `default`。

OpenAI 相容（`compatible`）供應商若沒有回報等級，提供 `none / low / medium / high / xhigh / max` 作為備用選項，並保留 `default`。有非空的回報或手動設定清單時，以該清單為準。`none` 明確傳送 `reasoning_effort: "none"`，`default` 不送欄位。備用清單不代表模型保證支援，API 拒絕時會回報錯誤，不自動降級。

## 尚未支援

- OpenAI、Google API Key 的模型清單沒有回報思考等級，所以只有 `default`；OpenAI 相容類型則使用上述備用清單。
- 訂閱額度（5 小時、每週）不會顯示；用完時子任務會失敗並說明。
- 藍圖本身是 Git repo 時不會自動更新，只能手動 `POST /blueprints/:id/update`；技能來源的自動套用設在來源上，新加入的 Git 來源預設開啟（`PUT /sources/:id/auto-apply` 可關掉）。
