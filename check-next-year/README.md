# 每週自動檢查「明年資料」是否公布

每年 11～12 月，勞保局、健保署、國稅局會陸續公布**次年度**的級距與費率。
這支腳本每週一早上 9 點自動檢查 6 個官方頁面，**發現新年度資料就發 Telegram**，
由人工確認後再更新 `tool.kscpb.com` 的網頁。

## 運作方式

| 項目 | 內容 |
|---|---|
| 執行時間 | **每週一 09:00**（Windows 排程工作 `KSCPB-檢查明年勞健保資料`） |
| 執行身分 | 目前登入使用者（Interactive），需開機且已登入 |
| 錯過處理 | 開啟「**錯過排程後盡快執行**」，關機期間漏掉的會在下次開機後補跑 |
| 通知管道 | Telegram（`@dsh_kscpb_bot` → chat `725946654`） |
| 狀態檔 | `data/next-year-state.json`（記錄哪些來源已通知過、連續失敗次數） |
| 執行紀錄 | `data/check.log`（每次每來源一行）、`data/run.log`（排程層級） |

## 檢查的 6 個來源

| 代號 | 名稱 | 機關 | 網址 |
|---|---|---|---|
| `bli-grade` | 勞保投保薪資分級表 | 勞動部勞工保險局 | <https://www.bli.gov.tw/0005475.html> |
| `bli-share` | 勞保就保分擔金額表 | 勞動部勞工保險局 | <https://www.bli.gov.tw/0011588.html> |
| `bli-pension` | 勞退月提繳工資分級表 | 勞動部勞工保險局 | <https://www.bli.gov.tw/0013083.html> |
| `nhi-share` | 健保保險費負擔金額表(三) | 中央健康保險署 | <https://www.nhi.gov.tw/ch/cp-19418-9eefb-2576-1.html> |
| `nhi-grade` | 健保投保金額分級表 | 中央健康保險署 | <https://www.nhi.gov.tw/ch/cp-19421-f9533-2569-1.html> |
| `ntbna-wht` | 薪資所得扣繳稅額表 | 財政部北區國稅局 | <https://www.ntbna.gov.tw/multiplehtml/b77824d42c5f462c8cce3fb775057cb0> |

判定方式：在頁面 HTML 中找「`116 年`／`116 年度`／`116.01.01`」這幾種寫法。
只認這三種，避免誤抓金額（例如 `116,000`）。

## 指令

```powershell
$py = "C:\Users\黃鈞煜\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"

# 正常檢查（會發 TG）
& $py .\check-next-year.py

# 只看結果，不發 TG
& $py .\check-next-year.py --dry

# 驗證 TG 通道（送一則「這是自測」的通知）
& $py .\check-next-year.py --selftest

# 測試「找到資料」的完整流程（把目標年度指定成已存在的 115）
& $py .\check-next-year.py --target-year 115

# 忽略「已通知過」的紀錄，重新通知
& $py .\check-next-year.py --force
```

## 為什麼用 curl 而不是 Python 的 urllib

健保署（`nhi.gov.tw`）前面有 Cloudflare，它會擋 **Python urllib 的 TLS 指紋**（回 403），
但 **Windows 內建 curl 帶 Chrome User-Agent 可以正常取得 200**。
所以 `fetch()` 改用 `subprocess` 呼叫 `curl`。

> ⚠️ Windows 內建 curl（8.4.0 Schannel）**不支援 `--compressed`**，
> 加了會回 `option --compressed: the installed libcurl version doesn't support this`。

## 為什麼跑在本機而不是 VPS

實測結果：

| 來源 | 本機 | VPS（Contabo） |
|---|---|---|
| 勞保局 `bli.gov.tw` | ✅ 200 | ✅ 200 |
| 國稅局 `ntbna.gov.tw` | ✅ 200 | ✅ 200 |
| **健保署 `nhi.gov.tw`** | ✅ **200** | ❌ **403**（Cloudflare 擋機房 IP） |

VPS 抓不到健保署，所以整個檢查放在本機執行。
代價是**週一早上機器必須開著**；若關機，`StartWhenAvailable` 會在下次開機後補跑。

## 沒發現時不打擾

- 沒有新發現 → **不發任何通知**（避免每週一封「還沒公布」的垃圾訊息）
- 有發現 → 發一次，並記錄到 `notified`，之後每週不會重複發同一個來源
- 全部來源都抓不到（網路斷線／被擋）→ 發一則「檢查失敗」提醒

## 通知機制的兩個重要修正（2026-11-24）

### 1. 改成「發送成功才記錄已通知」

原本的流程是「先寫入 notified → 再發 TG」。萬一 TG 發送失敗（斷網、token 失效），
下週執行時會認為「已通知過」而**永久不再提醒**。

現在改成：

```
偵測到新資料 → 只放入待通知清單（不動 state）
              → 發 TG
              → 成功才寫 notified + 存檔
              → 失敗則不寫，下週自動重試
```

失敗時的狀態檔會保持 `notified` 為空，日誌會寫「TG 通知：發送失敗，下週會重試」。

### 2. 修正「假訊號」誤判

實測發現**健保署的「找不到頁面」會回 HTTP 200**（不是 404），
而且頁面側欄有 `<ul class="newsList">` 新聞列表，其中一則標題剛好是
「公告『115年至116年全民健康保險術後加速康復推廣計畫』…」，
導致被誤判成「已公布 116 年度資料」。

三道防線：

| 防線 | 做法 |
|---|---|
| 錯誤頁偵測 | 內容 < 3000 字元，或含「找不到頁面／404／Not Found」等字樣 → 視為失敗 |
| 剝除新聞區 | 移除 `<ul class="newsList">` 與含 `<time>` 的 `<li>`，新聞標題不算公告 |
| 雙軌判定 | 「NNN年」前後 70 字內要有**生效字樣**（適用／實施／施行／生效／調整為）**或**表格／下載連結結構（`<td>`、`<li>`、`title="`），才算公告 |

### 3. 連續失敗告警

同一來源連續失敗 **3 週**會單獨發一則 TG 告警（即使沒有新資料），
避免排程默默壞掉沒人知道。狀態存在 `data/next-year-state.json` 的 `fail_streak`。

## 收到通知後要做什麼

1. 點開通知裡的網址，確認數字正確
2. 回報給我，或自己依 `README.md` 的「更新資料」章節改
3. 更新完把 `data/next-year-state.json` 的 `notified` 清空（或直接刪檔），
   這樣明年的檢查會重新從乾淨狀態開始

## 排程管理

```powershell
# 看狀態
Get-ScheduledTaskInfo -TaskName "KSCPB-檢查明年勞健保資料"

# 立即執行一次
Start-ScheduledTask -TaskName "KSCPB-檢查明年勞健保資料"

# 暫停 / 恢復
Disable-ScheduledTask -TaskName "KSCPB-檢查明年勞健保資料"
Enable-ScheduledTask  -TaskName "KSCPB-檢查明年勞健保資料"

# 完全移除
Unregister-ScheduledTask -TaskName "KSCPB-檢查明年勞健保資料" -Confirm:$false
```

## 2026-11-23 首次偵測到新資料（排程實際抓到的）

11/23 09:00 排程抓到勞保局已公布 **116 年度**資料，TG 通知已送達並確認收到：

| 來源 | 判定 |
|---|---|
| `bli-grade` 勞保投保薪資分級表 | ★ **FOUND**（4 處「116 年」） |
| `bli-share` 勞保就保分擔金額表 | ★ **FOUND**（12 處「116 年」） |
| `bli-pension` 勞退月提繳工資分級表 | 尚無 |
| `nhi-share` 健保負擔金額表(三) | 尚無 |
| `nhi-grade` 健保投保金額分級表 | 尚無 |
| `ntbna-wht` 薪資所得扣繳稅額表 | 尚無 |

### 116 年度的兩項重大變化（人工確認）

1. **勞保費率 12.5% → 13%**（+0.5%），28 個級距逐一驗算符合 13%
2. **基本工資 29,500 → 30,900**（+1,400），分級表第 1 級明文「30,900 元以下」
   - 發文字號：勞動部勞動保 2 字第 1150092891 號，115-11-17
3. 一般勞工級距由 28 級縮為 **10 級**（30,900～45,800）；30,300 級距消失、由 30,900 取代
4. 單位負擔普遍 **+4.0%**（例：36,300 級 3,176 → 3,303；45,800 級 4,008 → 4,168）

官方檔案快照已存：`verify/official-bli-116.ods`、`verify/official-grade-116.pdf`。

### 連動影響（尚未公布，屆時要一起改）

- 健保第一級：29,500 → 30,900
- 非居住者 6% 門檻：44,250 → **46,350**（30,900 × 1.5）
- 薪資扣繳起扣點：依新扣除額重編

## 2026-11-05 建置時實測結果

```
勞保投保薪資分級表    ：尚無 116 年（目前 115 年 4 處）
勞保就保分擔金額表    ：尚無 116 年（目前 115 年 12 處）
勞退月提繳工資分級表  ：尚無 116 年（目前 115 年 4 處）
健保保險費負擔金額表三：尚無 116 年（目前 115 年 12 處）
健保投保金額分級表    ：尚無 116 年（目前 115 年 13 處）
薪資所得扣繳稅額表    ：尚無 116 年（目前 115 年 12 處）
```

6 個來源全部正常連線、都還沒公布 116 年度。排程下次執行：**2026-11-09（週一）09:00**。
