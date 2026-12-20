"""D-093 section 1 examples. The letter stands for the viewer's entire projection."""
def revision(served, current):
    r, old = served
    return r + int(old != current)

# A hidden excursion may roll back before marking.
original = (7, 'A')
assert revision(original, 'B') == 8
assert revision(original, 'A') == 7

# After B is marked, returning to A advances again.
marked = (revision(original, 'B'), 'B')
assert revision(marked, 'A') == 9
# This includes the accepted case where the send after the mark failed.
# Reusing 7 for A after observing B would leave the receiver on B.
assert 7 <= marked[0] < revision(marked, 'A')
