#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
每日檢查政府官方網站是否已公布「明年」的勞健保／扣繳數據。

用途：本專案的資料每年要換一次（115 → 116）。
      每年 11～12 月各部會陸續公告，這支腳本每天檢查一次，
      發現新年度資料就發 Telegram 通知，由人工確認後再更新網頁。

執行：python check-next-year.py            # 正常檢查
      python check-next-year.py --dry      # 只顯示，不發 TG
      python check-next-year.py --force    # 忽略已通知紀錄，重新通知
"""

import io
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime

# 主控台可能是 cp950（繁中 Windows），直接輸出非 Big5 字元會 UnicodeEncodeError。
# 強制 stdout/stderr 用 UTF-8。
try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    sys.stderr.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

BASE = os.path.dirname(os.path.abspath(__file__))
STATE_FILE = os.path.join(BASE, "data", "next-year-state.json")
LOG_FILE = os.path.join(BASE, "data", "check.log")

# ---- Telegram（從 secrets 讀，不硬編碼）----
TG_SECRET = r"C:\Users\黃鈞煜\.dsh\secrets\TG-連線與通知-說明.md"
TG_CHAT = "725946654"

# ---- 要檢查的官方頁面 ----
# key 用穩定的英文代號；year_pattern 決定怎麼認年份
SOURCES = [
    {
        "key": "bli-grade",
        "name": "勞保投保薪資分級表",
        "url": "https://www.bli.gov.tw/0005475.html",
        "org": "勞動部勞工保險局",
    },
    {
        "key": "bli-share",
        "name": "勞保就保分擔金額表",
        "url": "https://www.bli.gov.tw/0011588.html",
        "org": "勞動部勞工保險局",
    },
    {
        "key": "bli-pension",
        "name": "勞退月提繳工資分級表",
        "url": "https://www.bli.gov.tw/0013083.html",
        "org": "勞動部勞工保險局",
    },
    {
        # 健保署每年「開新頁」而非改舊頁（116 年度頁是 cp-20789），
        # 所以要看清單頁（lp-2576）而不是某一年的內容頁。
        # 清單標題寫「(116.1.1生效)」；內容可能是「草案」，由 draft_check 判斷。
        "key": "nhi-share",
        "name": "健保保險費負擔金額表(三)",
        "url": "https://www.nhi.gov.tw/ch/lp-2576-1.html",
        "org": "衛生福利部中央健康保險署",
        "expect": "116 草案 115-12-16 已上架；正式公告待發布",
        "draft_check": True,
    },
    {
        # 投保金額分級表歷年清單（np-2569）。
        # 116 年度正式公告會出現在最上面（標題「(116.01.01生效)」）。
        "key": "nhi-grade",
        "name": "健保投保金額分級表",
        "url": "https://www.nhi.gov.tw/ch/np-2569-1.html",
        "org": "衛生福利部中央健康保險署",
        "expect": "去年 12/12 發布正式公告",
        "draft_check": True,
    },
    {
        "key": "ntbna-wht",
        "name": "薪資所得扣繳稅額表",
        "url": "https://www.ntbna.gov.tw/multiplehtml/b77824d42c5f462c8cce3fb775057cb0",
        "org": "財政部北區國稅局",
        # 116 年度綜所稅免稅額/標扣/薪扣/級距全部不調整（CPI 僅漲 1.87% < 3%），
        # 扣繳稅額表只由這些金額決定 → 居住者查表金額 116 年度與 115 年度相同。
        # 但「非居住者 6%/18% 門檻」是基本工資 × 1.5，會變（由 bli-grade 監控）。
        "note": "居住者查表金額 116＝115；非居住者門檻改由基本工資監控",
        "optional": True,
    },
    {
        # 這份公告是「扣繳稅額表是否需要更新」的權威依據
        "key": "mof-income-tax",
        "name": "綜合所得稅年度免稅額與扣除額公告",
        "url": ("https://www.mof.gov.tw/singlehtml/"
                "384fb3077bb349ea973e7fc6f13b6974"
                "?cntId=96d53b8c8d8b4d16954e5d2ffb460107"),
        "org": "財政部賦稅署",
    },
    {
        # 年度公告：遺產稅、贈與稅的免稅額、扣除額與課稅級距
        # 每年 11～12 月由財政部公告次年適用金額
        "key": "mof-estate",
        "name": "遺產稅與贈與稅年度金額",
        "url": ("https://www.mof.gov.tw/singlehtml/"
                "384fb3077bb349ea973e7fc6f13b6974"
                "?cntId=1ecba4d5f4a84ea3a8f4ab49b0898247"),
        "org": "財政部賦稅署",
    },
]

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")


def roc_year_now():
    """目前民國年"""
    return datetime.now().year - 1911


def fetch(url, timeout=30):
    """抓頁面，回傳 (status, text)。失敗回 (None, 錯誤訊息)。

    用 curl 而非 urllib：健保署的 Cloudflare 會擋 Python urllib 的
    TLS 指紋（403），但 curl 帶 Chrome UA 可以正常取得（200）。
    """
    import subprocess
    import tempfile
    tmp = None
    try:
        fd, tmp = tempfile.mkstemp(suffix=".html")
        os.close(fd)
        cmd = [
            "curl", "-s", "-L",
            "--max-time", str(timeout),
            "-A", UA,
            "-H", "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "-H", "Accept-Language: zh-TW,zh;q=0.9",
            "-o", tmp,
            "-w", "%{http_code}",
            url,
        ]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout + 10)
        code = (r.stdout or "").strip()
        if not os.path.exists(tmp) or os.path.getsize(tmp) == 0:
            return None, f"curl 無內容（code={code}）"
        raw = open(tmp, "rb").read()
        try:
            code_int = int(code)
        except ValueError:
            code_int = None
        if code_int and code_int >= 400:
            return code_int, f"HTTP {code_int}"
        for enc in ("utf-8", "big5", "cp950"):
            try:
                return code_int, raw.decode(enc)
            except UnicodeDecodeError:
                continue
        return code_int, raw.decode("utf-8", errors="ignore")
    except subprocess.TimeoutExpired:
        return None, "curl 逾時"
    except Exception as e:
        return None, str(e)
    finally:
        if tmp and os.path.exists(tmp):
            try:
                os.unlink(tmp)
            except Exception:
                pass


# 公告本體一定會出現的「生效」字樣
EFFECTIVE_HINTS = (
    "適用", "實施", "施行", "生效", "調整為", "修正為", "自116年", "自115年",
)

# 典型「頁面不存在 / 錯誤」特徵
ERROR_HINTS = (
    "找不到頁面", "頁面不存在", "系統發生錯誤", "404", "Not Found",
    "您所查詢的網頁", "資料不存在",
)

# 公告列表頁（如下載專區）用「表格 / 連結標題」呈現年度的結構特徵
STRUCTURE_HINTS = ("<td", "<li", 'title="', "<tr", "download")


def is_error_page(text):
    """判斷抓回來的是不是錯誤頁（健保署會回 200 但內容是錯誤頁）"""
    if len(text) < 3000:
        return True
    head = text[:3000]
    return any(h in head for h in ERROR_HINTS)


def strip_news(text):
    """剝除新聞列表區塊。

    健保署等網站的側欄／頁尾有 <ul class="newsList"> 新聞列表，
    標題可能剛好含「115年至116年…」，會被誤判成公告。
    """
    # 1. 移除 newsList 整個 ul
    text = re.sub(r'<ul[^>]*class="[^"]*newsList[^"]*"[^>]*>.*?</ul>', " ",
                  text, flags=re.S | re.I)
    # 2. 移除含 <time> 標籤的 li（其他形式的新聞列表）
    text = re.sub(r"<li[^>]*>(?:(?!</li>).)*?<time[^>]*>.*?</time>.*?</li>", " ",
                  text, flags=re.S | re.I)
    return text


def count_year(text, year):
    """計算「真正的公告」出現次數。

    只認「NNN年／NNN年度」，且上下文必須符合：
      a. 有生效字樣，或
      b. 緊鄰表格／下載連結結構（公告列表頁的寫法）

    這樣可以排除：
      ・側欄新聞標題「115年與116年健保費率…」
      ・金額數字（如 116,000）
    """
    if not text:
        return 0

    body = strip_news(text)
    total = 0

    for m in re.finditer(rf"{year}\s*(?:年度|年)", body):
        s = max(0, m.start() - 70)
        e = min(len(body), m.end() + 70)
        ctx = body[s:e]

        has_effective = any(h in ctx for h in EFFECTIVE_HINTS)
        has_structure = any(h in ctx for h in STRUCTURE_HINTS)

        if has_effective or has_structure:
            total += 1

    # 健保頁另一種寫法：116.01.01
    for m in re.finditer(rf"{year}\.\s*0?1\.\s*0?1", body):
        s = max(0, m.start() - 70)
        e = min(len(body), m.end() + 70)
        ctx = body[s:e]
        if any(h in ctx for h in EFFECTIVE_HINTS) or "生效" in ctx:
            total += 1

    return total


LIST_TITLE_RE = re.compile(
    r'<a[^>]*href="([^"]+)"[^>]*>\s*'
    r'<span[^>]*class="[^"]*numb[^"]*"[^>]*>\s*\d+\s*</span>\s*'
    r'<span[^>]*class="[^"]*title[^"]*"[^>]*>([^<]+)</span>\s*</a>',
    re.S | re.I,
)


def list_year_links(text, year):
    """從清單頁取出「標題含指定年度」的連結。回傳 [(href, 標題)]。"""
    out = []
    seen = set()
    for m in LIST_TITLE_RE.finditer(text or ""):
        href = m.group(1).strip()
        title = re.sub(r"\s+", " ", m.group(2)).strip()
        if not re.search(rf"(?<!\d){year}(?:\s*年|\.\s*0?1\.\s*0?1)", title):
            continue
        if href in seen:
            continue
        seen.add(href)
        out.append((href, title))
    return out


def page_is_draft(href):
    """目標頁是否標示「草案」（健保署草案頁的標題／內文會寫草案）。"""
    url = href if href.startswith("http") else "https://www.nhi.gov.tw" + href
    code, text = fetch(url)
    if code is None or not text:
        return False
    head = text[:20000]
    return "草案" in head


def tg_token():
    """從 secrets 說明檔解析 DSH bot token"""
    if not os.path.exists(TG_SECRET):
        return None
    t = io.open(TG_SECRET, encoding="utf-8").read()
    m = re.search(r"(\d{8,12}:[A-Za-z0-9_-]{30,40})", t)
    return m.group(1) if m else None


def send_tg(text, dry=False):
    if dry:
        print("\n--- [DRY] 以下是要發送的 TG 內容 ---")
        print(text)
        print("--- [DRY] 結束 ---")
        return True
    tok = tg_token()
    if not tok:
        print("!! 找不到 TG token，無法發送", file=sys.stderr)
        return False
    url = f"https://api.telegram.org/bot{tok}/sendMessage"
    # 4096 字元上限
    if len(text) > 3900:
        text = text[:3900] + "\n…（截斷）"
    data = urllib.parse.urlencode({
        "chat_id": TG_CHAT,
        "text": text,
        "disable_web_page_preview": "true",
    }).encode()
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data), timeout=25) as r:
            body = json.loads(r.read().decode())
            if not body.get("ok"):
                print("!! TG 回傳失敗：" + str(body), file=sys.stderr)
                return False
            return True
    except Exception as e:
        print("!! TG 發送例外：" + str(e), file=sys.stderr)
        return False


def load_state():
    if os.path.exists(STATE_FILE):
        try:
            return json.load(io.open(STATE_FILE, encoding="utf-8"))
        except Exception:
            pass
    return {"notified": {}, "fail_streak": {}, "last_run": None}


def save_state(st):
    os.makedirs(os.path.dirname(STATE_FILE), exist_ok=True)
    io.open(STATE_FILE, "w", encoding="utf-8").write(
        json.dumps(st, ensure_ascii=False, indent=1))


def log(line):
    os.makedirs(os.path.dirname(LOG_FILE), exist_ok=True)
    with io.open(LOG_FILE, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def selftest():
    """模擬發現新資料，實際發送一則 TG，驗證通知管道。"""
    cur = roc_year_now()
    nxt = cur + 1
    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    lines = [
        f"🔔 發現 {nxt} 年度新資料（民國 {nxt} 年）",
        "",
        "（這是自測訊息，不是真的偵測到）",
        "",
        "・勞保投保薪資分級表（勞動部勞工保險局）",
        "  https://www.bli.gov.tw/0005475.html",
        "  出現 3 處「116 年」字樣",
        "・健保保險費負擔金額表(三)（衛生福利部中央健康保險署）",
        "  https://www.nhi.gov.tw/ch/lp-2576-1.html",
        "  出現 2 處「116 年」字樣",
        "",
        "→ 確認資料無誤後再更新 tool.kscpb.com，不要直接改。",
        "",
        f"檢查時間：{now}　目前民國 {cur} 年",
    ]
    ok = send_tg("\n".join(lines))
    print("自測 TG：" + ("已送出，請查看 Telegram" if ok else "發送失敗"))
    return 0 if ok else 1


def main():
    if "--selftest" in sys.argv:
        return selftest()

    dry = "--dry" in sys.argv
    force = "--force" in sys.argv

    cur = roc_year_now()      # 115
    nxt = cur + 1             # 116

    # 測試用：--target-year 115 可以把「目標年度」指定成已存在的年度，
    # 用來驗證「找到資料 → 發通知 → 記錄已通知 → 下次不重複發」的完整流程。
    for i, a in enumerate(sys.argv):
        if a == "--target-year" and i + 1 < len(sys.argv):
            try:
                nxt = int(sys.argv[i + 1])
            except ValueError:
                pass

    now = datetime.now().strftime("%Y-%m-%d %H:%M")
    print(f"檢查時間 {now}　目前民國 {cur} 年，尋找 {nxt} 年度資料")
    print("-" * 60)

    state = load_state()
    if "notified" not in state:
        state["notified"] = {}
    if "fail_streak" not in state:
        state["fail_streak"] = {}

    newly = []      # 這次新發現的（正式）
    still = []      # 之前已通知過、現在還在
    missing = []    # 抓取失敗
    notyet = []     # 還沒有新年度的
    drafts = []     # 只有草案、尚未正式公告

    # 連續失敗計數（存在 state["fail_streak"]）
    if "fail_streak" not in state:
        state["fail_streak"] = {}

    for s in SOURCES:
        code, text = fetch(s["url"])
        if code is None:
            missing.append((s, text))
            streak = state["fail_streak"].get(s["key"], 0) + 1
            state["fail_streak"][s["key"]] = streak
            print(f"  ?  {s['name']}：抓取失敗（{text}）〔連續 {streak} 次〕")
            log(f"{now}\t{s['key']}\tFAIL\tstreak={streak}\t{text}")
            continue
        # 成功就歸零
        if state["fail_streak"].get(s["key"]):
            state["fail_streak"][s["key"]] = 0

        # 健保署錯誤頁也會回 200，內容要另外驗
        if is_error_page(text):
            streak = state["fail_streak"].get(s["key"], 0) + 1
            state["fail_streak"][s["key"]] = streak
            missing.append((s, "回傳錯誤頁（HTTP 200 但內容非目標頁）"))
            print(f"  ?  {s['name']}：回傳錯誤頁〔連續 {streak} 次〕")
            log(f"{now}\t{s['key']}\tERRORPAGE\tstreak={streak}")
            continue

        n_cur = count_year(text, cur)
        n_nxt = count_year(text, nxt)
        found = n_nxt > 0

        # 草案偵測：清單頁找到新年度連結後，逐頁確認內容是否標示「草案」
        draft_only = False
        if found and s.get("draft_check"):
            items = list_year_links(text, nxt)
            if items:
                nondraft = 0
                for href, _title in items:
                    if not page_is_draft(href):
                        nondraft += 1
                        break
                if nondraft == 0:
                    draft_only = True

        if found and draft_only:
            status = "DRAFT"
        else:
            status = "FOUND" if found else "nothing"
        log(f"{now}\t{s['key']}\t{status}\tcur={n_cur}\tnext={n_nxt}")

        if found and draft_only:
            drafts.append(s)
            print(f"  ◐  {s['name']}：出現 {nxt} 年草案（尚未正式公告）")
        elif found:
            already = state["notified"].get(s["key"])
            if already and not force:
                still.append(s)
                print(f"  ●  {s['name']}：已有 {nxt} 年資料（{n_nxt} 處）〔已通知過〕")
            else:
                # 注意：這裡只記錄「待通知」，不寫 state。
                # 要等 TG 發送成功後才寫，否則發送失敗就永久漏通知。
                newly.append((s, n_nxt))
                print(f"  ★  {s['name']}：出現 {nxt} 年資料（{n_nxt} 處）")
        else:
            notyet.append(s)
            extra = ""
            if s.get("expect"):
                extra = f"，預期 {s['expect']}"
            if s.get("optional"):
                extra += "〔不影響更新〕"
            print(f"  ─  {s['name']}：尚無 {nxt} 年"
                  f"（目前看到 {cur} 年 {n_cur} 處{extra}）")

    state["last_run"] = now

    print("-" * 60)
    print(f"新發現 {len(newly)} 項／已通知過 {len(still)} 項／"
          f"尚無 {len(notyet)} 項／草案 {len(drafts)} 項／失敗 {len(missing)} 項")

    # 連續失敗 3 次以上的來源（排程可能壞了）
    chronic = [(s, state["fail_streak"].get(s["key"], 0))
               for s in SOURCES
               if state["fail_streak"].get(s["key"], 0) >= 3]

    # ---------- 組通知 ----------
    if newly:
        lines = [f"🔔 發現 {nxt} 年度新資料（民國 {nxt} 年）", ""]
        for s, cnt in newly:
            lines.append(f"・{s['name']}（{s['org']}）")
            lines.append(f"  {s['url']}")
            lines.append(f"  出現 {cnt} 處「{nxt} 年」字樣")
        if still:
            lines.append("")
            lines.append("先前已通知過、目前仍存在：")
            for s in still:
                lines.append(f"・{s['name']}")
        if notyet:
            lines.append("")
            lines.append("尚未公布：")
            for s in notyet:
                tag = ""
                if s.get("expect"):
                    tag += f"（預期 {s['expect']}）"
                if s.get("optional"):
                    tag += "〔不影響更新〕"
                lines.append(f"・{s['name']}{tag}")
                if s.get("note"):
                    lines.append(f"  ※ {s['note']}")
        if chronic:
            lines.append("")
            lines.append("⚠️ 以下來源已連續失敗，請檢查：")
            for s, n in chronic:
                lines.append(f"・{s['name']}（連續 {n} 次）")
        lines.append("")
        lines.append("→ 確認資料無誤後再更新 tool.kscpb.com，不要直接改。")
        ok = send_tg("\n".join(lines), dry=dry)

        if ok:
            # 只有真的送出才記錄，避免發送失敗後永久漏通知
            for s, _cnt in newly:
                state["notified"][s["key"]] = now
            if not dry:
                save_state(state)
            print("\nTG 通知：已送出，已記錄 notified")
        else:
            if not dry:
                save_state(state)   # 仍更新 last_run，但不寫 notified
            print("\nTG 通知：發送失敗，下次會重試（notified 未寫入）")
    elif missing and len(missing) == len(SOURCES):
        # 全部失敗時也通知（可能是網路問題或被擋）
        txt = (f"⚠️ 年度資料檢查失敗\n\n所有來源都抓不到：\n" +
               "\n".join(f"・{s['name']}：{err}" for s, err in missing) +
               f"\n\n時間：{now}")
        ok = send_tg(txt, dry=dry)
        if not dry:
            save_state(state)
        print("\nTG 通知：" + ("已送出（全部失敗）" if ok else "發送失敗"))
    elif chronic:
        # 沒有新資料，但有來源連續失敗 → 值得提醒一次
        lines = [f"⚠️ 年度資料檢查異常", ""]
        lines.append("以下來源已連續多次抓取失敗，排程可能壞了：")
        for s, n in chronic:
            lines.append(f"・{s['name']}（連續 {n} 次）")
            lines.append(f"  {s['url']}")
        lines.append("")
        lines.append(f"檢查時間：{now}")
        ok = send_tg("\n".join(lines), dry=dry)
        if not dry:
            save_state(state)
        print("\nTG 通知：" + ("已送出（連續失敗告警）" if ok else "發送失敗"))
    else:
        if not dry:
            save_state(state)
        print("\n沒有新發現，不發通知（避免每天打擾）")

    return 0


if __name__ == "__main__":
    import urllib.parse
    sys.exit(main())
