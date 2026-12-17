# 推送到 GitHub（給 AGY 參考）

> 這份文件寫的是「怎麼把 `tool.kscpb.com` 的變更推到 GitHub」。
> 不需要 GitHub 密碼、不需要互動登入；token 放在這台 Windows 的「認證管理員」裡。
> 本文只寫**取得方式**，不含任何 token 值。

---

## 0. 專案資訊

| 項目 | 值 |
|---|---|
| 本機工作目錄 | `C:\Users\黃鈞煜\Downloads\DEEPSEEK\labor-insurance-2026` |
| 遠端 repo | `https://github.com/elanhuang-sudo/taiwan-labor-insurance.git` |
| 分支 | `main` |
| 自訂網域 | `tool.kscpb.com`（repo 內的 `CNAME` 檔） |
| 託管 | GitHub Pages（push 後自動建置，約 1～2 分鐘） |
| 網站 | <https://tool.kscpb.com/> |
| 工具頁面 | 每個工具一個資料夾、一個 `index.html`；網址是 `https://tool.kscpb.com/<資料夾>/` |

**為什麼不能直接 `git push`**：這台機器沒有「不用互動」的 HTTPS 認證，直接 `git push`
會停在 `Username for 'https://github.com':` 等待輸入（然後卡住）。做法是從 Windows
認證管理員讀出 GitHub token，塞進 `http.extraheader`。

---

## 1. 每次推送的完整流程（複製即可）

```powershell
$dir = "C:\Users\黃鈞煜\Downloads\DEEPSEEK\labor-insurance-2026"

# --- 1-1 讀取 Windows 認證管理員的 GitHub token（同一個視窗只需跑一次）---
if (-not ([System.Management.Automation.PSTypeName]'CredGithub').Type) {
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class CredGithub {
  [DllImport("advapi32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern bool CredReadW(string target, uint type, uint flags, out IntPtr credential);
  [DllImport("advapi32.dll", SetLastError=true)]
  public static extern void CredFree(IntPtr cred);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CREDENTIAL {
    public uint Flags; public uint Type; public string TargetName; public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public uint CredentialBlobSize; public IntPtr CredentialBlob; public uint Persist;
    public uint AttributeCount; public IntPtr Attributes; public string TargetAlias; public string UserName;
  }
  public static byte[] Bytes(string target) {
    IntPtr p;
    if (!CredReadW(target, 1, 0, out p)) return null;
    CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
    byte[] b = new byte[c.CredentialBlobSize];
    Marshal.Copy(c.CredentialBlob, b, 0, (int)c.CredentialBlobSize);
    CredFree(p);
    return b;
  }
}
'@
}

$bytes = [CredGithub]::Bytes("LegacyGeneric:target=GitHub - https://api.github.com/elanhuang-sudo")
if (-not $bytes) { throw "找不到 GitHub 憑證（Windows 認證管理員：GitHub - https://api.github.com/elanhuang-sudo）" }
$tok = -join ($bytes | ForEach-Object { [char]$_ })
$b64 = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes("x-access-token:$tok"))

# --- 1-2 提交（如果變更還沒 commit）---
git -C $dir add -A
git -C $dir -c user.name="elanhuang-sudo" -c user.email="elanhuang@gmail.com" commit -m "說明這次改了什麼"
# 若沒有變更，commit 會回非 0 並顯示 nothing to commit，可略過這一行直接 push

# --- 1-3 推送 ---
$env:GIT_TERMINAL_PROMPT = "0"
git -C $dir -c http.extraheader="AUTHORIZATION: basic $b64" push origin main
```

> ⚠️ **不要把 `$tok`、`$b64` 印出來、貼進對話、或寫進任何檔案。**
> 本文件只寫「怎麼取」，不含值。截圖或 log 也要避免露出。
>
> PowerShell 會把 git 的進度訊息（`To https://...`）顯示成紅色，那是正常輸出；
> 看最後的 `... -> main` 與 `exit=0` 才算成功。

---

## 2. 推送前檢查

```powershell
git -C $dir status --short
git -C $dir log --oneline -3
git -C $dir log --oneline -3 origin/main   # 可能是舊的，先 fetch 才準
```

如果 `status` 有變更但還沒 commit，用上面的 1-2。

### 遠端已經有別人的提交時（很常見）

多個對話／代理會同時改這個 repo，推送時常遇到：

```
! [rejected] main -> main (fetch first)
error: failed to push some refs ...
```

處理方式（**不要 force push**）：

```powershell
$env:GIT_TERMINAL_PROMPT = "0"
git -C $dir -c http.extraheader="AUTHORIZATION: basic $b64" fetch origin main
git -C $dir rebase origin/main
# 有衝突 → 解完衝突 → git -C $dir add <衝突檔> → git rebase --continue
# 不想繼續 → git -C $dir rebase --abort
git -C $dir -c http.extraheader="AUTHORIZATION: basic $b64" push origin main
```

---

## 3. 推送後驗證

```powershell
# 3-1 本地 HEAD 與遠端一致
git -C $dir log --oneline -1
git -C $dir log --oneline -1 origin/main

# 3-2 等 GitHub Pages 建置（約 1～2 分鐘；status=built 才是完成）
$h = @{ Authorization = "Bearer $tok"; Accept = "application/vnd.github+json"; "User-Agent" = "dsh-deploy" }
for ($i=1; $i -le 15; $i++) {
  $r = Invoke-RestMethod -Uri "https://api.github.com/repos/elanhuang-sudo/taiwan-labor-insurance/pages/builds/latest" -Headers $h
  "[$i] $($r.status) / $($r.commit.Substring(0,7))"
  if ($r.status -eq "built" -and $r.commit -eq (git -C $dir rev-parse HEAD)) { break }
  Start-Sleep -Seconds 10
}

# 3-3 線上確認（HTTP 200 才算生效）
curl.exe -s -o NUL -w "%{http_code}" https://tool.kscpb.com/
```

變更的頁面也可以用 `curl.exe -s https://tool.kscpb.com/<路徑>/ | Select-String "預期會出現的字"` 確認。

---

## 4. 常見問題

| 症狀 | 原因 | 解法 |
|---|---|---|
| `git push` 卡住沒反應 | 沒帶 token，git 在等你輸入帳密 | 照 §1 用 `http.extraheader`；並設 `GIT_TERMINAL_PROMPT=0` 讓它立刻失敗而不是卡住 |
| `Add-Type` 說型別已存在 | 同一個 PowerShell 視窗重複執行 | §1-1 有 `if` 保護，整段照貼即可 |
| `! [rejected] ... (fetch first)` | 遠端有更新的提交 | §2 的 `fetch` → `rebase` → 再 push |
| 推完 5 分鐘線上還是舊版 | Pages 建置還在跑或失敗 | 用 §3-2 的 API 看狀態；再看倉庫的 Actions／Pages 狀態 |
| 中文變成亂碼或 `?` | 檔案被存成 Big5 | 檔案一律 **UTF-8 無 BOM、LF**；用 `[System.IO.File]::ReadAllText($p,[Text.Encoding]::UTF8)` 或 Python `encoding="utf-8"`；不要用 `Get-Content`/`Out-File` 寫中文檔 |
| `401 Bad credentials` | token 失效／被輪替 | 見 §5 |

---

## 5. Token 在哪裡、失效怎麼辦

- 位置：Windows「認證管理員」→ **一般認證** →
  `GitHub - https://api.github.com/elanhuang-sudo`
  （Git Credential Manager 存的那筆；上面程式讀的就是這個 target）。
- 同一顆 token 也可打 GitHub API（查 Pages 建置時用 `Authorization: Bearer $tok`）。
- 若讀不到（`$bytes` 是 null）或 API 回 401：表示 token 被刪／輪替了。
  用新的 GitHub token 重新登入 Git Credential Manager（或在認證管理員新增同一 target 的
  **一般認證**，使用者名稱填 token、密碼留空）即可，不需要改這份文件。
- 不要在其他檔案硬編碼 token，也不要另存副本。

---

## 6. 這個 repo 的網域與部署

- 網域設定一次就好：`CNAME` 檔內容 = `tool.kscpb.com`；DNS 在 Namecheap：`tool` → `elanhuang-sudo.github.io`。
- 之後**只用 push**：GitHub Pages 自動建置、自動套用，不用碰 DNS、不用碰 Caddy／VPS。
- 新增工具不用改 DNS：在專案根目錄建 `<工具名>/index.html`，在根目錄 `index.html` 加一張卡片即可
  （詳見 `README.md`「新增一個工具」）。
- 客戶連結寫在 n8n 訊息模板裡（`https://tool.kscpb.com/<路徑>/`），**既有的網址不要改**。
