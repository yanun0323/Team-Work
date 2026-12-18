// The help: a sheet over the middle of the map, pasted on and taken off like a drawer. Topics down the
// left; the one picked on the right, a picture of that part of the app over the words. As with the
// drawers, a click on the map or Esc puts it away.
//
// Each topic is written in two layers: first a few lines on what it is and when to use it, then the
// pitfall people hit most (fx-help-pit), if there is one, both shown on a white note; then the
// reference, one <dl> drawn in a dashed box. Leave out what the screen already makes plain and what is only decoration, and write a
// rule in one topic only.

import { lazy, Suspense, Children, isValidElement, useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { About } from './About'
import { usePaste } from './paste'
import { appLanguage, tr } from './core/i18n'
import { HELP_EN, type HelpTopic } from './HelpEn'
import { HELP_JA } from './HelpJa'
import { HELP_KO } from './HelpKo'
import { HELP_ZH_HANS } from './HelpZhHans'
import { GALLERIES, GALLERY_NAMES, Looks, SampleSheet, type Gallery, type Sample } from './HelpLooks'
import type { Locale } from './core/domain/types'

/** Each topic's screenshot: help/<set>/<topic>.jpg, the Chinese set or the English one, whichever reads closer. */
const SHOTS = import.meta.glob<string>('./help/*/*.jpg', { eager: true, query: '?url', import: 'default' })
const SHOT_SET: Record<Locale, 'zh' | 'en'> = { zh: 'zh', 'zh-Hans': 'zh', en: 'en', ja: 'en', ko: 'en' }

/** The help in every language but the Chinese below. */
const HELP: Record<Exclude<Locale, 'zh'>, Record<string, HelpTopic>> = { en: HELP_EN, 'zh-Hans': HELP_ZH_HANS, ja: HELP_JA, ko: HELP_KO }

const GROUPS = ['機場', '公司'] as const
type Group = (typeof GROUPS)[number]

interface Topic {
  id: string
  label: string
  /** The heading it sits under in the list; the first topics stand on their own. */
  group?: Group
  /** Its title on the page, when the label alone would be unclear. */
  title?: string
  /** What its screenshot shows. */
  alt: string
  body: ReactNode
}

const TOPICS: Topic[] = [
  {
    id: 'start',
    alt: '島上的兩間公司和機場，右上角是新公司、編輯地圖、語言、說明和個人檔案按鈕',
    label: '快速開始',
    body: (
      <>
        <p>Team Work 把每個專案當成一間公司，蓋在島上的一棟大樓裡。公司裡的員工是 AI agent，你在對話裡交代，他們直接在專案資料夾裡工作。</p>
        <ol>
          <li>在「機場 → 模型供應商」接上至少一個供應商，員工才有模型可用。</li>
          <li>按「＋ 新公司」，在地圖上選位置，再填專案資料夾、名稱和目標分支。</li>
          <li>在公司的「員工」頁籤新增員工：選一個員工藍圖和模型。官方來源帶來的藍圖可以直接用。</li>
          <li>在「對話」頁籤開新對話，交代要做的事；要好幾位員工一起討論，就開多人對話。</li>
        </ol>
        <p className="fx-help-pit">員工直接改你的專案資料夾，改動馬上生效，不會另開分支或副本。</p>
        <dl>
          <dt>缺了什麼</dt><dd>公司頁籤上方的紅色印章會告訴你先做哪一步，詳見「公司」。</dd>
          <dt>收起</dt><dd>按 Esc 或點地圖空白處，收起打開的公司、機場或說明。</dd>
          <dt>語言</dt><dd>按右上角的地球切換。</dd>
          <dt>個人檔案</dt><dd>按右上角你的頭像打開，列出你在這座島上的成就：使用天數、員工回話、對話、你說的話、Token、費用，和最常合作的前 5 名員工。按名字旁的「編輯」，左邊會打開角色頁，逐一挑髮型、鬍子、配件、上衣、下半身、鞋子和各部位的顏色，最後一格可以挑任何顏色，改了馬上存；名字也是你的島在別人機場塔台上的名稱。你的角色也走在自己的島上，晚上不回家；打開個人檔案時，鏡頭會照「自動檢視」的設定跟著你，角色照樣自己走動；按下 WASD 或按住左下角的按鍵，就改由你帶著走，比島民走得快一點（按住 Shift 用跑的）；一陣子沒按，角色又會自己走動。「自動檢視」關閉時不能走。個人檔案最下面的「島上建設」是島上公共設施的路線圖：已經長出來的顯示圖示和名字，還沒長出來的是問號；滑鼠移到格子上或用 Tab 停上去，會浮出長出它的條件和目前進度。按已長出來的那一格，鏡頭會移過去，再按一次回到跟著你。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'map',
    alt: '編輯地圖時，選取的公司跟著游標出現一塊虛線用地',
    label: '地圖',
    body: (
      <>
        <p>島上每棟大樓是一間公司，位置由你決定。用「＋ 新公司」蓋新的，用「編輯地圖」把現有的公司搬到別處。</p>
        <dl>
          <dt>移動視角</dt><dd>拖曳地圖，或用 WASD、方向鍵（按住 Shift 加速）；滾輪縮放，拉近時朝游標所在處，拉遠時以畫面中央為中心。</dd>
          <dt>選位置</dt><dd>虛線框跟著游標走，陸地或海上都能放；整塊用地要在目前陸地往外 32 格內，且不能重疊其他公司或機場，不行時框會變紅，點下去提示列會說明原因。白色格線和淡色底標出能放的範圍，綠色半透明的是會長出來的陸地。</dd>
          <dt>外觀</dt><dd>放好後先看到大樓的預覽，外觀是隨機的，可以擲骰子換一套。</dd>
          <dt>搬公司</dt><dd>按「編輯地圖」，點一間公司選取，再點新位置就搬過去；再點一次同一間取消選取。公園、山丘這些島上建設和人力資源署也能用同樣的方式搬；編輯地圖時建設上方會出現名牌，點名牌或那塊地都能選取。按「完成」或 Esc 結束。機場不能搬。</dd>
          <dt>跟隨民眾</dt><dd>在主畫面一段時間沒有點按、拖曳、縮放、按鍵或移動滑鼠，鏡頭會隨機挑一個人跟著走：預設僅挑島上的民眾；設定的「閒置鏡頭跟隨目標」改為「所有人物」後，也會挑辦公室裡的員工（他的大樓會切開，頭上顯示名字）。擋住他的大樓也會切開看得到裡面。這時點按、拖曳、縮放、按任何鍵或移動滑鼠都會取消（滑鼠輕輕碰到、或在別的 App 裡經過視窗不算），鏡頭回到原本的位置；點到的若是大樓、機場或按鈕，也會直接打開。每次挑的人都不一樣。等多久在設定的「閒置時跟隨民眾」選（預設 15 秒，可關閉）；關掉「地圖民眾」時，「僅地圖人物」不會跟隨，「所有人物」只會跟隨員工。</dd>
          <dt>解散或搬走後</dt><dd>只為那間公司長出來的陸地會變回海，其他公司或機場還用到的陸地留著。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'tower',
    alt: '打開的機場塔台：最上面是新增好友小島，下面是好友小島，每一列有頭像、狀態和前往按鈕',
    label: '機場塔台',
    body: (
      <>
        <p>機場塔台讓兩座小島配對，每座島是一台裝了 Team Work 的電腦。配對後可以從自己的島「前往」對方的島，直接操作那裡的公司、員工、對話和終端機；工作在對方的電腦上執行，用對方的模型供應商、藍圖和設定，你關掉 App 也不影響。</p>
        <p className="fx-help-pit">被操作的那座島要一直開著 Team Work：它一關，別座島就連不進去，島上的工作也會停。</p>
        <dl>
          <dt>新增好友小島</dt><dd>按「新增好友小島」，左邊打開的單子會馬上產生這座島的配對碼，複製給對方；也可以把對方的配對碼貼在下面，按「加入」。收到請求的那座島按「同意」才算完成。配對碼 10 分鐘後失效，關掉單子就不再等待。成為好友後，重開 App 或斷線都不用再配對。</dd>
          <dt>不開放、僅檢視、可操作</dt><dd>點好友小島那一列，左邊的單子裡有「是否對（對方名稱）開放我的小島」，決定對方能在你的島上做什麼：「不開放」擋在外面，「僅檢視」只能看，「可操作」也能下指令。剛成為好友時，雙方都是「僅檢視」。切到「不開放」或按單子右上角的垃圾桶移除好友，對方立刻被擋下。以前封鎖過的小島，單子上會標示「已封鎖」，按「解除封鎖」放行。單子最下面的「最近登島」列出對方最近 10 次來你島上的時間和待了多久。</dd>
          <dt>好友小島的列表</dt><dd>每一列最前面是對方的角色頭像，還沒收到時是黑底白色問號。好友正在你的島上時，狀態寫著「正在我的小島」、幾點登島和待了多久，並排在最前面；地圖上他們開著的公司或機場會框起來並寫上名字。訪客打開對話不會清掉你的未讀提示；只有你開放「可操作」的好友，在他自己島上的投影公司裡看過的對話例外。你的島在別人機場塔台上的名稱，就是你在個人檔案（地圖右上角的頭像）設定的名字，對方會看到這個名字和你的角色；同一個連線版本的小島才能互相前往。</dd>
          <dt>前往和回來</dt><dd>按「前往」會先確認能不能操作對方，可以就切到對方的島。左下角一直標示正在操作哪座島，按「回到自己的島」回來。在對方的島上點機場塔台，打開的是你自己的機場塔台。</dd>
          <dt>在對方的島上</dt><dd>介面設定和語言用你自己的。新增公司時，在畫面裡瀏覽對方電腦的資料夾。會在對方螢幕跳出視窗的功能（在 Finder 打開、開啟設定檔資料夾、用瀏覽器登入）不能用。</dd>
          <dt>版本</dt><dd>兩座島的 Team Work 不相容時不能配對或前往，畫面會寫明要更新哪一邊。</dd>
          <dt>投影公司</dt><dd>按「＋ 新公司」，在單子裡切到「好友的公司」，挑一座好友小島和它的一間公司，再選位置，那間公司就會投影在你的島上，不用前往就能直接打開。工作仍然在好友的電腦上執行，用對方的設定；外觀跟著好友那邊，不能換。投影的大樓是冷藍色、屋頂有天線，名牌前面是好友的頭像；對方只開放「僅檢視」時名牌加鎖，只能看；對方的電腦連不上時，大樓變灰、天線熄掉。投影公司等你回覆的對話也算進 Dock 上的數字。在投影裡看過的對話，你這邊就不再算未讀，有新回覆才會再亮；好友對你開放「可操作」時，他那邊的未讀也一起清掉，所以配對的是自己的另一台 Mac 時，兩邊會一致。可以用「編輯地圖」搬動；在「設定」頁按「移除投影」只拆掉你島上這棟，不影響好友的公司。別人來你的島上時，投影只是擺設，不能打開。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'airport',
    alt: '打開的機場：地圖上的機場和右邊的機場檔案',
    label: '機場',
    body: (
      <>
        <p>機場放著所有公司共用的東西：模型供應商、員工藍圖、來源、統計、終端機和設定，每一項在左邊「機場」底下有自己的說明。點地圖上的機場或它的名牌打開，鏡頭會拉近。</p>
        <p className="fx-help-pit">在這裡改的藍圖、來源和供應商，所有公司都會受影響。</p>
        <dl>
          <dt>機場的位置</dt><dd>機場固定在島上，不能搬，新公司也不能蓋在上面。</dd>
          <dt>先開哪一頁</dt><dd>在「設定」的「預設機場頁面」決定。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'company',
    alt: '打開的公司：左邊是剖開的辦公室，右邊是公司檔案的對話頁籤',
    label: '公司',
    body: (
      <>
        <p>一間公司對應一個專案資料夾和一個目標分支。點大樓、它的用地或名牌打開公司：右邊是公司檔案，頁籤有對話、員工、記憶庫、檔案瀏覽、終端機和設定；左邊的辦公室看得到員工，有工作的人坐在位子上。</p>
        <p className="fx-help-pit">缺了什麼時，頁籤上方會蓋紅色印章，對應的新增按鈕也會停用；照印章說的補上就會恢復。</p>
        <dl>
          <dt>印章：模型供應商</dt><dd>沒有，或無法使用：到機場新增、登入或重新取得模型。影響對話和員工。</dd>
          <dt>印章：員工</dt><dd>公司還沒有員工：先新增。影響對話。某位員工的模型失效時只會提醒，其他員工照常。</dd>
          <dt>印章：專案資料夾</dt><dd>找不到資料夾：放回原位。影響對話和終端機。</dd>
          <dt>沒有 git</dt><dd>這台 Mac 還沒有 git 時，整個 App 會停下來變灰，中間貼一張便條紙：按「安裝」，在 Apple 跳出的視窗裝好開發者工具，裝完就恢復。</dd>
          <dt>公司筆記</dt><dd>右上角釘著的便條紙，點開顯示 Markdown，點一下內容就能編輯，邊打邊存。存在專案資料夾的 <code>.team-work/NOTES.md</code>，不會自動 commit，也不會交給員工。</dd>
          <dt>換公司</dt><dd>打開時其他公司的名牌還在，點了直接換過去。</dd>
          <dt>先開哪一頁</dt><dd>在「機場 → 設定」的「預設公司頁面」和「自動切換預設頁面」決定。</dd>
          <dt>大樓</dt><dd>員工越多，佔地越大（最大 10×10 格）；目標分支的檔案越大，樓層越高（最多 10 層）；員工在對話裡回話越多（30、100、300、1,000、3,000 次），外觀裝飾越多：招牌、旗子、廣告看板、霓虹燈，最後是 LED 螢幕。</dd>
          <dt>島上建設</dt><dd>島上會照你用 Team Work 的情況自己長出公共設施：所有公司的員工在對話裡回話達到 100、1,000、10,000 次時，依序長出小型、中型、大型公園；使用滿 7 天長出五層高的小山丘，滿 30 天山頂蓋起石造觀景台，有石碑和望遠鏡（使用天數從第一次使用那天算起）；開過 20 個對話有噴水池，100 個時變成有木橋的湖；有 3 間公司時在海邊蓋起碼頭，5 間時港裡停了小船；使用滿 365 天，立起照實際時間走的鐘塔。每項第一次出現時佔一塊和公司一樣大的空地，之後在原地長大，不會縮回去；公司不能蓋在上面。碼頭一定在海邊，港口朝向外海，港口外的海面也不能蓋公司。想換位置的話，用「編輯地圖」搬；碼頭只能搬到港口朝得到外海的地方，會自己轉向。島上的人會去坐長椅、野餐、繞步道散步，爬上山丘眺望、看石碑、用望遠鏡看遠方、往噴水池丟硬幣、站在橋上看水、坐在碼頭邊把腳垂在水上釣魚，或抬頭看鐘；也會坐在海邊的草地或山頂上看風景。坐下來、看風景或發呆時，一待就是 10 到 20 分鐘；天黑要回家的人會先起身。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'about',
    alt: '問號介面的關於頁籤：相關連結、授權條款和版本號',
    label: '關於',
    body: (
      <>
        <p>主畫面右上角問號裡的「關於」頁籤有相關連結、授權條款、版本號和問題回報。這裡也說明怎麼更新和結束 App。</p>
        <dl>
          <dt>問題回報</dt><dd>在 GitHub 開新的 issue，內容已附上版本號；圖片請直接貼到 issue 裡。</dd>
          <dt>檢查更新</dt><dd>主畫面左上角時間下方是版本號。Mac App 開啟時和之後每小時自動檢查，有新版本時時間右邊會出現紅色驚嘆號，按下就開始更新，下載和安裝在跳出的視窗裡進行。想馬上檢查就按時間右邊的 ↻，或用選單的「檢查更新…」。網頁版沒有這些按鈕。</dd>
          <dt>退出</dt><dd>Mac App 關掉視窗不會結束：Dock 圖示收起，App 留在選單列繼續工作，圖示旁的數字是待處理的數量；從選單列可以打開視窗、檢查更新或結束。要結束就按「機場」標題右邊的關機按鈕，或用選單的「結束 Team Work」（⌘Q），都會先確認一次；開著的終端機也會一起結束。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'airchat',
    alt: '地圖右下角的機場服務人員和打開的對話視窗',
    label: '對話',
    group: '機場',
    title: '機場的對話',
    body: (
      <>
        <p>和機場服務人員對話，不用選員工，也不屬於任何公司。適合問 App 怎麼用，或做跨公司的事：查看各公司和員工，管理藍圖、員工和模型供應商。</p>
        <p className="fx-help-pit">機場服務人員執行指令時能碰到整台電腦，不限於某個專案資料夾。</p>
        <dl>
          <dt>打開</dt><dd>點地圖右下角的機場服務人員頭像，右邊會打開機場的對話；從列表點一則對話會在同一個地方打開，標題前的箭頭回到列表，右上角的時鐘列出所有對話的標題，點一下直接換過去，左邊的 ＋ 開新對話。點地圖、按 Esc 或再點一次頭像會收起，停在對話上也一樣。</dd>
          <dt>先開哪一頁</dt><dd>在「設定」的「預設服務人員頁面」決定：關閉前頁面（預設，上次收起時停在哪就打開哪：某一則對話、對話列表或新對話，連同開著的詳細頁；第一次是新對話，那則對話已刪掉時是列表）、新對話，或對話列表。</dd>
          <dt>和公司對話的差別</dt><dd>輸入 # 從家目錄逐層選檔案或資料夾，不是從專案資料夾。輸入框左下角可以隨時換模型和思考等級，回覆中除外。其他用法（附件、排隊、編輯、交給…）和公司的「對話」相同。</dd>
          <dt>藍圖</dt><dd>照內建的「機場服務人員」藍圖工作，角色和工具來自它；這份藍圖不能拿來新增員工。</dd>
          <dt>技能</dt><dd>不預先載入技能。輸入 $ 可以從所有技能中選一個帶進對話：家目錄的技能資料夾、每份藍圖用的技能，以及「機場 → 來源」每個來源的全部技能。同名的技能只算一個，家目錄的優先。</dd>
          <dt>工作資料夾</dt><dd>資料目錄裡的 airport 資料夾。</dd>
          <dt>未讀標示</dt><dd>沒看過的回覆和等你回答的對話，會顯示在機場服務人員頭像右上角的藍色標示；正在回覆的數量顯示在左上角的轉圈。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'provider',
    alt: '模型供應商的詳細內容：連線方式、模型和使用中的員工',
    label: '模型供應商',
    group: '機場',
    body: (
      <>
        <p>模型供應商提供員工可用的模型，至少要有一個才能新增員工。類型有 Anthropic、OpenAI、Google Gemini 和 OpenAI 相容（例如 DeepSeek、本機的 Ollama），用 API Key 或訂閱登入；模型由供應商提供，不用自己輸入。清單在 App 啟動時重新取得，打開挑模型的選單時若距離上次超過 8 小時也會在背景更新；想馬上看到新模型，在供應商頁按右上角的重新讀取。</p>
        <p>點供應商頁的模型可以關掉它，關掉的模型不會出現在任何挑模型的選單裡，再點一次打開；標題旁的「全部關閉」一次關掉全部，全關後變成「全部打開」。已經在用的員工照常運作，重新讀取後也維持關閉。</p>
        <p className="fx-help-pit">訂閱在別處登出或過期時，供應商會變回未登入，員工的回覆會失敗：按那則訊息下的「重新登入」，登入後再按「重新回覆」。</p>
        <dl>
          <dt>API Key</dt><dd>畫面上只顯示最後四碼，完整的 Key 存在這台電腦的資料庫，不會寫進設定檔。OpenAI 相容要填 Base URL。</dd>
          <dt>訂閱登入</dt><dd>Anthropic 和 OpenAI 可以改用 Claude 或 ChatGPT 訂閱，不需要 API Key。Claude 訂閱透過 Claude Code 使用：這台電腦沒有的話，會先問你是否同意安裝，再到瀏覽器登入。網頁版要先啟動後端（<code>make dev</code>）。</dd>
          <dt>剩餘額度</dt><dd>主畫面左上角時鐘下方列出每個供應商的額度。訂閱有「5 小時」和「每週」兩個圓環，數字是剩下的百分比，下面寫多久後重置；剩一半以上是綠色，20% 到 50% 是黃色，低於 20% 是紅色。API Key 查得到餘額時顯示餘額，查不到就不列出。</dd>
          <dt>圖片</dt><dd>不支援看圖的模型收到圖片時，供應商可能回報錯誤。</dd>
          <dt>換模型</dt><dd>「使用中的員工」依模型分組，按模型旁的「換模型」，可以把全島（每間公司和人力資源署）用這個模型的員工一次換到另一個模型。思考等級預設保留各自的設定，新模型不支援時改回 default；也可以統一選一個。</dd>
          <dt>刪除</dt><dd>還有員工使用它的模型時不能刪除，先用「換模型」把他們換走。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'blueprint',
    alt: '員工藍圖的詳細內容：來源、Prompt、技能和工具',
    label: '員工藍圖',
    group: '機場',
    body: (
      <>
        <p>員工藍圖是員工的範本：Prompt、技能和允許的工具，不含模型，模型由每位員工自己選。所有公司共用藍圖。不知道該用哪個就用官方的「通才」；想改官方或內建的藍圖，按右上角的複製，存成自己的再改。</p>
        <p className="fx-help-pit">「執行指令」沒有沙盒，員工能碰到整台電腦，只給你信任的藍圖。</p>
        <dl>
          <dt>官方藍圖</dt><dd>通才、功能規劃、通用工程師、研究員、寫手、媒體設計師、介面設計工程師、審查與測試、前端工程師、後端工程師、SRE 工程師和 Poteto，共十二個，來自官方來源，不能修改或刪除。通用工程師照 Matt Pocock、Poteto 照同名作者在 GitHub 公開的技能工作。官方藍圖跟著語言顯示，實際給員工的是英文，再加上回覆語言的規則；你自己的藍圖照你寫的內容給。</dd>
          <dt>內建藍圖</dt><dd>只有機場服務人員，它只在機場對話裡工作，不能拿來新增員工。</dd>
          <dt>來源提供的藍圖</dt><dd>來源可以帶來員工藍圖。列表依出處分組：我的、各個來源（標題是來源名稱）、內建。來源提供的藍圖和內建的一樣不能修改或刪除，要改就複製一份，複製出來的放在「我的」。</dd>
          <dt>技能</dt><dd>列出「機場 → 來源」的每個來源和它的技能，點一下技能就會亮起，代表使用。勾選來源名稱會使用它全部的技能，之後新增的也會使用，點暗的技能會排除；沒勾來源名稱時只用亮著的技能。不同來源使用了同名的技能時會變成紅底白字，點暗其中一個即可。</dd>
          <dt>公司資料夾的技能</dt><dd>不論哪個藍圖，員工都會讀取公司資料夾裡 <code>.agents/</code>、<code>.team-work/</code>、<code>.codex/</code>、<code>.claude/</code> 的技能，和藍圖的技能同名時以公司的為準。</dd>
          <dt>工具</dt><dd>讀取檔案、寫入檔案、網路搜尋、執行指令四種。讀取檔案也能讓員工看 PNG、JPEG、GIF、WebP 圖片（單張最大 3.75MB）。</dd>
          <dt>MCP 工具</dt><dd>藍圖有「執行指令」的員工能用 <code>~/.team-work/mcp.json</code> 列出的 MCP 伺服器，格式和 Claude Code、Cursor 的 <code>mcpServers</code> 相同，可以直接複製過來：本機伺服器寫 <code>command</code>、<code>args</code>、<code>env</code>，遠端的寫 <code>url</code>、<code>headers</code>，<code>{'${NAME}'}</code> 會換成環境變數。工具預設只能在腳本工具裡呼叫，有這種工具時腳本工具會自動打開；<code>"exposure": "direct"</code> 讓工具直接列出，<code>"hidden"</code> 則不提供。檔案改了從下一次工作開始生效，連不上的伺服器會寫在對話裡。遠端伺服器還不支援 OAuth 登入，要用 <code>headers</code> 帶金鑰。</dd>
          <dt>Hook</dt><dd><code>~/.team-work/hooks.json</code> 照 Claude Code 的 hooks 格式，在員工工作時執行指令，所有公司共用，不讀專案資料夾裡的設定。支援 SessionStart、UserPromptSubmit、PreToolUse、PostToolUse、PostToolUseFailure、Stop 六種事件和 <code>"type": "command"</code>；matcher 也認得 Claude Code 的工具名稱，例如執行指令是 Bash、寫入檔案是 Write。結束碼 2 會擋下工具呼叫並把 stderr 告訴員工，其他非 0 的結束碼只會回報。</dd>
          <dt>管理能力</dt><dd>工具也決定員工能否管理藍圖、員工和模型供應商：勾讀取檔案可以查看，勾寫入檔案或執行指令還可以新增和修改，只勾網路搜尋則都不行。官方和內建藍圖都能讀寫。</dd>
          <dt>隱藏</dt><dd>滑鼠移到列表上的藍圖，按右邊的眼睛就能隱藏，官方的也可以；藍圖頁右上也有同一個按鈕。隱藏的藍圖會變淡，聘用員工時選不到，員工也看不到；已經用它的員工照常工作，你仍然可以修改。</dd>
          <dt>員工新增或修改</dt><dd>員工新增的藍圖立刻可用；修改要你同意才會寫入，包括員工改自己用的藍圖。同意後正在寫的回覆不變，下一次回覆起用新藍圖。內建、從 Git 來的和來源提供的藍圖不能修改。</dd>
          <dt>已知限制</dt><dd>有執行指令的員工仍可能直接改設定檔再重新載入，繞過你的確認。</dd>
          <dt>舊的 GitHub 藍圖</dt><dd>之前從 GitHub 匯入的藍圖仍可改名稱、Repo 和版本。</dd>
          <dt>刪除</dt><dd>沒有員工使用的藍圖，按兩下垃圾桶就刪除。還有員工使用時，會先列出所有公司裡用它的員工，選一個藍圖讓他們全部轉過去，再刪除；員工的名字、外觀、模型和記憶不變，正在跑的工作照舊跑完，之後的工作用新藍圖。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'sources',
    alt: '來源的詳細內容：版本、更新內容和技能',
    label: '來源',
    group: '機場',
    body: (
      <>
        <p>來源是技能和員工藍圖的出處：一個 GitHub repo 加分支，或本機的一個資料夾。所有藍圖和自訂員工共用，在藍圖裡從來源挑要用的技能；來源帶來的員工藍圖列在「員工藍圖」頁籤，以來源名稱分組。</p>
        <p className="fx-help-pit">來源有新版本時預設不會自動換：打開它按「套用更新」，或打開「自動套用更新」。</p>
        <dl>
          <dt>新增</dt><dd>新增 GitHub 來源時會先讀出它的技能和員工藍圖，至少讀到一樣才能新增。同一個 repo 和分支只會下載一份。</dd>
          <dt>員工藍圖</dt><dd>放在來源最上層的 <code>blueprints/</code>，一個 YAML 檔一份，檔名只能用英文字母、數字、<code>-</code> 和 <code>_</code>。員工藍圖寫 <code>name</code>、<code>prompt</code>、<code>comment</code>、<code>tools</code>（<code>read_file</code>、<code>write_file</code>、<code>web_search</code>、<code>run_command</code>）、<code>skills</code>，可加 <code>look</code>；<code>skills</code> 每一項寫 <code>repo</code>（可加 <code>ref</code>、<code>path</code>）、本機資料夾的完整路徑，或來源裡的資料夾，再用 <code>include</code>、<code>exclude</code> 挑技能。讀不了的檔案列在來源頁的「無法讀取」。<code>~/.team-work/</code> 是 App 自己的資料夾，只讀技能。</dd>
          <dt>多種語言</dt><dd>員工藍圖的 <code>name</code>、<code>prompt</code>、<code>comment</code> 可以只寫一段，也可以用 <code>en</code>、<code>zh</code>、<code>zh-Hans</code>、<code>ja</code>、<code>ko</code> 各寫一段。畫面照你選的語言顯示，沒有就用英文，再沒有就用第一個寫的；給員工的有英文就用英文。</dd>
          <dt>官方來源</dt><dd><code>yanun0323/Team-Work-Source</code> 帶來官方藍圖，每個人都有、不能移除，預設自動套用更新。第一次使用要連上網路下載，之後沒有網路也能用已下載的版本。員工用的藍圖不見時（來源拿掉了、檔名改了，或從舊版升級），他會標上「藍圖已不存在」，排到員工列表最前面；他的回覆會失敗並寫明原因，編輯他、重新選一個藍圖就能繼續。</dd>
          <dt>自動列入</dt><dd><code>~/.agents/</code>、<code>~/.team-work/</code>、<code>~/.codex/</code>、<code>~/.claude/</code> 會自動列為本機來源；官方藍圖讀的 GitHub repo（例如通用工程師讀的 <code>mattpocock/skills</code>）也會自動列入，和你新增的一樣檢查更新。</dd>
          <dt>檢查更新</dt><dd>每小時自動檢查一次，想馬上檢查就按來源右上角的重新整理按鈕。有新版本時，列表上的來源前面會出現紅色驚嘆號，打開後列出新增和移除的技能和員工藍圖，以及受影響的藍圖和員工。本機資料夾沒有版本，改了檔案後按右上角的「重新讀取」。</dd>
          <dt>藍圖被移除時</dt><dd>新版本拿掉了員工正在用的藍圖時，套用後這些員工改用自訂設定，保留原本的內容；套用前會列在「改用自訂設定」底下。</dd>
          <dt>技能</dt><dd>來源頁依資料夾列出它的技能，點一下技能會在旁邊打開一張，顯示它的說明、檔案位置和完整內容。</dd>
          <dt>自動套用更新</dt><dd>預設關閉。打開後來源右邊蓋上「自動更新」印章，檢查到新版本就直接套用，來源前面出現紅點，打開來源後消失。</dd>
          <dt>版本</dt><dd>同一個來源的使用者都用同一個版本。進行中的工作沿用開始時的版本；連不上網路時，已下載的版本照常可用。</dd>
          <dt>刪除</dt><dd>還有藍圖或員工使用的來源不能刪除，包括用它提供的藍圖的員工；來源自己的藍圖不算，刪除時一起移除。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'stats',
    alt: '機場的統計頁籤：用量總數、每日長條圖和依供應商與模型的列表',
    label: '統計',
    group: '機場',
    body: (
      <>
        <p>看整個 App 用了多少模型：Token、費用和每天的趨勢，再依供應商和模型列出，用來找出哪個模型最花錢、或用量突然變多的那天。</p>
        <p className="fx-help-pit">費用只算有設定價格的模型，訂閱和沒有價格的顯示「—」；只算得到開始記錄之後的用量。</p>
        <dl>
          <dt>統計區間</dt><dd>過去 30 天或所有歷史。</dd>
          <dt>長條圖</dt><dd>每天一條，依模型分色。指到某一條時，下方列表會暫時換成那一天的數字。</dd>
          <dt>佔比</dt><dd>每列 Token 佔列表總數的比例；指到長條時就是佔那一天的比例。</dd>
          <dt>Token</dt><dd>不含從快取讀回的部分。快取命中率是讀回的部分佔全部輸入的比例。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'airterminal',
    alt: '機場的終端機頁籤：家目錄裡的 zsh',
    label: '終端機',
    group: '機場',
    title: '機場的終端機',
    body: (
      <>
        <p>在家目錄開一個真正的 zsh，不屬於任何公司，適合做跟專案無關的事，例如登入命令列工具或安裝軟體。第一次切到這個頁籤才會開始執行。</p>
        <p className="fx-help-pit">預設關閉機場時終端機就結束，跑到一半的指令會中斷；要保留就在「設定」勾選「保留終端機」。</p>
        <dl>
          <dt>員工讀終端機</dt><dd>機場對話裡，機場服務人員可以讀這個終端機最後 5000 行顯示過的文字，不能打字。公司對話讀的是公司自己的終端機。</dd>
          <dt>其他</dt><dd>鍵盤、什麼時候結束和終端機預設指令都和公司的「終端機」相同。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'settings',
    alt: '機場的設定頁籤：一般、操作、功能和遊戲物件',
    label: '設定',
    group: '機場',
    title: '機場設定',
    body: (
      <>
        <p>整個 App 的偏好，改了立刻生效。語言存在後端，其他選項只記在這台電腦上。</p>
        <p className="fx-help-pit">在 App 外面改了 <code>~/.team-work</code> 裡的設定檔，要按「重新載入設定」才會生效。</p>
        <dl>
          <dt>語言</dt><dd>介面、官方和內建的藍圖顯示的語言，也是員工回覆你時用的語言。員工從下一則回覆開始換，舊訊息不變。</dd>
          <dt>預設頁面</dt><dd>打開機場或公司時先顯示哪個頁籤。預設是「關閉前頁面」：回到上次收起時的頁籤和開著的詳細頁（收起前用 Esc 或點地圖先收掉的詳細頁也算），每間公司分開記；第一次打開分別是「模型供應商」和「對話」。</dd>
          <dt>自動切換預設頁面</dt><dd>預設為「開：未讀對話優先」：有未讀或等你回答的對話就先顯示對話，沒有才用預設頁籤。</dd>
          <dt>自動檢視</dt><dd>點公司、機場或新公司的位置，或打開個人檔案時鏡頭怎麼動。「位移和縮放」（預設）移過去並拉近，地圖不能平移縮放；「位移」只移過去，不能平移但可以縮放；「關閉」鏡頭不動。</dd>
          <dt>點選地圖</dt><dd>公司或機場開著時點地圖會怎樣。「直接回到主畫面」連開著的詳細頁一起收起；「先關閉頁面」（預設）在有詳細頁開著時先收起所有詳細頁，再點一次才收起公司或機場。</dd>
          <dt>音樂與音效</dt><dd>背景音樂和音效音量分開調，拉桿旁可以靜音；各種音效也能各自關掉或試聽。「背景執行時靜音」預設勾選，切到別的程式時停下。通知音在對話有新回覆時響，正開著的對話不會響。第一次點擊或按鍵後才開始播放。</dd>
          <dt>系統通知</dt><dd>只在 Mac App 裡有，預設勾選。App 不在前景時，對話有新回覆就跳 macOS 通知，點一下直接打開那個對話；Dock 圖示上的數字是待處理的總數。第一次會先問能不能發通知，按了不允許之後，要到「系統設定 → 通知」打開。</dd>
          <dt>保留終端機</dt><dd>預設不勾選。勾選後，離開公司或機場時終端機繼續執行，回來接著用，關閉 App 才結束。</dd>
          <dt>展開子介面</dt><dd>預設不勾選。勾選後，詳細頁從畫面左半邊改成蓋住公司或機場，只在右邊留一條。這時後面的公司或機場不能操作，點右邊那一條就收起所有詳細頁。詳細頁右下角的按鈕也能直接開關，會記住。</dd>
          <dt>Debug 介面</dt><dd>預設不勾選。勾選後地圖右下角出現除錯列：每秒幾幀、每幀幾次 draw、每幀花的毫秒數，和切換島上時間的拉桿。</dd>
          <dt>終端機預設指令</dt><dd>在「進階」，填了以後每個新開的終端機啟動時會自動執行。</dd>
          <dt>遊戲物件</dt><dd>關掉細節、陰影、地圖民眾、飛機動畫或雲朵，畫面會跑得更順。「時間」決定白天和夜晚：跟隨真實時間、Minecraft（20 分鐘過完一天）、永遠白天或永遠夜晚。「建築工作動畫」選公司工作中時大樓兩側的動畫。</dd>
          <dt>自動命名對話</dt><dd>在「系統」，預設關閉。勾選後選模型和思考等級，新對話會把第一則訊息送給這個模型取名字，用量算進該對話的 Token。沒取好時列表顯示第一則訊息。對話上方的名稱可以直接改，清空就回到第一則訊息；手動取的名字不會被蓋掉。</dd>
          <dt>圖片生成</dt><dd>在「系統」選一個 ChatGPT 訂閱，所有員工就能用 <code>image_gen</code> 工具生圖或改圖，存成工作資料夾裡的 PNG，要動圖時存成 2–16 格的 GIF。新增或編輯 ChatGPT 訂閱時也可以勾「作為預設圖片生成供應商」。也可選擇自架供應商列出的生圖模型，用文字生成 PNG。選「沒有」就關閉。</dd>
          <dt>使用 Codex Skill／使用 Claude Skill</dt><dd>在「系統」，預設都勾選。取消勾選後，所有藍圖都不再讀 <code>~/.codex/</code> 或 <code>~/.claude/</code> 的技能，藍圖上仍列著這個資料夾；公司資料夾裡的 <code>.codex/</code>、<code>.claude/</code> 也跟著這兩個選項。</dd>
          <dt>全域員工規則</dt><dd>在「系統」，所有公司的每位員工都會收到。存在 <code>~/.team-work/AGENTS.md</code>，在外面改的話下次開工或回覆就會生效。</dd>
          <dt>實驗性功能</dt><dd>「腳本工具」預設勾選：員工能寫一小段腳本，一次串起好幾個唯讀工具（讀檔、搜尋等），只把整理好的結果帶回對話，少來回幾趟，也省 Token；切換後下一次回覆生效。「語意搜尋」預設關閉，只在 Apple 晶片、macOS 27 以上的 Mac 出現：打開後員工能照程式碼在做什麼來找，不只比對文字；第一次要下載模型、建立索引，重新啟動 App 後才生效。</dd>
          <dt>設定檔</dt><dd>介面偏好、公司、員工、自己的藍圖，以及供應商都存成檔案，在 <code>~/.team-work</code> 下；內建和來源帶來的不在裡面。重新載入時整批檢查通過才生效，有錯就保留原本的設定。「開啟設定檔資料夾」在 Finder 打開這個位置。</dd>
          <dt>重設回預設值</dt><dd>在設定頁最下面，要按兩次。這一頁的設定都回到預設值，包括語言和終端機預設指令；全域員工規則會保留。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'chat',
    alt: '和員工的對話：你的訊息下方有編輯用的筆，下面是輸入框和附件按鈕',
    label: '對話',
    group: '公司',
    body: (
      <>
        <p>和員工討論事情、交代工作都在這裡：問問題、改程式，或先討論清楚再動手。也可以找好幾位員工一起開會。</p>
        <p className="fx-help-pit">編輯或刪除訊息不會還原員工改過的檔案；資料夾有未提交的改動時會提醒你，重要的改動先 commit。</p>
        <dl>
          <dt>開始</dt><dd>按「＋ 新對話」，在輸入框左下角選員工，預設是這間公司上次開新對話的員工，模型跟著員工走。訊息裡用 @ 提及員工時，改由被提及的人開對話，左下角的選擇會反灰。送出第一句後對話才成立，左下角換成員工的名字和模型，點名字打開員工資料。員工改名、換模型或調整思考等級後，下一次回覆就會用新設定，不用交接。在公司裡打開員工資料，按右上角的對話泡泡，也能直接和他開新對話。</dd>
          <dt>會議</dt><dd>開新對話時勾選輸入框左下角的「多人對話」選兩位以上的員工，或在第一句裡 @ 兩位以上，第一個選或第一個提及的是主持人；對話中用 @ 提及不在場的人就會邀請他加入，新加入的人看得到之前的對話。最多 6 位。輸入框左下角標著「主持人」的是主持人，點它換人；主持人離開公司時由下一位接任。</dd>
          <dt>誰回答</dt><dd>沒有用 @ 點名時，由主持人回答。輸入框上方的「送給」會列出回答的人，點名字可以看員工資料。點名多人或用 @All 時，你會陸續看到回答，但每個人都先獨立作答，只能查資料，不能改檔案，也看不到同事對這一題的回答。等大家答完，最後被點名的人會看過所有回答，視需要請同事接手或核對；用 @All 時由主持人負責，也能整理結論。想讓後面的人直接接著做，請在點名後先寫「請依序回答」或「請分工實作」。修改藍圖、向你提問這類動作，每輪只有一個人能做：單獨被提及的人，否則是主持人。多人對話裡，最後發言的員工可以請一位在場同事接話，例如請他接手一部分、核對結果或回應不同意見；接話的人也能再交回去或交給別人。接力沒有次數上限，做完你這則訊息要的事就停，例如討論出結論；需要你決定時也會停下。只是提到名字不會叫對方回答。想打斷時直接送出訊息或按暫停。</dd>
          <dt>按鍵</dt><dd>Enter 送出，Shift+Enter 換行，Tab 和 Shift+Tab 增減縮排。回覆中可以按暫停。</dd>
          <dt>排隊和插話</dt><dd>員工回覆時送出的訊息會排在輸入框上方，標著「排隊」，等這次回覆結束再依序送出。按「插話」改成在員工下一次工具呼叫結束後立刻送出。獨立回答或整理答案期間，插話會直接開始新一輪。按筆可以拿回輸入框修改。合併後的附件若超過 6 個，訊息會留在排隊區。暫停或回覆失敗時，排隊的訊息會留著不送，按「插話」就會送出。</dd>
          <dt>技能和檔案</dt><dd>輸入 $ 從對話裡所有員工的技能中選，輸入 # 選專案裡的檔案或資料夾。訊息裡的 $技能名稱 會把這份技能的說明一起交給員工；多人對話時，這一輪回覆的人都會拿到。送出後，訊息裡提到的員工、檔案、資料夾和技能都可以點開。</dd>
          <dt>員工提問</dt><dd>員工需要你決定時會停下來問你，點選項或直接打字回覆，員工就會接著做。</dd>
          <dt>確認修改</dt><dd>員工要修改藍圖、員工或模型供應商時會停下來，列出修改前後的內容。按「同意」才會寫入，按「拒絕」則不變，員工都會接著做；直接打字送出也算拒絕。</dd>
          <dt>附件</dt><dd>按迴紋針選圖片或檔案，或直接貼上截圖。每個最大 25MB，一則合計最多 6 個；超過 3.75MB 的圖片會自動縮小。文字檔會提供內容預覽給員工；PDF、Office 等格式要靠員工的工具讀取，不保證能解析。</dd>
          <dt>複製訊息</dt><dd>訊息下方的複製按鈕會複製這則訊息的文字。</dd>
          <dt>編輯訊息</dt><dd>按自己訊息下方的筆，這則和之後的內容都會消失，文字和附件回到輸入框讓你改了再送；正在回覆時按也會中斷回覆。沒有復原。若輸入框已有草稿，請先確認要取代它。</dd>
          <dt>草稿</dt><dd>輸入框裡還沒送出的文字和附件，關掉對話後還會留著，回來接著寫；關閉 App 後就沒了。送出失敗時，原文和附件會回到輸入框。如果已經在寫下一則，按「取回草稿」就能在兩份草稿間切換。</dd>
          <dt>交給…</dt><dd>按訊息下方的分岔圖示選一位員工，把對話到這裡為止複製成新對話，原本的對話不變，新對話疊在它上面打開（機場的對話則直接換成新對話）。從你的訊息複製，只到那一句；從員工的回覆複製，會包含同一題的所有回覆，並標出原作者。新對話沿用原本的名稱、前面加上「交接：」，不會跟著置頂，排在列表最上面，要等你發言才會開始回覆；裡面的虛線寫著從哪個對話 ID 交給誰，點一下就在上面打開原本的對話。員工離開公司後，他的對話也能這樣交給別人。會議不論交給主持人或其他人，都會變成和他一對一的對話；機場的對話只會複製給機場服務人員。</dd>
          <dt>員工新建的東西</dt><dd>員工在對話裡新建的員工藍圖和供應商，會貼在當時的訊息下方，點了就能打開。</dd>
          <dt>列表與名牌</dt><dd>員工回覆時列表上有跳動的三個點，沒看過的回覆有圓點。在前景打開對話、載入最新回覆並捲到底部，才會標為已讀。地圖上公司名牌的藍色數字是待處理的對話（未讀或等你回答）；名字前轉動的灰色圈圈是正在回覆的對話數。</dd>
          <dt>長對話</dt><dd>對話太長時，員工會把較早的內容整理成摘要再繼續：整理時回覆的位置顯示「正在整理較早的對話…」，整理完對話裡出現一條「已整理較早的對話」分隔線。訊息都還在；畫面先載入最新 100 則，往上捲到接近頂端時每次再讀 100 則，尚未顯示的內容不能搜尋或選取。員工之後只讀摘要；整理的 Token 也算進這段對話。輸入框下方的數字是下一次大約會送給模型的量，以及模型最多能讀的量。Google 和自訂相容 API 的上限要在供應商裡填，沒填就當 128K，填太大會讓對話來不及整理就失敗。用到上限的幾成就整理，在機場「設定」的「自動整理對話」依上限大小分組調整，另外一律至少留 20K 給下一次回覆。多人對話只要有一人到了就整理，由主持人的模型寫摘要。</dd>
          <dt>釘選</dt><dd>按對話右上角或列表上的圖釘，對話會固定在列表最上面；再按一次取消。</dd>
          <dt>刪除</dt><dd>右上角可以刪除對話，資料夾裡的改動會留著。員工離開公司後，對話留著可以看，但不能再發言。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'crew',
    alt: '員工頁籤：依員工藍圖分組，名字下寫著模型和思考等級',
    label: '員工',
    group: '公司',
    body: (
      <>
        <p>員工是在公司裡工作的 AI agent，由一個員工藍圖建立，再選自己的模型和思考等級。一位員工可以同時在好幾個對話裡回覆。</p>
        <p className="fx-help-pit">同時做的工作越多，費用和訂閱額度消耗得越快。</p>
        <dl>
          <dt>模型和思考等級</dt><dd>模型選單依供應商分組，沒有供應商提供但還有員工在用的模型列在「其他」。思考等級能選哪些由供應商決定，預設是 default。</dd>
          <dt>自訂</dt><dd>「設定方式」選「自訂」，可以從員工藍圖匯入再改，之後不隨原藍圖更新；選「無」會清空。自訂的設定只屬於這位員工，解僱時一起刪除，列表上排在最前面的「自訂」分組。</dd>
          <dt>列表</dt><dd>名字下寫著模型和思考等級，正在回覆時右邊標著「回覆中」。人力資源署的員工也會列出，顏色較淡。挑人的選單裡，白色便利貼是他能用的工具。</dd>
          <dt>記憶</dt><dd>記憶分兩種，都不記工作進度。公司記憶是這間公司的專案慣例、路徑、指令和踩過的坑，在公司「記憶庫」頁籤，這間公司工作的員工（包含人力資源署來支援的）都讀得到、寫得進去，每則標出是誰記的；公司解散時一起刪除。個人記憶是員工自己換到哪間公司都用得上的工作方法，在員工的詳細內容，跟著員工走，移動和複製都會帶著，員工被解僱時一起刪除。員工會自己記下和移除，沒特別說明時記成公司記憶；你也可以新增公司記憶，修改或刪除兩種記憶。</dd>
          <dt>解僱</dt><dd>他的對話留著可以看，但不能再發言。每間公司至少要留一位能在那裡工作的員工，公司自己的或人力資源署的都可以；所以人力資源署有員工時，公司最後一位員工也能解僱。</dd>
          <dt>人力資源署</dt><dd>機場旁的圓頂建築。在這裡新增的員工全島共用：每間公司挑人時都列得到他們，工作時用那間公司的資料夾、規則和權限；7 天內在某間公司對話過的，最近的 3 位也會在那間公司的辦公室裡走動。員工詳細內容的移動按鈕，能把公司員工移進人力資源署，或把共用員工移到某間公司成為它專屬的員工。移進人力資源署還是同一位員工，手上的工作和對話照舊，不用交接；移到公司等於在原處解僱、在目的地新增，名字、外觀、設定、模型、思考等級和個人記憶不變，但不帶走以前的對話，以前的對話留著可以看。公司記憶留在原公司。只要每間公司都還有能工作的員工，人力資源署可以沒有員工。在別台的島上，員工詳細內容的複製按鈕能把他連同個人記憶複製到這台的人力資源署：只複製技能來源設定（Git 來源在這台重新取得，本機資料夾要重新指定），或連技能檔案一起複製；模型這台沒有時要先選一個。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'files',
    alt: '公司檔案的檔案瀏覽頁籤：專案資料夾的檔案樹',
    label: '檔案瀏覽',
    group: '公司',
    body: (
      <>
        <p>瀏覽公司的專案資料夾，看檔案、看圖或改幾行字，不用離開 App。也能新增、改名，或把檔案和資料夾移到垃圾桶；搬到別的資料夾請用 Finder。</p>
        <p className="fx-help-pit">打開後檔案若被員工、終端機或其他編輯器改過，存檔會被拒絕，不會蓋掉別人的修改：先把自己的修改複製出來，再按「重新讀取」。</p>
        <dl>
          <dt>檔案樹</dt><dd>資料夾展開時才讀那一層，所以隱藏檔、<code>.git</code>、<code>node_modules</code> 都看得到；被 <code>.gitignore</code> 忽略的顯示成淡色。滑鼠移到資料夾上，右邊會出現新增、改名、刪除和在 Finder 打開的按鈕。切回這個頁籤或回到 App 時會重讀展開的資料夾。</dd>
          <dt>新增、改名、刪除</dt><dd>按「＋ 新增」或資料夾上的 ＋，在樹裡直接打名字，結尾加 <code>/</code> 是資料夾，新檔案建好後會打開。資料夾在它那一列改名；檔案打開後直接改標題。刪除要按兩下，東西會移到垃圾桶，可以從垃圾桶放回去。</dd>
          <dt>開啟</dt><dd>Markdown 會排版，程式碼會上色，png、jpg、gif、webp 顯示圖片，svg 畫成圖、編輯時看原始碼；其他檔案和超過 1 MiB 的文字檔顯示原因，可以在 Finder 顯示。</dd>
          <dt>編輯</dt><dd>按文字檔右上角的編輯。程式碼邊打邊上色，Markdown 用純文字框。按「儲存」存檔並收起，Command+S（Ctrl+S）存檔後繼續編輯。CRLF 換行的檔案存回去仍是 CRLF。</dd>
          <dt>草稿</dt><dd>沒存就收起，草稿會留著，檔案樹上有紅點，再按編輯接著改；「捨棄修改」丟掉草稿。草稿在關閉 App 前都在；關掉公司檔案或換公司時，有沒儲存的修改會先問一次。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'terminal',
    alt: '公司檔案的終端機頁籤：黑色便利貼上的 zsh',
    label: '終端機',
    group: '公司',
    body: (
      <>
        <p>在專案資料夾開一個真正的 zsh，會載入你的 <code>~/.zshrc</code>，可以直接跑指令、用 vim、按 Ctrl+C。第一次切到這個頁籤才會開始執行。</p>
        <p className="fx-help-pit">預設關閉公司檔案或換公司時終端機就結束，跑到一半的指令會中斷；要保留就到「機場 → 設定」勾選「保留終端機」。</p>
        <dl>
          <dt>什麼時候結束</dt><dd>切頁籤時繼續執行。勾了「保留終端機」時，到關閉 App 或解散公司才結束，投影公司在「移除投影」時也會結束；前往好友小島時在那裡開的，回到自己的島就結束。網頁版重新整理也算關閉。</dd>
          <dt>員工讀終端機</dt><dd>公司對話裡，藍圖有「讀取檔案」或「執行指令」的員工可以讀終端機最後 5000 行顯示過的文字，不能打字。vim 這類全螢幕程式的畫面不算；重新開啟終端機就從頭記起。</dd>
          <dt>鍵盤</dt><dd>焦點跑到別處時直接打字也會回到終端機（正在其他輸入框打字時除外），按 F6 離開。Option 當作 Alt；Option+←→ 跳一個字，Command+←→ 跳到行首行尾，Command+Delete 刪到行首，Shift+Enter 換行不送出，Command+K 清除畫面，Command+↑↓ 捲到最上或最下。</dd>
        </dl>
      </>
    ),
  },
  {
    id: 'teamset',
    alt: '公司檔案的設定頁籤：名稱、目標分支、公司員工規則和回覆逾時',
    label: '設定',
    group: '公司',
    title: '公司設定',
    body: (
      <>
        <p>這間公司自己的規則和限制：給員工的共同指示、目標分支，以及員工一次回覆最多跑多久。</p>
        <p className="fx-help-pit">「公司員工規則」就是專案資料夾裡的 AGENTS.md，兩邊改都會同步，但不會自動 commit。</p>
        <dl>
          <dt>公司員工規則</dt><dd>給這間公司每位員工的共同指示，接在藍圖的 Prompt 之上。</dd>
          <dt>目標分支</dt><dd>大樓的高度看這個分支的檔案大小。清單在建立公司時存下，之後新開的分支不會出現。</dd>
          <dt>回覆逾時</dt><dd>員工一次回覆最多跑多久，到了就停下來。</dd>
          <dt>解散公司</dt><dd>可勾選要移到人力資源署的員工，他們帶著個人記憶留下；其餘員工、公司記憶和對話都會刪除，開著的終端機也會結束，沒用到的陸地變回海。藍圖留著；可選擇同時刪除本地檔案（預設不勾）。</dd>
        </dl>
      </>
    ),
  },
]

const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Everything in the list in order, for the arrow keys: the topics, then the galleries of looks at the bottom. */
const ORDER = [...TOPICS.map((t) => t.id), ...GALLERIES]
const isGallery = (id: string): id is Gallery => (GALLERIES as readonly string[]).includes(id)

/** A topic in the language picked. */
const inLanguage = (t: Topic): Topic => {
  const language = appLanguage()
  return language === 'zh' ? t : { ...t, title: undefined, ...HELP[language][t.id] }
}

export const helpTopicIdsForTest = () => TOPICS.map((t) => t.id)

/** Every topic's body in every language, to check how they are laid out. */
export const helpBodiesForTest = () =>
  TOPICS.flatMap((t) => [{ id: t.id, body: t.body }, ...Object.entries(HELP).map(([l, help]) => ({ id: `${t.id} (${l})`, body: help[t.id]?.body }))])

/** A topic's opening lines and pitfall on a white note, then its reference in the dashed box. */
function TopicBody({ body }: { body: ReactNode }) {
  const parts = Children.toArray(isValidElement<{ children?: ReactNode }>(body) ? body.props.children : body)
  const at = parts.findIndex((p) => isValidElement(p) && p.type === 'dl')
  const end = at < 0 ? parts.length : at
  return (
    <>
      <div className="fx-help-note">{parts.slice(0, end)}</div>
      {parts.slice(end)}
    </>
  )
}

const ReleaseNotes = lazy(() => import('./ReleaseNotesSheet'))
const HELP_TABS = ['help', 'notes', 'about'] as const
type HelpTab = (typeof HELP_TABS)[number]
const TAB_LABELS = { help: '使用說明', notes: '更新內容#release', about: '關於' } as const

export function Help({ initialTab = 'help', leaving, onGone }: {
  initialTab?: HelpTab
  leaving: boolean
  /** Called when the sheet has come off. */
  onGone: () => void
}) {
  const paste = usePaste(leaving, onGone)
  const [topic, setTopic] = useState<string>(TOPICS[0].id)
  const [tab, setTab] = useState(initialTab)
  const activeTab = useRef<HTMLButtonElement>(null)
  const tabs = useRef<Array<HTMLButtonElement | null>>([])
  useEffect(() => activeTab.current?.focus({ preventScroll: true }), [])
  const gallery = isGallery(topic) ? topic : null
  const current = TOPICS.find((t) => t.id === topic) ?? TOPICS[0]
  const shown = inLanguage(current)

  // a sample opened from a gallery, on a sheet over this one; it stays for its fade-out once put away, but with
  // reduced motion there is none, so it goes at once. Focus goes back to its note once the help is uncovered.
  const [sample, setSample] = useState<(Sample & { leaving: boolean }) | null>(null)
  const note = useRef<HTMLElement | null>(null)
  const covered = !!sample && !sample.leaving
  useEffect(() => {
    if (covered) return
    note.current?.focus({ preventScroll: true })
    note.current = null
  }, [covered])
  const openSample = (id: string) => {
    if (!gallery) return
    note.current = document.activeElement as HTMLElement | null
    setSample({ gallery, id, leaving: false })
  }
  const putAway = useCallback(() => setSample((s) => (!s ? s : calm ? null : { ...s, leaving: true })), [])

  // up and down move between topics too
  const onTabKey = (e: KeyboardEvent) => {
    const i = ORDER.indexOf(topic)
    const next = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: ORDER.length - 1 }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const j = (next + ORDER.length) % ORDER.length
    setTopic(ORDER[j])
    tabs.current[j]?.focus()
  }

  const link = (id: string, label: string) => (
    <button key={id} ref={(el) => void (tabs.current[ORDER.indexOf(id)] = el)} type="button"
      aria-current={topic === id ? 'page' : undefined} aria-controls="fx-help-panel" onClick={() => setTopic(id)}>
      {label}
    </button>
  )
  const topicLink = (t: Topic) => link(t.id, inLanguage(t).label)

  return (
    <>
    <aside className={leaving ? 'fx-drawer fx-help leaving' : 'fx-drawer fx-help'} role="dialog" aria-modal="true" aria-label={tr('說明')}
      aria-hidden={leaving || undefined} inert={leaving || undefined} {...paste}>
      <span className="fx-tape fx-tape-l" aria-hidden="true" />
      <span className="fx-tape fx-tape-r" aria-hidden="true" />
      <div className="fx-sheet" inert={covered || undefined}>
        <header className="fx-head">
          <div className="fx-tabs" role="tablist" aria-label={tr('說明')} onKeyDown={(e) => {
            const i = HELP_TABS.indexOf(tab)
            const index = { Home: 0, End: HELP_TABS.length - 1, ArrowLeft: i - 1, ArrowRight: i + 1 }[e.key]
            if (index === undefined) return
            const next = HELP_TABS[(index + HELP_TABS.length) % HELP_TABS.length]
            e.preventDefault()
            e.currentTarget.querySelector<HTMLButtonElement>(`#fx-help-tab-${next}`)?.focus()
            setTab(next)
          }}>
            {HELP_TABS.map((id) => <button key={id} ref={tab === id ? activeTab : undefined} type="button" role="tab"
              id={`fx-help-tab-${id}`} aria-selected={tab === id} aria-controls="fx-help-tabpanel" tabIndex={tab === id ? 0 : -1}
              onClick={() => setTab(id)}>{tr(TAB_LABELS[id])}</button>)}
          </div>
        </header>
        <div id="fx-help-tabpanel" className="fx-help-tabpanel" role="tabpanel" aria-labelledby={`fx-help-tab-${tab}`}>
          {tab === 'about' ? <About /> : tab === 'notes' ? <Suspense fallback={null}><ReleaseNotes /></Suspense> : (
            <div className="fx-help-body">
              <nav className="fx-help-nav" aria-label={tr('說明項目')} onKeyDown={onTabKey}>
                {TOPICS.filter((t) => !t.group).map(topicLink)}
                {GROUPS.map((g) => (
                  <section key={g} aria-labelledby={`fx-help-group-${g}`}>
                    <h2 id={`fx-help-group-${g}`}>{tr(g)}</h2>
                    {TOPICS.filter((t) => t.group === g).map(topicLink)}
                  </section>
                ))}
                <section aria-labelledby="fx-help-group-looks">
                  <h2 id="fx-help-group-looks">{tr('外觀')}</h2>
                  {GALLERIES.map((g) => link(g, tr(GALLERY_NAMES[g])))}
                </section>
              </nav>
              {/* keyed, so each topic turns in like a fresh page */}
              {gallery ? (
                <section key={gallery} id="fx-help-panel" className="fx-page fx-help-page" aria-labelledby="fx-help-page-title">
                  <h2 id="fx-help-page-title">{tr(GALLERY_NAMES[gallery])}</h2>
                  <Looks gallery={gallery} open={sample && !sample.leaving && sample.gallery === gallery ? sample.id : null} onOpen={openSample} />
                </section>
              ) : (
                <section key={current.id} id="fx-help-panel" className="fx-page fx-help-page" aria-labelledby="fx-help-page-title">
                  <h2 id="fx-help-page-title">{shown.title ?? shown.label}</h2>
                  {SHOTS[`./help/${SHOT_SET[appLanguage()]}/${current.id}.jpg`] && <img className="fx-help-shot" src={SHOTS[`./help/${SHOT_SET[appLanguage()]}/${current.id}.jpg`]} alt={shown.alt} />}
                  <TopicBody body={shown.body} />
                </section>
              )}
            </div>
          )}
        </div>
      </div>
      {covered && !leaving && <button type="button" className="fx-detail-cover" aria-label={tr('收起上面那張，回到這張')} onClick={putAway} />}
    </aside>
    {sample && (
      <SampleSheet key={`${sample.gallery}/${sample.id}`} sample={sample} leaving={leaving || sample.leaving} onBack={putAway}
        onGone={() => setSample((s) => (s?.leaving ? null : s))} />
    )}
    </>
  )
}
