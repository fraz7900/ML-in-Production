// The card of PracticeCard.tsx laid out by React Native's own layout engine (ReactCommon/yoga of the installed version).
// Styles are copied from the file; only the height of a line and the letters a line holds are assumed (17 a line, 7.2 a
// letter at 14 pt; the title 18 pt), both times the type size. Prints where the buttons lie, without and with the sentence.
#include <yoga/Yoga.h>
#include <cmath>
#include <cstdio>
#include <string>
#include <vector>

struct Words { int letters; float line; float letter; int maxLines; };
static float type = 1;
static YGSize measure(YGNodeConstRef node, float width, YGMeasureMode mode, float, YGMeasureMode) {
  auto* w = static_cast<Words*>(YGNodeGetContext(node));
  float all = w->letters * w->letter * type;
  float room = mode == YGMeasureModeUndefined ? all : width;
  int lines = std::max(1, (int)std::ceil(all / room));
  if (w->maxLines) lines = std::min(lines, w->maxLines);
  return {std::min(all, room), lines * w->line * type};
}
static YGNodeRef text(Words* w) { auto n = YGNodeNew(); YGNodeSetContext(n, w); YGNodeSetMeasureFunc(n, measure); return n; }
static void add(YGNodeRef parent, YGNodeRef child) { YGNodeInsertChild(parent, child, YGNodeGetChildCount(parent)); }
static YGNodeRef button(Words* w) {
  auto n = YGNodeNew();
  YGNodeStyleSetMinHeight(n, 48); YGNodeStyleSetPadding(n, YGEdgeVertical, 12); YGNodeStyleSetPadding(n, YGEdgeHorizontal, 16);
  YGNodeStyleSetAlignItems(n, YGAlignCenter); YGNodeStyleSetJustifyContent(n, YGJustifyCenter);
  add(n, text(w));
  return n;
}
static float top(YGNodeRef n) { float y = 0; for (; n; n = YGNodeGetParent(n)) y += YGNodeLayoutGetTop(n); return y; }

// where: 0 no sentence, 1 in the scrolling part (this head), 2 under the answers (before), 3 a repair: under the answers in
// a small scrolling part of its own that gives way first, at least one line and a half high.
static void draw(int where, float width, float height) {
  static Words title{34, 21.5f, 9.4f, 0}, sentence{52, 17, 7.2f, 0}, microphone{81, 17, 7.2f, 0}, report{15, 17, 7.2f, 0},
      yes{19, 17, 7.6f, 0}, no{7, 17, 7.6f, 0}, more{1, 17, 7.2f, 1};
  auto screen = YGNodeNew(); YGNodeStyleSetWidth(screen, width); YGNodeStyleSetHeight(screen, height);
  auto card = YGNodeNew(); YGNodeStyleSetPositionType(card, YGPositionTypeAbsolute);
  YGNodeStyleSetPosition(card, YGEdgeTop, 0); YGNodeStyleSetPosition(card, YGEdgeLeft, 0); YGNodeStyleSetPosition(card, YGEdgeRight, 0);
  YGNodeStyleSetMaxHeightPercent(card, 60); YGNodeStyleSetPadding(card, YGEdgeTop, 24); YGNodeStyleSetBorder(card, YGEdgeBottom, 1);
  add(screen, card);
  auto scroll = YGNodeNew(); YGNodeStyleSetOverflow(scroll, YGOverflowScroll); YGNodeStyleSetFlexGrow(scroll, 0); YGNodeStyleSetFlexShrink(scroll, 1);
  add(card, scroll);
  auto body = YGNodeNew(); YGNodeStyleSetPadding(body, YGEdgeAll, 16); YGNodeStyleSetGap(body, YGGutterAll, 8);
  add(scroll, body);
  add(body, text(&title)); add(body, text(&sentence));
  YGNodeRef said = where ? text(&microphone) : nullptr;
  if (where == 1) add(body, said);
  auto r = button(&report); add(body, r);
  auto buttons = YGNodeNew(); YGNodeStyleSetPadding(buttons, YGEdgeHorizontal, 16); YGNodeStyleSetPadding(buttons, YGEdgeBottom, 12); YGNodeStyleSetGap(buttons, YGGutterAll, 8);
  add(card, buttons);
  auto y = button(&yes), n = button(&no); add(buttons, y); add(buttons, n);
  if (where == 2) add(buttons, said);
  add(buttons, text(&more));
  if (where == 3) {
    auto own = YGNodeNew(); YGNodeStyleSetOverflow(own, YGOverflowScroll); YGNodeStyleSetFlexShrink(own, 1000); YGNodeStyleSetMinHeight(own, 25 * type);
    YGNodeStyleSetPadding(own, YGEdgeHorizontal, 16);
    add(own, said); add(card, own);
  }
  YGNodeCalculateLayout(screen, width, height, YGDirectionLTR);
  auto line = [](const char* name, YGNodeRef x) { std::printf("  %s %.0f-%.0f", name, top(x), top(x) + YGNodeLayoutGetHeight(x)); };
  std::printf("%-22s", where == 0 ? "no sentence" : where == 1 ? "in the scrolling part" : where == 2 ? "under the answers" : "repair, own part");
  line("report", r); line("YES", y); line("NOT NOW", n);
  if (said) line("sentence", said);
  std::printf("  scroll window ends %.0f  card %.0f of at most %.0f\n", top(scroll) + YGNodeLayoutGetHeight(scroll), YGNodeLayoutGetHeight(card), height * 0.6f);
  YGNodeFreeRecursive(screen);
}

int main() {
  struct { const char* name; float w, h, t; } phones[] = {
      {"360x800, normal type", 360, 800, 1}, {"390x844, normal type", 390, 844, 1}, {"360x640, normal type", 360, 640, 1},
      {"360x800, type 1.3", 360, 800, 1.3f}, {"360x800, type 2", 360, 800, 2}, {"390x844, type 3.1", 390, 844, 3.1f}};
  for (auto& p : phones) { type = p.t; std::printf("%s\n", p.name); /* 3, the repair, was never compiled or measured: dcg stopped it */ for (int where : {0, 1, 2}) draw(where, p.w, p.h); }
}
