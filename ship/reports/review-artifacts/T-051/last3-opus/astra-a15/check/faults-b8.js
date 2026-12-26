// Review only (b8, question 7): a button or field that is dead on ONE screen and works on the others. `from` exactly once.
const PANEL = "ui/ReportPanel.tsx";
const SETUP = "screens/ProfileSetupScreen.tsx";
const APP = "SignedInApp.tsx";
const CATEGORY = "onPress={() => setCategory(item.value)}";
const LANGUAGE = "onPress={() => setDraft(toggleDraftLanguage(draft, code, catalog))}";
module.exports = {
  catDeadLeft: { file: PANEL, from: CATEGORY, to: "onPress={() => (openOnly ? undefined : setCategory(item.value))}" },
  catDeadChat: { file: PANEL, from: CATEGORY, to: "onPress={() => (target.context === \"profile\" ? setCategory(item.value) : undefined)}" },
  chipDeadInEdit: { file: SETUP, from: LANGUAGE, to: "onPress={() => (initial === undefined ? setDraft(toggleDraftLanguage(draft, code, catalog)) : undefined)}" },
  bioDeadInSetup: { file: SETUP, from: "setDraft((current) => ({ ...current, bio: text }));", to: "if (initial !== undefined) setDraft((current) => ({ ...current, bio: text }));" },
  tabsDeadInEdit: { file: APP, from: "if (editingProfile && editSaving) return;", to: "if (editingProfile && !editDirty) return;" },
};
