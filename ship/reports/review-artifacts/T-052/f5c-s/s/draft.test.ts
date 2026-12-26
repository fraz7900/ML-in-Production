import {SafetyOutbox,cardPlace} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {EventBus} from "../../projects/yaarian/apps/mobile/src/events/bus";
import {FRIEND} from "../../projects/yaarian/apps/mobile/test-support/fixtures";
test("erasing the shown text retires the place, even when a later chat draft has identical words",()=>{
 const b=new SafetyOutbox({report:jest.fn(),block:jest.fn()},new EventBus());
 const p=cardPlace("r1");
 b.setDraftFor(FRIEND,"profile\0","same");b.draftShownAt(FRIEND,p,"profile\0");
 b.setDraftFor(FRIEND,"profile\0","");b.draftShownAt(FRIEND,p,"profile\0");
 b.setDraftFor(FRIEND,"chat\0m1","same");
 expect(b.draftFor(FRIEND,"profile\0")).toBe("");
 b.giveUpDraft(FRIEND,p);
 expect(b.draftFor(FRIEND,"chat\0m1")).toBe("same");
 expect(b.draft(FRIEND)).toBe("same");
});
