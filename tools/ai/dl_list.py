"""python3 tools/ai/dl_list.py <marker> <expected-count>  -> prints matching downloads (newer than marker), oldest first, one per line; exit 1 on mismatch."""
import sys
from common import downloads_since,die
if len(sys.argv)!=3: die('usage: dl_list.py <marker> <expected-count>')
print('\n'.join(downloads_since(sys.argv[1],int(sys.argv[2]))))
