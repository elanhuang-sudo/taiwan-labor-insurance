# -*- coding: utf-8 -*-
"""把 _shared/tools-core.js 的 CORE 區塊同步到 4 個新工具頁面。

用法： python _shared/inject_core.py
改完 tools-core.js 後執行一次；verify/verify_common.py 會檢查是否同步。
"""
import io
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHARED = os.path.join(ROOT, "_shared", "tools-core.js")
PAGES = ["overtime", "annual-leave", "severance", "other-withholding"]


def read(p):
    with io.open(p, encoding="utf-8") as f:
        return f.read()


def write(p, s):
    with io.open(p, "w", encoding="utf-8", newline="\n") as f:
        f.write(s)


def main():
    shared = read(SHARED)
    m = re.search(r"/\* CORE-BEGIN \*/(.*?)/\* CORE-END \*/", shared, re.S)
    if not m:
        print("✗ _shared/tools-core.js 找不到 CORE 區塊")
        return 1
    inner = m.group(1)

    for name in PAGES:
        page = os.path.join(ROOT, name, "index.html")
        if not os.path.isfile(page):
            print("跳過（不存在）：" + name)
            continue
        t = read(page)
        new, n = re.subn(
            r"/\* CORE-BEGIN \*/.*?/\* CORE-END \*/",
            lambda _: "/* CORE-BEGIN */" + inner + "/* CORE-END */",
            t,
            count=1,
            flags=re.S,
        )
        if n != 1:
            print("✗ %s 找不到 CORE 區塊" % name)
            return 1
        write(page, new)
        print("✓ 已同步：" + name)
    return 0


if __name__ == "__main__":
    sys.exit(main())
