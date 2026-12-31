# 用官方檔案核對 labor-insurance/index.html 的 ROWS（115 與 116 兩個年度）
#  勞保：勞保局 ODS「勞工保險普通事故及就業保險合計之保險費分擔金額表」
#  健保：健保署「全民健康保險保險費負擔金額表(三)」
import json, re, io, sys, os, math

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HTML = os.path.join(BASE, "labor-insurance", "index.html")
REPORT = os.path.join(BASE, "verify", "report.txt")

lines = []
total_errors = 0

def log(s=""):
    lines.append(s)

def half_up(x):
    """台灣慣例四捨五入（0.5 進位）。"""
    return int(math.floor(x + 0.5))

def load_bli(path):
    d = json.load(open(path, encoding="utf-8"))
    return {int(k): v for k, v in d.items()}

def load_nhi(path):
    nhi = {}
    for line in open(path, encoding="utf-8"):
        parts = line.split()
        if len(parts) == 8 and parts[0].isdigit():
            lvl = int(parts[0])
            wage = int(parts[1].replace(",", ""))
            nhi[wage] = {"level": lvl, "worker": int(parts[2]), "employer": int(parts[6])}
    return nhi

html = open(HTML, encoding="utf-8").read()

YEARS = {
    115: {
        "rows_var": "ROWS_115",
        "bli": os.path.join(BASE, "verify", "official-bli-115.json"),
        "nhi": os.path.join(BASE, "verify", "official-nhi-115.txt"),
        "nhi_min": 29500,
        "split_jiu": False,
    },
    116: {
        "rows_var": "ROWS_116",
        "bli": os.path.join(BASE, "verify", "official-bli-116.json"),
        "nhi": os.path.join(BASE, "verify", "official-nhi-116.txt"),
        "nhi_min": 30900,
        "split_jiu": True,
    },
}

for year, cfg in YEARS.items():
    log("=" * 50)
    log(f"【{year} 年度】")
    log("=" * 50)

    bli = load_bli(cfg["bli"])
    nhi = load_nhi(cfg["nhi"])
    log(f"官方勞保分擔表：{len(bli)} 級（{min(bli)} ~ {max(bli)}）")
    log(f"官方健保負擔表：{len(nhi)} 級（{min(nhi)} ~ {max(nhi)}）")

    m = re.search(r"var " + cfg["rows_var"] + r" = (\[[\s\S]*?\n  \]);", html)
    if not m:
        log(f"✗ 找不到 {cfg['rows_var']}")
        total_errors += 1
        continue
    rows = eval(m.group(1))
    F = {"no": 0, "lv": 1, "li": 2, "le": 3, "wf": 4, "hi": 5, "he": 6, "lp": 7, "ti": 8, "te": 9, "memo": 10}
    log(f"網頁 {cfg['rows_var']}：{len(rows)} 列")
    log()

    # 勞保（含就保）：依級距對照
    def expected_bli(lv):
        if lv <= 11100:
            return bli[11100]
        if lv in bli:
            return bli[lv]
        if cfg["split_jiu"]:
            # 116 年起就保與勞保脫鉤
            if lv <= 48200:
                return bli[48200]
            return bli[50600]
        # 115：就保上限 45,800，與勞保相同
        return bli[45800]

    log("=== 勞保／就保比對 ===")
    err2 = 0
    for r in rows:
        lv = r[F["lv"]]
        e = expected_bli(lv)
        if e["worker"] != r[F["li"]] or e["employer"] != r[F["le"]]:
            log(f"✗ {lv}：網頁 {r[F['li']]}/{r[F['le']]} vs 官方 {e['worker']}/{e['employer']}")
            err2 += 1
    log(f"比對 {len(rows)} 列 → " + ("全部相符 ✔" if err2 == 0 else f"{err2} 筆不符 ✘"))
    log()

    # 健保：低於下限者用第 1 級
    log("=== 健保（本人 / 投保單位）比對 ===")
    err3 = 0
    for r in rows:
        lv = r[F["lv"]]
        key = lv if lv >= cfg["nhi_min"] else cfg["nhi_min"]
        e = nhi[key]
        if e["worker"] != r[F["hi"]] or e["employer"] != r[F["he"]]:
            log(f"✗ {lv}：網頁 {r[F['hi']]}/{r[F['he']]} vs 官方 {e['worker']}/{e['employer']}")
            err3 += 1
    log(f"比對 {len(rows)} 列 → " + ("全部相符 ✔" if err3 == 0 else f"{err3} 筆不符 ✘"))
    log()

    # 勞退
    log("=== 勞退 6%（下限 1,500／上限 150,000）比對 ===")
    err4 = 0
    for r in rows:
        lv = r[F["lv"]]
        base = min(max(lv, 1500), 150000)
        expect = half_up(base * 0.06)
        if expect != r[F["lp"]]:
            log(f"✗ {lv}：網頁 {r[F['lp']]} vs 公式 {expect}")
            err4 += 1
    log(f"比對 {len(rows)} 列 → " + ("全部相符 ✔" if err4 == 0 else f"{err4} 筆不符 ✘"))
    log()

    # 墊償
    log("=== 墊償基金 0.025% 比對 ===")
    err5 = 0
    for r in rows:
        lv = r[F["lv"]]
        base = min(max(lv, 11100), 45800)
        expect = half_up(base * 0.00025)
        if expect != r[F["wf"]]:
            log(f"✗ {lv}：網頁 {r[F['wf']]} vs 公式 {expect}")
            err5 += 1
    log(f"比對 {len(rows)} 列 → " + ("全部相符 ✔" if err5 == 0 else f"{err5} 筆不符 ✘"))
    log()

    # 合計一致性
    log("=== 合計＝各項加總 ===")
    err6 = 0
    for r in rows:
        if r[F["li"]] + r[F["hi"]] != r[F["ti"]]:
            log(f"✗ {r[F['lv']]} 勞工合計")
            err6 += 1
        if r[F["le"]] + r[F["wf"]] + r[F["he"]] + r[F["lp"]] != r[F["te"]]:
            log(f"✗ {r[F['lv']]} 單位合計")
            err6 += 1
    log("全部相符 ✔" if err6 == 0 else f"{err6} 筆不符 ✘")
    log()

    sub = err2 + err3 + err4 + err5 + err6
    total_errors += sub
    log(f"{year} 年度錯誤數：{sub}")
    log()

log("=" * 40)
log("總錯誤數：" + str(total_errors))
log("結果：" + ("全部通過 ✔" if total_errors == 0 else "有錯誤 ✘"))

io.open(REPORT, "w", encoding="utf-8").write("\n".join(lines))
print("report written, errors =", total_errors)
