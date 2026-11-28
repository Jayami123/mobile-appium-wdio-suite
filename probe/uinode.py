# Probe-only helper. Reads a uiautomator XML dump.
# Usage: uinode.py <dump.xml> <id|text|class|desc> <value>  -> centre "x y" of the first match, or NOTFOUND
#        uinode.py <dump.xml> classall <value>              -> centres of every match, in document order
import re
import sys
import xml.etree.ElementTree as ET

path, mode, value = sys.argv[1], sys.argv[2], sys.argv[3]
root = ET.parse(path).getroot()


def centre(node):
    m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.get("bounds", ""))
    if not m:
        return None
    x1, y1, x2, y2 = map(int, m.groups())
    return f"{(x1 + x2) // 2} {(y1 + y2) // 2}"


if mode == "classall":
    for node in root.iter("node"):
        if node.get("class") == value:
            c = centre(node)
            if c:
                print(c)
    sys.exit(0)

attr = {"id": "resource-id", "text": "text", "class": "class", "desc": "content-desc"}[mode]
for node in root.iter("node"):
    if node.get(attr) == value:
        c = centre(node)
        if c:
            print(c)
            sys.exit(0)
print("NOTFOUND")
