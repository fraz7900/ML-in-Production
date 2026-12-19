# Yaarian store readiness

Official sources checked 2026-12-18. The [M1 plan](../tasks/M1-plan.md) defers store builds and lists the audit follow-ups as pre-beta blockers. Evidence uses [project rules](../PROJECT.md#yaarian), [shared contracts](../projects/yaarian/packages/shared/src/), **B** (`agent/T-016-yaarian-delivery`, `7df1c84`, backend README, migrations and routes), and **M** (`agent/T-010-yaarian-screens`, `42ce539`, mobile app). Branches are in progress. Gaps and work items are [inference].

## Apple App Store checklist

| Requirement | Official source and section | Yaarian today | Gap | Work item |
| --- | --- | --- | --- | --- |
| Filter objectionable posts, take reports and act promptly, block users, publish contact details. Random and anonymous chat are disallowed. | [App Review Guidelines · 1.2 User-Generated Content][apple-ugc] | Persistent handles, filtered discovery, fixed intros, friends-only chat and mutual call consent (project rules). B has a limited handle filter and report/block routes. M has profile and chat controls. | Broader filtering, staffed response and public contact not built. In-call controls are planned in [T-015](../tasks/T-015.md). | Filter handles and objectionable text before delivery, verify all report/block surfaces, and show reviewers the friend and consent flow. |
| Publish a privacy policy in-app and in store metadata. Explain collection, sharing, retention and deletion. Minimize data and obtain applicable consent. | [App Review Guidelines · 5.1.1 Data Collection and Storage and 5.1.2 Data Use and Sharing][apple-data] | Basic profile data and microphone purpose text (shared, M). | Policy not built. | Publish and link the policy. Verify permission prompts and vendor disclosures. |
| Let users initiate account deletion in-app, including associated data subject to legal retention. | [App Review Guidelines · 5.1.1(v) Account Sign-In][apple-data] and [Offering account deletion · Account deletion guidance][apple-delete] | In-app account creation and session storage (B, M). | Deletion not built. | Add the Settings flow below and verify completion and retained-data notices. |
| Declare app and SDK data, linkage and tracking. Supply applicable manifests, approved API reasons and signatures for listed binary SDKs. | [App privacy details · Types of data, Data use, Tracking][apple-label] [Privacy manifest files · Overview][apple-manifest] [Describing use of required reason API · Overview][apple-reasons] [Third-party SDK requirements · SDKs that require a privacy manifest and signature][apple-sdk] | Expo and LiveKit dependencies declared (M). | Label and release archive verification not built. | Inspect the final Xcode privacy report and bundled `PrivacyInfo.xcprivacy` files. Reconcile reason codes, SDK signatures and actual data flows with the label. |
| Use background services for their intended purpose. Keep core flows usable without push and keep sensitive data out of notifications. Obtain explicit consent and show a clear indication for microphone use. | [App Review Guidelines · 2.5 Software Requirements (2.5.4, 2.5.14)][apple-software] [4.5 Apple Sites and Services (4.5.4)][apple-push] [PushKit · Responding to VoIP Notifications, Overview][apple-voip] | B has foreground signaling and separate push payloads. Live audio is unrecorded (project rules). | Native incoming calls and device push not built. | Verify microphone permission, visible mic state and denied-push behavior. |
| Complete the age-rating questionnaire and override upward if the EULA minimum requires it. Give reviewers full access to account-gated flows. | [Set an app age rating · Age categories and override][apple-age] [App Review Guidelines · 2.1 App Completeness][apple-complete] | Registration requires 18+ self-declaration (B, M). No submission ([M1 plan](../tasks/M1-plan.md)). | Rating and review setup not built. | Declare messaging and UGC. Supply two review accounts and instructions to reach call consent. |

## Google Play checklist

| Requirement | Official source and section | Yaarian today | Gap | Work item |
| --- | --- | --- | --- | --- |
| Require acceptance of rules before UGC, prohibit objectionable behavior, and operate ongoing moderation with in-app reporting and blocking. | [User Generated Content · Full Policy][play-ugc] | Terms checkbox uses a placeholder version (M). Report/block routes and profile/chat controls exist (B, M). | Published rules and staffed moderation not built. | Link approved terms at signup, record acceptance, and test content/user reporting and blocking. |
| Social apps need public child-safety standards, in-app feedback, action on CSAM, lawful escalation and a designated Play Console contact. The policy also covers adults-only Social apps. | [Child Endangerment · Child Safety Standards Policy][play-child] [Child Safety Standards help · Frequently asked questions][play-child-help] | `minor_safety` reports and a preservation function (shared, B). | Published standards, designated contact, duty coverage and Play certification not built. | Publish the standards and monitored contact, rehearse escalation, and complete the Play declaration. |
| Use Play tools to block minors for covered core features including dating/matchmaking, random connections or anonymous communication. | [Age-Restricted Content and Functionality][play-age] | Persistent pseudonyms, chosen friends, no random pairing or dating feature (project rules). `ageAssurance` starts at `declared` (B). | Coverage likely does not apply to this flow [inference]. Store declarations not built. | Confirm classification at release, declare an adult audience and complete IARC. Enable Restrict Minor Access if covered. [Manage target audience · Fill out the “Target audience and content” section][play-target] [Content Ratings][play-rating] |
| Publish the privacy policy in-app and in Play Console and complete Data safety for app and SDK data. | [User Data · Privacy Policy][play-user] [Data safety · What developers need to disclose, Data types and purposes][play-data] | Backend inventory visible in B. | Policy and form not built. | Publish a public privacy page and verify the answers below against release traffic and vendors. |
| Offer an in-app deletion path and a working external request page listed in Play Console. Delete associated data and disclose legitimate retention. | [User Data · Account Deletion Requirement][play-user] [Account deletion requirements · Frequently asked questions][play-delete] | Accounts and sessions (B). | Both paths not built. | Ship both paths below and test the web request after uninstall. |
| Declare valid foreground service types and permissions when used. For Android 14+ targets, declare the use cases in Play Console. | [Android · Foreground service types, Phone call and Microphone][android-fgs] [Play · Foreground service requirements for Android 14 and Declaring your foreground service information in Google Play Console][play-fgs] | `RECORD_AUDIO` in Expo config (M). Background calling outside M1. | Call foreground service and declaration not built. | Submit the use case, user impact and demo video. |

## Operations before beta [inference]

- **Moderation.** Staff a restricted queue with a primary and backup. Assign and log each case through resolution. Page urgent child safety or imminent harm immediately and triage within one hour, around the clock. Acknowledge other reports within 24 hours and review within 72 hours. Track overdue cases and handoffs. [Apple 1.2 · User-Generated Content][apple-ugc] [Play UGC · Full Policy][play-ugc]
- **Child safety.** Publish a monitored safety contact in-app and on the standards page. Designate a named lead in Play Console. Remove known child sexual abuse material (CSAM) from user access, secure evidence, and record access and reporting receipts. Report confirmed CSAM to NCMEC or the relevant regional authority. Use the existing `preserved` flag for escalated reports with a floor of 365 days and no automatic purge (project rules, B). **Human/legal** sets reporting thresholds, timelines and jurisdictions. Where U.S. provider law applies, report qualifying apparent violations to NCMEC’s CyberTipline as soon as reasonably possible after actual knowledge and preserve required material securely for one year from submission. Establish the regional authority and emergency law-enforcement route. [Play Child Safety Standards Policy][play-child] [18 U.S.C. § 2258A(a), (h) · Duty To Report and Preservation][us-law]
- **Rules and appeals.** **Human/legal** approves versioned terms and public community rules that explicitly prohibit child sexual abuse and exploitation, harassment, threats and other objectionable conduct. Publish enforcement and appeal steps. Give a case reference and safe explanation, route appeals to another reviewer, target a decision within seven days, and protect reporter identities and evidence. [Play UGC · Full Policy][play-ugc] [Play Child Safety Standards Policy][play-child]

## Account deletion design [inference]

**App** › Settings › Account › Delete account. Confirm ownership and intent. Show timing, retention exceptions and completion status. **Web** › public Yaarian deletion page, linked in Play Console. Accept requests after uninstall. Issue an account deletion recovery code at signup and to existing signed-in users for browser verification. Route lost-code requests to trained staff using approved ownership checks. Require proof beyond a public handle. [Apple · Account deletion guidance][apple-delete] [Play · Account deletion FAQ][play-delete]

Use one retryable job. Stop discovery and new activity, revoke all sessions and close sockets, end calls and reconcile LiveKit cleanup, then purge the account, install ID, profile/settings, future push tokens, requests, friendships, consents, blocks, its chat threads and call metadata. Clear local session data and caches, propagate deletion to processors and expire backups on a disclosed schedule. Keep pending room-cleanup records until resolved, consistent with [project rules](../PROJECT.md#yaarian). Apply confirmed deletions after backup restores. [Play · Account deletion FAQ][play-delete]

B’s report rows reference accounts, messages and calls. In the deletion transaction, move the minimum evidence required for approved holds into restricted evidence storage and detach those references without weakening the preservation trigger. Coordinate deletion with new holds. Purge ordinary reports on deletion unless an approved exception applies (B’s normal expiry is 30 days by default). Keep preserved reports for at least 365 days and any longer applicable hold, with human/legal review for release. Document what is kept and why. [Apple · Account deletion guidance][apple-delete] [Play · Account Deletion Requirement][play-user] [18 U.S.C. § 2258A(h) · Preservation][us-law]

## Draft privacy answers [inference]

Draft mappings from B and the shared contracts. Mark stored data collected and linked to the user on Apple. Google purpose is App functionality unless noted. [Apple · Types of data, Data use, Tracking][apple-label] [Play · Data types and purposes, Data handling][play-data]

| Data | Apple draft | Google draft |
| --- | --- | --- |
| Handle and account ID | User ID · App Functionality | Name (nickname), User IDs · required, Account management |
| Interests and languages | Other User Content · Product Personalization | Other personal info · discovery personalization. Required status **unknown** for release. |
| Adult flag, assurance status and terms version | Other Data Types · App Functionality | Other personal info · required, Account management and Fraud prevention, security, and compliance |
| Friendships, consent and call history | Contacts (social graph), Product Interaction · App Functionality | Contacts (social graph and call history), App interactions · required status **unknown** |
| Chat messages | Emails or Text Messages · App Functionality | Other in-app messages · optional |
| Reports and evidence | Other User Content, possibly Customer Support · App Functionality. Final categories **unknown**. | Other user-generated content, plus underlying evidence types where applicable · optional, Fraud prevention, security, and compliance |
| Random install UUID and app version | Device ID. App-version category **unknown** · App Functionality | Device or other IDs · required, security. App-version category **unknown**. |
| Future push tokens | Device ID · App Functionality. Final category **unknown** | Device or other IDs · required/optional **unknown**. Token collection not built (B). |

LiveKit relays live audio without app recording (project rules). Retention in LiveKit and its telemetry are **unknown**. If audio is transient under store definitions, omit it from Apple’s label and answer Google’s collection question with ephemeral processing where eligible. Final SDK/hosting data (including IP, diagnostics and device signals), Apple tracking (draft No), Google sharing (draft No if all transfers qualify for exemptions) and transit encryption are **unknown** until verified. Google deletion is No today and Yes once both paths work. [Apple · Additional guidance, Tracking][apple-label] [Play · Data collection, Data sharing, Other app and data disclosures][play-data]

## Calling milestones

- **M1** covers foreground consent-gated LiveKit calls. Native background calling, CallKit, PushKit, real APNs/FCM and Android call foreground services are outside M1. [M1 plan](../tasks/M1-plan.md#not-in-m1)
- **Later iOS.** Send VoIP pushes only for eligible incoming rings. On the legacy delegate, report each VoIP push to CallKit during the callback via `reportNewIncomingCall`. On the newer delegate, report when `mustReport` is true. iOS terminates the app for a missed required report and may suppress delivery after repeated failures. Report promptly in native code while checking the server in parallel. Test stale-ring teardown, denied notifications and ordinary push for non-call events [inference]. [PushKit · legacy delegate, Discussion][apple-legacy] [PushKit · metadata delegate, Discussion][apple-meta] [Responding to VoIP Notifications · Overview][apple-voip]
- **Later Android.** For ongoing Telecom calls use `phoneCall`, `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_PHONE_CALL`, with `MANAGE_OWN_CALLS` or the default dialer role. If the service uses the `microphone` type, declare `FOREGROUND_SERVICE_MICROPHONE`, grant `RECORD_AUDIO` and start while visible unless an exemption applies. Keep the service perceptible, stoppable and limited to call duration. Test notification answer/end and background start restrictions [inference]. [Android · Phone call, Microphone][android-fgs] [Android · Restrictions on starting a foreground service from the background][android-start] [Play · Permissions for Foreground Services (FGS)][play-device]

## Decisions needed from the human [inference]

1. Which launch regions and age checks should we approve? Confirm store classification and local age rules with counsel.
2. Who owns safety coverage and appeals? Approve the staffing and response targets before beta.
3. Which reporting and evidence holds apply in each launch region? Have counsel approve retention, release and public policy wording.
4. How should support verify deletion requests from users who lose their recovery code? Approve the fallback and completion targets.

[apple-ugc]: https://developer.apple.com/app-store/review/guidelines/#user-generated-content
[apple-data]: https://developer.apple.com/app-store/review/guidelines/#privacy
[apple-delete]: https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion
[apple-label]: https://developer.apple.com/app-store/app-privacy-details/
[apple-manifest]: https://developer.apple.com/documentation/bundleresources/privacy-manifest-files
[apple-reasons]: https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api
[apple-sdk]: https://developer.apple.com/support/third-party-SDK-requirements/
[apple-software]: https://developer.apple.com/app-store/review/guidelines/#software-requirements
[apple-push]: https://developer.apple.com/app-store/review/guidelines/#apple-sites-and-services
[apple-complete]: https://developer.apple.com/app-store/review/guidelines/#app-completeness
[apple-age]: https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating
[apple-voip]: https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit
[apple-legacy]: https://developer.apple.com/documentation/pushkit/pkpushregistrydelegate/pushregistry%28_%3Adidreceiveincomingpushwith%3Afor%3Acompletion%3A%29
[apple-meta]: https://developer.apple.com/documentation/pushkit/pkpushregistrydelegate/pushregistry%28_%3Adidreceiveincomingvoippushwith%3Ametadata%3Awithcompletionhandler%3A%29
[play-ugc]: https://support.google.com/googleplay/android-developer/answer/9876937?hl=en
[play-child]: https://support.google.com/googleplay/android-developer/answer/9878809?hl=en
[play-child-help]: https://support.google.com/googleplay/android-developer/answer/14747720?hl=en
[play-age]: https://support.google.com/googleplay/android-developer/answer/16302250?hl=en
[play-target]: https://support.google.com/googleplay/android-developer/answer/9867159?hl=en
[play-rating]: https://support.google.com/googleplay/android-developer/answer/9898843?hl=en
[play-user]: https://support.google.com/googleplay/android-developer/answer/10144311?hl=en
[play-data]: https://support.google.com/googleplay/android-developer/answer/10787469?hl=en
[play-delete]: https://support.google.com/googleplay/android-developer/answer/13327111?hl=en
[play-fgs]: https://support.google.com/googleplay/android-developer/answer/13392821?hl=en
[play-device]: https://support.google.com/googleplay/android-developer/answer/16559646?hl=en
[android-fgs]: https://developer.android.com/develop/background-work/services/fgs/service-types
[android-start]: https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
[us-law]: https://uscode.house.gov/us/usc/119-118/t18/s2258A/
