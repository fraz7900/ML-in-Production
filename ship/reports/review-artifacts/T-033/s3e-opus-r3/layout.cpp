// Where does the failure message of a chat stand? The chat of ChatScreen/kit/ReportPanel/SignedInApp at a37a6c4d, laid out
// with React Native's own Yoga (compiled from node_modules/react-native/ReactCommon/yoga). Text heights are assumed:
// 19 per line at the default size 14. Not measured on a phone.
#include <yoga/Yoga.h>
#include <cstdio>
#include <initializer_list>

static YGNodeRef box(YGNodeRef parent) {
  YGNodeRef node = YGNodeNew();
  if (parent != nullptr) YGNodeInsertChild(parent, node, YGNodeGetChildCount(parent));
  return node;
}
static YGNodeRef leaf(YGNodeRef parent, float width, float height) {
  YGNodeRef node = box(parent);
  if (width > 0) YGNodeStyleSetWidth(node, width);
  YGNodeStyleSetHeight(node, height);
  return node;
}
static YGNodeRef row(YGNodeRef parent) {
  YGNodeRef node = box(parent);
  YGNodeStyleSetFlexDirection(node, YGFlexDirectionRow);
  YGNodeStyleSetFlexWrap(node, YGWrapWrap);
  YGNodeStyleSetGap(node, YGGutterAll, 8);
  return node;
}
static float topIn(YGNodeRef node, YGNodeRef ancestor) {
  float top = 0;
  for (YGNodeRef at = node; at != ancestor; at = YGNodeGetParent(at)) top += YGNodeLayoutGetTop(at);
  return top;
}

static const float LINE = 19;            // one line of text at size 14 (assumed)
static const float BUTTON = 24 + LINE;   // paddingVertical 12

struct Result { float viewport, content, blockBottom, noticeTop, noticeHeight; };

static Result chat(float width, float height, int messages, bool failed, float noticeLines) {
  YGNodeRef root = box(nullptr);
  YGNodeStyleSetWidth(root, width);
  YGNodeStyleSetHeight(root, height);
  YGNodeRef screen = box(root);
  YGNodeStyleSetFlex(screen, 1);
  YGNodeRef header = box(screen);
  YGNodeStyleSetPadding(header, YGEdgeTop, 56);
  YGNodeStyleSetPadding(header, YGEdgeBottom, 8);
  leaf(header, 0, BUTTON); // Back
  YGNodeRef scroll = box(screen);
  YGNodeStyleSetFlexGrow(scroll, 1);
  YGNodeStyleSetFlexShrink(scroll, 1);
  YGNodeStyleSetFlexDirection(scroll, YGFlexDirectionColumn);
  YGNodeStyleSetOverflow(scroll, YGOverflowScroll);
  YGNodeRef body = box(scroll);
  YGNodeStyleSetPadding(body, YGEdgeAll, 16);
  YGNodeStyleSetGap(body, YGGutterAll, 12);
  leaf(body, 0, 2 * LINE); // "calls are not available yet"
  for (int i = 0; i < messages; i++) {
    YGNodeRef message = box(body);
    YGNodeStyleSetGap(message, YGGutterAll, 2);
    leaf(message, 0, LINE);
    if (i % 2 == 0) leaf(message, 0, BUTTON); // "Report message" on the other person's
  }
  YGNodeRef field = box(body);
  YGNodeStyleSetGap(field, YGGutterAll, 4);
  leaf(field, 0, LINE);
  leaf(field, 0, LINE + 22);
  YGNodeRef sendRow = row(body);
  leaf(sendRow, 70, BUTTON);
  YGNodeRef panel = box(body);
  YGNodeStyleSetGap(panel, YGGutterAll, 8);
  YGNodeRef buttons = row(panel);
  leaf(buttons, 80, BUTTON);
  YGNodeRef block = leaf(buttons, 70, BUTTON);
  YGNodeRef notice = failed ? leaf(panel, 0, noticeLines * LINE) : nullptr;
  YGNodeRef emptyBox = box(root); // SafetyNotices with nothing to say: one empty line
  YGNodeStyleSetFlexShrink(emptyBox, 1);
  leaf(emptyBox, 0, LINE);
  YGNodeCalculateLayout(root, YGUndefined, YGUndefined, YGDirectionLTR);
  Result result = {YGNodeLayoutGetHeight(scroll), YGNodeLayoutGetHeight(body), topIn(block, body) + YGNodeLayoutGetHeight(block),
                   notice == nullptr ? 0 : topIn(notice, body), notice == nullptr ? 0 : YGNodeLayoutGetHeight(notice)};
  YGNodeFreeRecursive(root);
  return result;
}

int main() {
  const float phones[][2] = {{360, 640}, {393, 852}, {412, 915}};
  for (const auto& phone : phones) {
    for (int messages : {2, 6, 10, 30}) {
      const Result before = chat(phone[0], phone[1], messages, false, 1);
      const Result after = chat(phone[0], phone[1], messages, true, 1);
      const float most = before.content - before.viewport;
      const float offset = most > 0 ? most : 0; // the person has scrolled to the end to reach Block; nothing scrolls by itself
      const float seen = offset + after.viewport - after.noticeTop;
      const float visible = seen < 0 ? 0 : seen > after.noticeHeight ? after.noticeHeight : seen;
      printf("%.0fx%.0f, %2d messages: chat window %.0f, content %.0f, Block ends at %.0f; message %.0f..%.0f, visible %.0f of %.0f\n", phone[0], phone[1],
             messages, before.viewport, before.content, before.blockBottom - offset, after.noticeTop - offset, after.noticeTop + after.noticeHeight - offset, visible, after.noticeHeight);
    }
  }
  return 0;
}
