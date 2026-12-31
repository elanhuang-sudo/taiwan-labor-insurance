# -*- coding: utf-8 -*-
"""檢查 4 個新工具頁面的共用核心是否與 _shared/tools-core.js 一致。

用法： python verify/verify_common.py
- 每個頁面必須有 CORE-BEGIN/CORE-END、CALC-BEGIN/CALC-END、_verify.js。
- 4 頁的 CORE 區塊正規化換行與行尾空白後，必須與 _shared/tools-core.js 的 CORE 區塊相同。
- 頁面的 CALC 區塊不得出現 new Date("YYYY-MM-DD") 這種依時區解讀的寫法。
"""
import io
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CORE_FILE = os.path.join(ROOT, "_shared", "tools-core.js")
PAGES = ["overtime", "annual-leave", "severance", "other-withholding"]


def read(p):
    with io.open(p, encoding="utf-8") as f:
        return f.read()


def block(text, name):
    m = re.search(r"/\* " + name + r"-BEGIN \*/(.*?)/\* " + name + r"-END \*/", text, re.S)
    return m.group(1) if m else None


def norm(s):
    return "\n".join(line.rstrip() for line in s.replace("\r\n", "\n").replace("\r", "\n").split("\n")).strip()


def main():
    errors = 0

    def fail(msg):
        nonlocal errors
        errors += 1
        print("✗ " + msg)

    shared = block(read(CORE_FILE), "CORE")
    if shared is None:
        fail("_shared/tools-core.js 找不到 CORE 區塊")
        print("共 %d 個錯誤" % errors)
        return 1
    shared_n = norm(shared)
    print("共用核心 CORE 區塊：%d 行" % len(shared_n.split("\n")))

    for name in PAGES:
        page = os.path.join(ROOT, name, "index.html")
        if not os.path.isfile(page):
            fail("%s/index.html 不存在" % name)
            continue
        t = read(page)

        core = block(t, "CORE")
        calc = block(t, "CALC")
        if core is None:
            fail("%s：找不到 CORE 區塊" % name)
        elif norm(core) != shared_n:
            fail("%s：CORE 區塊與 _shared/tools-core.js 不一致（請同步）" % name)
        else:
            print("✓ %s：CORE 區塊一致" % name)

        if calc is None:
            fail("%s：找不到 CALC 區塊" % name)
        else:
            if re.search(r'new\s+Date\s*\(\s*["\']\d{4}-\d{2}-\d{2}', calc):
                fail("%s：CALC 區塊出現 new Date(\"YYYY-MM-DD\")，請改用 Core.parseDate" % name)
            if re.search(r"\bdocument\b|\bwindow\b", calc):
                fail("%s：CALC 區塊不得碰 document/window" % name)
            print("✓ %s：CALC 區塊 %d 行" % (name, len(calc.strip().split("\n"))))

        vj = os.path.join(ROOT, name, "_verify.js")
        if not os.path.isfile(vj):
            fail("%s/_verify.js 不存在" % name)
        else:
            print("✓ %s：_verify.js 存在" % name)

        for marker in ("/* CALC-BEGIN */", "/* CALC-END */"):
            if marker not in t:
                fail("%s：缺少 %s" % (name, marker))

    print()
    if errors:
        print("共 %d 個錯誤 ✗" % errors)
        return 1
    print("全部通過 ✔")
    return 0


if __name__ == "__main__":
    sys.exit(main())
