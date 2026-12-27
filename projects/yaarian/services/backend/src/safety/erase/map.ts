type Disposition = "goes" | "emptied" | "reset" | "stays" | "barred" | "retained" | "operational";
type Step = "chat" | "profile" | "consent" | "calls" | "requests" | "final" | "closing" | "receipts" | "practice" | "bar-lift";
type Statistics = "off" | "sampled";

type EraseTable = {
  disposition: Disposition;
  reason: string;
  emptiedBy: Step | null;
  countBeforeFinish: boolean;
  countExemption?: string;
  columns: readonly (readonly [
    names: readonly string[], disposition: Disposition, reason: string,
    statistics?: Statistics | undefined, step?: Step,
  ])[];
  foreignKeys?: Record<string, readonly [link: string, disposition: Disposition, reason: string]>;
  expressions?: Record<string, readonly [statistics: Statistics, reason: string]>;
};

export const eraseMap: Readonly<Record<string, EraseTable>> = {
  account_erasures: {
    disposition: "stays", reason: "Keep the deletion receipt and deadline. Small clean clears its expired sign-in hash.", emptiedBy: "receipts", countBeforeFinish: false,
    columns: [
      [["account_id"], "stays", "Opaque account id identifies the deletion receipt.", "sampled"],
      [["asked_at", "due_at"], "stays", "Request time and promised deadline."],
      [["sign_in_hash"], "emptied", "Receipt authentication hash expires after one day.", "off"],
      [["sign_in_kept_until"], "emptied", "Clear with the expired receipt hash."],
    ],
    foreignKeys: { account_erasures_account_id_fkey: ["account_id → accounts(id)", "stays", "Account shell stays."] },
  },
  accounts: {
    disposition: "stays", reason: "Keep the account shell and reserve the handle.", emptiedBy: "profile", countBeforeFinish: false,
    columns: [
      [["id"], "stays", "Opaque account id anchors the shell.", "sampled"],
      [["lock_seq", "line_id", "created_at", "closed_at", "barred_at"], "stays", "Shell ordering, lineage and lifecycle dates."],
      [["status"], "stays", "Fixed account status vocabulary.", "sampled"],
      [["handle"], "stays", "Keep the chosen handle taken.", "off"],
      [["interests", "languages"], "emptied", "Empty arrays of fixed catalog codes.", "sampled"],
      [["bio"], "emptied", "Clear personal prose to the empty string required by NOT NULL.", "off"],
      [["quiet_hours"], "emptied", "Strict object of two UTC minute values; no text or identifiers.", "sampled"],
      [["client_version"], "emptied", "Validated numeric app version.", "sampled"],
      [["email_confirmed_at"], "emptied", "Remove the email confirmation time."],
      [["terms_version"], "emptied", "Remove the terms version date; S2 must address the current NOT NULL constraint."],
      [["declared_adult", "receive_calls", "practice_requests", "call_settings_revision", "profile_set"], "reset", "Use fixed values for the erased profile."],
      [["age_assurance"], "reset", "Fixed age-assurance vocabulary.", "sampled"],
      [["suspended_until"], "barred", "Keep the bar's end time until lifted.", undefined, "bar-lift"],
      [["status_reason"], "barred", "Fixed staff reason vocabulary until the bar is lifted.", "sampled", "bar-lift"],
      [["install_hash"], "barred", "Keep the installation hash while barred; clear on closure.", "off", "bar-lift"],
      [["install_id"], "emptied", "Already constrained to be null."],
    ],
    expressions: { "accounts_handle.1": ["off", "Lowercased chosen handle."] },
  },
  blocks: {
    disposition: "stays", reason: "Preserve who blocked whom.", emptiedBy: null, countBeforeFinish: false,
    columns: [[["blocker", "target"], "stays", "Opaque account ids preserve the block.", "sampled"]],
    foreignKeys: {
      blocks_blocker_fkey: ["blocker → accounts(id)", "stays", "Blocker's shell stays."],
      blocks_target_fkey: ["target → accounts(id)", "stays", "Target's shell stays."],
    },
  },
  call_attendance: {
    disposition: "goes", reason: "Practice attendance is handled before enabling practice.", emptiedBy: "practice", countBeforeFinish: true,
    columns: [
      [["account_id", "call_id", "participant_sid", "room_sid"], "goes", "Opaque account, call and LiveKit ids.", "sampled"],
      [["joined_at", "left_at"], "goes", "Practice attendance times."],
      [["left_source"], "goes", "Fixed departure-source vocabulary.", "sampled"],
    ],
    foreignKeys: {
      call_attendance_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      call_attendance_call_id_fkey: ["call_id → call_refs(id)", "goes", "Bare call id stays."],
    },
  },
  call_kind_restrictions: {
    disposition: "stays", reason: "Staff restrictions survive deletion.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["account_id"], "stays", "Opaque account id of the restricted person.", "sampled"],
      [["kind"], "stays", "Fixed call-kind vocabulary.", "sampled"],
      [["restricted_until"], "stays", "Restriction deadline."],
    ],
    foreignKeys: { call_kind_restrictions_account_id_fkey: ["account_id → accounts(id)", "stays", "Account shell stays."] },
  },
  call_kind_switches: {
    disposition: "stays", reason: "Server-wide feature settings.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["kind"], "stays", "Fixed call-kind vocabulary.", "sampled"],
      [["enabled", "updated_at"], "stays", "Server-wide switch and last update."],
    ],
  },
  call_participants: {
    disposition: "goes", reason: "Participant mappings go with the call.", emptiedBy: "calls", countBeforeFinish: true,
    columns: [[["account_id", "call_id", "identity"], "goes", "Opaque account, call and media participant ids.", "sampled"]],
    foreignKeys: {
      call_participants_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      call_participants_call_id_fkey: ["call_id → calls(id)", "goes", "Remove participant mappings before the call."],
    },
  },
  call_refs: {
    disposition: "stays", reason: "Keep the bare id for room reconciliation and reports.", emptiedBy: null, countBeforeFinish: false,
    columns: [[["id"], "stays", "Opaque call id without a person.", "sampled"]],
  },
  calls: {
    disposition: "goes", reason: "Erase ended friend calls after room work settles. Practice is deferred.", emptiedBy: "calls", countBeforeFinish: true,
    columns: [
      [["id", "caller", "callee", "friendship_id", "talk_request_id"], "goes", "Opaque call, account, friendship and request ids.", "sampled"],
      [["room_nonce", "room_sid"], "goes", "Opaque room nonce and LiveKit id.", "sampled"],
      [["kind", "state", "end_kind", "talk_request_expected_status"], "goes", "Fixed call and request state vocabulary.", "sampled"],
      [["created_at", "accepted_at", "ended_at", "planned_end_at", "ring_expires_at"], "goes", "Call lifecycle times."],
      [["room_provisioned_once", "room_ready_at", "room_retry_at", "latest_token_exp_at"], "goes", "Room lifecycle and token expiry."],
      [["accept_session_digest"], "goes", "Digest binds acceptance to a session.", "off"],
    ],
    foreignKeys: {
      calls_callee_fkey: ["callee → accounts(id)", "goes", "Callee's shell stays."],
      calls_caller_fkey: ["caller → accounts(id)", "goes", "Caller's shell stays."],
      calls_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove friend calls before the bare friendship."],
      calls_talk_request_binding_fkey: [
        "talk_request_id, kind, caller, callee, talk_request_expected_status → talk_requests(id, kind, requester, recipient, status)",
        "goes", "Remove practice calls before the requests that authorized them.",
      ],
    },
    expressions: {
      "active_call_pair.1": ["sampled", "Lower-sorting opaque account id."],
      "active_call_pair.2": ["sampled", "Higher-sorting opaque account id."],
      "calls_one_live_per_person.1": ["sampled", "Ranges derived from opaque account ids for live-call exclusion."],
    },
  },
  consent_era: {
    disposition: "stays", reason: "Server-wide consent era.", emptiedBy: null, countBeforeFinish: false,
    columns: [[["singleton", "era", "changed_at"], "stays", "Current era and its change time."]],
  },
  consent_ops: {
    disposition: "goes", reason: "Accepted consent operations for an ended pair.", emptiedBy: "consent", countBeforeFinish: true,
    columns: [
      [["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", "sampled"],
      [["writer", "op"], "goes", "Random writer and operation UUIDs."],
    ],
    foreignKeys: { consent_ops_friendship_id_account_id_writer_fkey: [
      "friendship_id, account_id, writer → consent_writers(friendship_id, account_id, writer)", "goes", "Batch operations first; deleting the writer cascades.",
    ] },
  },
  consent_owners: {
    disposition: "goes", reason: "Per-person consent ordering for an ended pair.", emptiedBy: "consent", countBeforeFinish: true,
    columns: [
      [["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", "sampled"],
      [["own_version", "write_stamp", "confirmed_revision", "confirmed_value", "generation", "reply_seen_a", "reply_seen_b"], "goes", "Consent ordering and projection state."],
    ],
    foreignKeys: {
      consent_owners_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      consent_owners_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove owners before the bare friendship."],
    },
  },
  consent_writers: {
    disposition: "goes", reason: "Per-writer consent ordering for an ended pair.", emptiedBy: "consent", countBeforeFinish: true,
    columns: [
      [["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", "sampled"],
      [["writer", "high", "last_off"], "goes", "Random writer UUID and ordering counters."],
    ],
    foreignKeys: { consent_writers_friendship_id_account_id_fkey: [
      "friendship_id, account_id → consent_owners(friendship_id, account_id)", "goes", "Remove writers before their owners.",
    ] },
  },
  consents: {
    disposition: "goes", reason: "Private consent of the ended pair.", emptiedBy: "consent", countBeforeFinish: true,
    columns: [[["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", "sampled"]],
    foreignKeys: {
      consents_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      consents_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove consents before the bare friendship."],
    },
  },
  erase_line: {
    disposition: "stays", reason: "Shared reporting and erasure cutoff.", emptiedBy: null, countBeforeFinish: false,
    columns: [[["id", "line"], "stays", "Singleton key and monotonic cutoff time."]],
  },
  friend_requests: {
    disposition: "goes", reason: "Requests of all outcomes expire from storage after 16 days.", emptiedBy: "requests", countBeforeFinish: true,
    columns: [
      [["id", "sender", "recipient"], "goes", "Opaque request and account ids.", "sampled"],
      [["intro_language", "intro_interest", "intro_prompt_id", "status"], "goes", "Fixed language, interest, prompt and status codes.", "sampled"],
      [["created_at", "expires_at", "held"], "goes", "Request timing and delivery state."],
    ],
    foreignKeys: {
      friend_requests_recipient_fkey: ["recipient → accounts(id)", "goes", "Recipient's shell stays."],
      friend_requests_sender_fkey: ["sender → accounts(id)", "goes", "Sender's shell stays."],
    },
    expressions: {
      "pending_request_pair.1": ["sampled", "Lower-sorting opaque account id."],
      "pending_request_pair.2": ["sampled", "Higher-sorting opaque account id."],
    },
  },
  friendships: {
    disposition: "goes", reason: "Keep the bare relationship until either account is erased.", emptiedBy: "final", countBeforeFinish: true,
    columns: [
      [["id", "account_a", "account_b"], "goes", "Opaque friendship and account ids for final removal.", "sampled"],
      [["since", "removed_at", "chat_erased_at"], "goes", "Bare relationship dates for final removal."],
      [["opener_asked_by"], "emptied", "Opaque account id from the accepted question.", "sampled", "chat"],
      [["opener_interest", "opener_language", "opener_prompt_id"], "emptied", "Fixed catalog codes for the question.", "sampled", "chat"],
      [["consent_confirmed_revision_a", "consent_confirmed_revision_b", "consent_confirmed_value_a", "consent_confirmed_value_b", "warmed_up_at"], "emptied", "Clear projections and warmup.", undefined, "consent"],
      [["consent_generation_a", "consent_generation_b", "consent_write_stamp_a", "consent_write_stamp_b"], "reset", "Zero the ordering counters.", undefined, "consent"],
    ],
    foreignKeys: {
      friendships_account_a_fkey: ["account_a → accounts(id)", "goes", "First account's shell stays."],
      friendships_account_b_fkey: ["account_b → accounts(id)", "goes", "Second account's shell stays."],
    },
  },
  invitations: {
    disposition: "goes", reason: "Registration claims the code by deleting it. Small clean deletes unused codes one day after expiry.", emptiedBy: "receipts", countBeforeFinish: true,
    columns: [
      [["code_hash"], "goes", "Invitation credential hash.", "off"],
      [["after_account_id"], "goes", "Opaque account id for a linked invitation.", "sampled"],
      [["created_at", "expires_at"], "goes", "Code issuance and expiry times."],
    ],
    foreignKeys: { invitations_after_account_id_fkey: ["after_account_id → accounts(id)", "goes", "Account shell stays."] },
  },
  livekit_inbox: {
    disposition: "operational", reason: "Keep unresolved webhook work until room reconciliation completes.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["event_id", "identity", "participant_sid", "room_name", "room_sid"], "operational", "Opaque LiveKit event, participant and Yaarian room ids.", "sampled"],
      [["kind", "state", "work"], "operational", "Fixed event and work vocabulary.", "sampled"],
      [["alerted", "attempts", "completed_at", "event_created_at", "received_at", "retry_at"], "operational", "Webhook progress, timing and alerts."],
    ],
  },
  livekit_sweep_cursor: {
    disposition: "stays", reason: "Resume the server-wide room sweep.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["singleton"], "stays", "Singleton key."],
      [["last_room"], "stays", "Opaque room id or initial empty cursor.", "sampled"],
    ],
  },
  messages: {
    disposition: "goes", reason: "Erase both sides of a permanently ended chat.", emptiedBy: "chat", countBeforeFinish: true,
    columns: [
      [["id", "friendship_id", "sender"], "goes", "Opaque message, friendship and account ids.", "sampled"],
      [["text"], "goes", "Personal message text.", "off"],
      [["sent_at"], "goes", "Message time goes with the chat."],
    ],
    foreignKeys: {
      messages_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove messages before the bare friendship."],
      messages_sender_fkey: ["sender → accounts(id)", "goes", "Sender's shell stays."],
    },
  },
  pair_notice: {
    disposition: "goes", reason: "Notice state for the ended pair.", emptiedBy: "consent", countBeforeFinish: true,
    columns: [
      [["friendship_id"], "goes", "Opaque friendship id.", "sampled"],
      [["announced_a", "announced_b"], "goes", "Notice state for each side."],
    ],
    foreignKeys: { pair_notice_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove notice before the bare friendship."] },
  },
  reports: {
    disposition: "retained", reason: "Independent report retention and evidence preservation.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["id", "reporter", "target", "message_id", "call_id", "closed_by"], "retained", "Opaque report, account, message, call and staff ids.", "sampled"],
      [["context", "category", "outcome"], "retained", "Fixed report and decision vocabulary.", "sampled"],
      [["bio", "text", "evidence_text", "note"], "retained", "Personal text kept as report evidence or notes.", "off"],
      [["created_at", "closed_at", "opened_at", "evidence_sent_at", "retain_until", "preserved_at", "preserved"], "retained", "Report lifecycle and preservation dates."],
    ],
    foreignKeys: {
      reports_call_id_fkey: ["call_id → call_refs(id)", "retained", "Bare call id allows call erasure while the report stays."],
      reports_reporter_fkey: ["reporter → accounts(id)", "retained", "Reporter's shell stays."],
      reports_target_fkey: ["target → accounts(id)", "retained", "Target's shell stays."],
    },
  },
  room_cleanup: {
    disposition: "operational", reason: "Pending cleanup survives until reconciled.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["call_id", "stale_sid"], "operational", "Opaque call and LiveKit room ids.", "sampled"],
      [["alerted", "attempts", "created_at", "retry_at"], "operational", "Cleanup progress, timing and alerts."],
    ],
    foreignKeys: { room_cleanup_call_id_fkey: ["call_id → calls(id)", "operational", "Cleanup must reconcile and clear before the call goes."] },
  },
  room_provisioning: {
    disposition: "operational", reason: "Pending room provisioning survives until reconciled.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["call_id", "nonce"], "operational", "Opaque call and room ids.", "sampled"],
      [["kind", "state"], "operational", "Fixed provisioning vocabulary.", "sampled"],
      [["alerted", "attempts", "released_at", "started_at", "updated_at"], "operational", "Provisioning progress, timing and alerts."],
    ],
    foreignKeys: { room_provisioning_call_id_fkey: ["call_id → calls(id)", "operational", "Provisioning must reconcile and clear before the call goes."] },
  },
  schema_migrations: {
    disposition: "stays", reason: "Record which migrations have run.", emptiedBy: null, countBeforeFinish: false,
    columns: [[["filename"], "stays", "Version-controlled migration filename.", "sampled"]],
  },
  sessions: {
    disposition: "goes", reason: "Closing already removes sessions; check again before completion.", emptiedBy: "closing", countBeforeFinish: true,
    columns: [
      [["account_id"], "goes", "Opaque account id.", "sampled"],
      [["expires_at"], "goes", "Session expiry time."],
      [["token_hash"], "goes", "Session credential hash.", "off"],
    ],
    foreignKeys: { sessions_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."] },
  },
  staff_log: {
    disposition: "stays", reason: "Keep staff decisions and audit history.", emptiedBy: null, countBeforeFinish: false,
    columns: [
      [["account_id", "report_id", "staff"], "stays", "Opaque account, report and staff ids.", "sampled"],
      [["action", "reason"], "stays", "Fixed staff action and reason vocabulary.", "sampled"],
      [["n", "at", "suspended_until"], "stays", "Audit order, action time and suspension deadline."],
    ],
  },
  talk_requests: {
    disposition: "goes", reason: "Practice requests are handled before enabling practice.", emptiedBy: "practice", countBeforeFinish: true,
    columns: [
      [["id", "requester", "recipient", "idempotency_key"], "goes", "Opaque request and account ids and validated random UUID key.", "sampled"],
      [["kind", "status", "language", "prompt_id"], "goes", "Fixed kind, state, language and prompt codes.", "sampled"],
      [["created_at", "expires_at", "closed_at", "held"], "goes", "Request timing and delivery state."],
    ],
    foreignKeys: {
      talk_requests_recipient_fkey: ["recipient → accounts(id)", "goes", "Recipient's shell stays."],
      talk_requests_requester_fkey: ["requester → accounts(id)", "goes", "Requester's shell stays."],
    },
    expressions: {
      "pending_talk_request_pair.1": ["sampled", "Lower-sorting opaque account id."],
      "pending_talk_request_pair.2": ["sampled", "Higher-sorting opaque account id."],
    },
  },
};

// Later, enqueue only a random file name and batch id when erasing its row.
// Finish the account only after its batch has no unconfirmed file deletions.
