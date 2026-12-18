import sys, pymupdf4llm
src, out = sys.argv[1], sys.argv[2]
md = pymupdf4llm.to_markdown(src, show_progress=False)
open(out, "w").write(md)
print(len(md))
