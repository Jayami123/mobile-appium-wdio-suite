# Probe-only helper. Prints the centre of the first node matching a selector in a uiautomator XML dump.
# Usage: uinode.py <dump.xml> <id|text|class|desc> <value>. Prints "x y" or NOTFOUND.
import sys
import xml.etree.ElementTree as ET
import re

path, mode, value = sys.argv[1], sys.argv[2], sys.argv[3]
attr = {"id": "resource-id", "text": "text", "class": "class", "desc": "content-desc"}[mode]
root = ET.parse(path).getroot()
for node in root.iter("node"):
    if node.get(attr) == value:
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
        if m:
            x1, y1, x2, y2 = map(int, m.groups())
            print(f"{(x1 + x2) // 2} {(y1 + y2) // 2}")
            sys.exit(0)
print("NOTFOUND")
