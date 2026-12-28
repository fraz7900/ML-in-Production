export type Disposition = "goes" | "emptied" | "reset" | "stays" | "barred" | "retained" | "operational";
export type Step = "chat" | "profile" | "consent" | "calls" | "requests" | "final" | "closing" | "receipts" | "practice" | "bar-lift" | "files";
export type SampleKind = "vocabulary" | "opaque-id" | "staff-code" | "number-time" | "external-id" | "empty";
export type Statistics = "off" | readonly ["sampled", SampleKind];
export type DeleteAction = "no action" | "restrict" | "cascade" | "set null" | "set default";

// Select column groups whose own step, or the table step they inherit, matches the requested step.
// A group with the table's disposition follows the row; only emptied/reset/barred groups are changed in place.
// S6a (last-step.ts) counts every "goes" table by its keys to accounts, and the receipt hash. A new "goes" table is
// reached by a key of its own or hangs on one that is. T-056 B2 must take the account key before a file kind is allowed.

export type EraseTable = {
  disposition: Disposition;
  reason: string;
  emptiedBy: Step | null;
  columns: readonly (readonly [
    names: readonly string[], disposition: Disposition, reason: string,
    statistics?: Statistics | undefined, step?: Step,
  ])[];
  foreignKeys?: Record<string, readonly [link: string, disposition: Disposition, reason: string, onDelete?: DeleteAction]>;
  expressions?: Record<string, readonly [statistics: Statistics, reason: string, expression: string]>;
  indexes?: Record<string, string>;
};

export const eraseMap: Readonly<Record<string, EraseTable>> = {
  account_erasures: {
    disposition: "stays", reason: "Keep the deletion receipt and deadline. Small clean clears its expired sign-in hash.", emptiedBy: "receipts",
    columns: [
      [["account_id"], "stays", "Opaque account id identifies the deletion receipt.", ["sampled", "opaque-id"]],
      [["asked_at", "due_at"], "stays", "Request time and promised deadline."],
      [["sign_in_hash"], "emptied", "Receipt authentication hash expires after one day.", "off"],
      [["sign_in_kept_until"], "emptied", "Clear with the expired receipt hash."],
    ],
    foreignKeys: { account_erasures_account_id_fkey: ["account_id → accounts(id)", "stays", "Account shell stays."] },
  },
  accounts: {
    disposition: "stays", reason: "Keep the account shell and reserve the handle.", emptiedBy: "profile",
    columns: [
      [["id"], "stays", "Opaque account id anchors the shell.", ["sampled", "opaque-id"]],
      [["lock_seq", "created_at", "closed_at", "barred_at"], "stays", "Shell ordering, lineage and lifecycle dates."],
      [["line_id"], "stays", "Random UUID links replacement accounts in one lineage.", ["sampled", "opaque-id"]],
      [["status"], "stays", "Fixed account status vocabulary.", ["sampled", "vocabulary"]],
      [["used"], "stays", "Fixed vocabulary for lasting profile and request usage.", ["sampled", "vocabulary"]],
      [["profile_erased_at", "erased_at"], "stays", "Profile erasure and full erasure completion times."],
      [["handle"], "stays", "Keep the chosen handle taken.", "off"],
      [["interests", "languages"], "emptied", "Empty arrays of fixed catalog codes.", ["sampled", "vocabulary"]],
      [["bio"], "emptied", "Clear personal prose to the empty string required by NOT NULL.", "off"],
      [["quiet_hours"], "emptied", "Strict object of two UTC minute values; no text or identifiers.", ["sampled", "number-time"]],
      [["client_version"], "emptied", "Validated numeric app version.", ["sampled", "number-time"]],
      [["email_confirmed_at"], "emptied", "Remove the email confirmation time."],
      [["terms_version"], "emptied", "Remove the terms version date when marking the profile erased."],
      [["declared_adult", "receive_calls", "practice_requests", "call_settings_revision", "profile_set"], "reset", "Use fixed values for the erased profile."],
      [["age_assurance"], "reset", "Fixed age-assurance vocabulary.", ["sampled", "vocabulary"]],
      [["suspended_until"], "barred", "Keep the bar's end time until lifted.", undefined, "bar-lift"],
      [["status_reason"], "barred", "Fixed staff reason vocabulary until the bar is lifted.", ["sampled", "vocabulary"], "bar-lift"],
      [["install_hash"], "barred", "Keep the installation hash while barred; clear on closure.", "off", "bar-lift"],
      [["install_id"], "emptied", "Already constrained to be null.", ["sampled", "empty"]],
    ],
    expressions: { "accounts_handle.1": ["off", "Lowercased chosen handle.", "lower(handle)"] },
  },
  blocks: {
    disposition: "stays", reason: "Preserve who blocked whom.", emptiedBy: null,
    columns: [[["blocker", "target"], "stays", "Opaque account ids preserve the block.", ["sampled", "opaque-id"]]],
    foreignKeys: {
      blocks_blocker_fkey: ["blocker → accounts(id)", "stays", "Blocker's shell stays."],
      blocks_target_fkey: ["target → accounts(id)", "stays", "Target's shell stays."],
    },
  },
  call_attendance: {
    disposition: "goes", reason: "Practice attendance is handled before enabling practice.", emptiedBy: "practice",
    columns: [
      [["account_id", "call_id", "participant_sid", "room_sid"], "goes", "Opaque account, call and LiveKit ids.", ["sampled", "opaque-id"]],
      [["joined_at", "left_at"], "goes", "Practice attendance times."],
      [["left_source"], "goes", "Fixed departure-source vocabulary.", ["sampled", "vocabulary"]],
    ],
    foreignKeys: {
      call_attendance_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      call_attendance_call_id_fkey: ["call_id → call_refs(id)", "goes", "Bare call id stays."],
    },
  },
  call_kind_restrictions: {
    disposition: "stays", reason: "Staff restrictions survive deletion.", emptiedBy: null,
    columns: [
      [["account_id"], "stays", "Opaque account id of the restricted person.", ["sampled", "opaque-id"]],
      [["kind"], "stays", "Fixed call-kind vocabulary.", ["sampled", "vocabulary"]],
      [["restricted_until"], "stays", "Restriction deadline."],
    ],
    foreignKeys: { call_kind_restrictions_account_id_fkey: ["account_id → accounts(id)", "stays", "Account shell stays."] },
  },
  call_kind_switches: {
    disposition: "stays", reason: "Server-wide feature settings.", emptiedBy: null,
    columns: [
      [["kind"], "stays", "Fixed call-kind vocabulary.", ["sampled", "vocabulary"]],
      [["enabled", "updated_at"], "stays", "Server-wide switch and last update."],
    ],
  },
  call_participants: {
    disposition: "goes", reason: "Participant mappings go with the call.", emptiedBy: "calls",
    columns: [[["account_id", "call_id", "identity"], "goes", "Opaque account, call and media participant ids.", ["sampled", "opaque-id"]]],
    foreignKeys: {
      call_participants_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      call_participants_call_id_fkey: ["call_id → calls(id)", "goes", "Remove participant mappings before the call."],
    },
  },
  call_refs: {
    disposition: "stays", reason: "Keep the bare id for room reconciliation and reports.", emptiedBy: null,
    columns: [[["id"], "stays", "Opaque call id without a person.", ["sampled", "opaque-id"]]],
  },
  calls: {
    disposition: "goes", reason: "Erase ended friend calls after room work settles. Practice is deferred.", emptiedBy: "calls",
    columns: [
      [["id", "caller", "callee", "friendship_id", "talk_request_id"], "goes", "Opaque call, account, friendship and request ids.", ["sampled", "opaque-id"]],
      [["room_nonce", "room_sid"], "goes", "Opaque room nonce and LiveKit id.", ["sampled", "opaque-id"]],
      [["kind", "state", "end_kind", "talk_request_expected_status"], "goes", "Fixed call and request state vocabulary.", ["sampled", "vocabulary"]],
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
      "active_call_pair.1": [["sampled", "opaque-id"], "Lower-sorting opaque account id.", "LEAST(caller, callee)"],
      "active_call_pair.2": [["sampled", "opaque-id"], "Higher-sorting opaque account id.", "GREATEST(caller, callee)"],
      "calls_one_live_per_person.1": [["sampled", "opaque-id"], "Ranges derived from opaque account ids for live-call exclusion.", "int8multirange(VARIADIC ARRAY[int8range(hashtextextended(caller, (0)::bigint), hashtextextended(caller, (0)::bigint), '[]'::text), int8range(hashtextextended(callee, (0)::bigint), hashtextextended(callee, (0)::bigint), '[]'::text)])"],
    },
  },
  consent_era: {
    disposition: "stays", reason: "Server-wide consent era.", emptiedBy: null,
    columns: [[["singleton", "era", "changed_at"], "stays", "Current era and its change time."]],
  },
  consent_ops: {
    disposition: "goes", reason: "Accepted consent operations for an ended pair.", emptiedBy: "consent",
    columns: [
      [["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", ["sampled", "opaque-id"]],
      [["writer", "op"], "goes", "Random writer and operation UUIDs.", ["sampled", "opaque-id"]],
    ],
    foreignKeys: { consent_ops_friendship_id_account_id_writer_fkey: [
      "friendship_id, account_id, writer → consent_writers(friendship_id, account_id, writer)", "goes", "Batch operations first; deleting the writer cascades.", "cascade",
    ] },
  },
  consent_owners: {
    disposition: "goes", reason: "Per-person consent ordering for an ended pair.", emptiedBy: "consent",
    columns: [
      [["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", ["sampled", "opaque-id"]],
      [["own_version", "write_stamp", "confirmed_revision", "confirmed_value", "generation", "reply_seen_a", "reply_seen_b"], "goes", "Consent ordering and projection state."],
    ],
    foreignKeys: {
      consent_owners_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      consent_owners_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove owners before the bare friendship."],
    },
  },
  consent_writers: {
    disposition: "goes", reason: "Per-writer consent ordering for an ended pair.", emptiedBy: "consent",
    columns: [
      [["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", ["sampled", "opaque-id"]],
      [["writer"], "goes", "Random writer UUID.", ["sampled", "opaque-id"]],
      [["high", "last_off"], "goes", "Writer ordering counters."],
    ],
    foreignKeys: { consent_writers_friendship_id_account_id_fkey: [
      "friendship_id, account_id → consent_owners(friendship_id, account_id)", "goes", "Remove writers before their owners.",
    ] },
  },
  consents: {
    disposition: "goes", reason: "Private consent of the ended pair.", emptiedBy: "consent",
    columns: [[["friendship_id", "account_id"], "goes", "Opaque friendship and account ids.", ["sampled", "opaque-id"]]],
    foreignKeys: {
      consents_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."],
      consents_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove consents before the bare friendship."],
    },
  },
  erase_line: {
    disposition: "stays", reason: "Shared reporting and erasure cutoff.", emptiedBy: null,
    columns: [[["id", "line"], "stays", "Singleton key and monotonic cutoff time."]],
  },
  file_bytes: {
    disposition: "goes", reason: "Stored bytes go with their file row.", emptiedBy: "files",
    columns: [
      [["file_id"], "goes", "Opaque file id.", ["sampled", "opaque-id"]],
      [["bytes"], "goes", "Picture or sound of a person.", "off"],
    ],
    foreignKeys: { file_bytes_file_id_fkey: ["file_id → files(id)", "goes", "Bytes never outlive their file.", "cascade"] },
  },
  file_days: {
    disposition: "goes", reason: "Counters of new files for each day.", emptiedBy: "files",
    columns: [
      [["owner_id"], "goes", "Opaque account id.", ["sampled", "opaque-id"]],
      [["kind"], "goes", "Fixed file kind vocabulary.", ["sampled", "vocabulary"]],
      [["day", "n"], "goes", "UTC day and number of new files."],
    ],
    foreignKeys: { file_days_owner_id_fkey: ["owner_id → accounts(id)", "goes", "Counter goes; the account shell stays."] },
  },
  files: {
    disposition: "goes", reason: "Files of a person go with the account.", emptiedBy: "files",
    columns: [
      [["id", "owner_id"], "goes", "Opaque file and account ids.", ["sampled", "opaque-id"]],
      [["kind"], "goes", "Fixed file kind vocabulary.", ["sampled", "vocabulary"]],
      [["upload_key"], "goes", "Random key made by the phone.", "off"],
      [["digest"], "goes", "Fingerprint of the uploaded content.", "off"],
      [["size", "made_at", "removed_at", "replaced_at", "taken_down_at"], "goes", "Size, time and the three marks."],
    ],
    foreignKeys: { files_owner_id_fkey: ["owner_id → accounts(id)", "goes", "File goes; the account shell stays."] },
  },
  friend_requests: {
    disposition: "goes", reason: "Requests of all outcomes expire from storage after 16 days.", emptiedBy: "requests",
    indexes: { friend_requests_erase_order: "btree (expires_at, id)" },
    columns: [
      [["id", "sender", "recipient"], "goes", "Opaque request and account ids.", ["sampled", "opaque-id"]],
      [["intro_language", "intro_interest", "intro_prompt_id", "status"], "goes", "Fixed language, interest, prompt and status codes.", ["sampled", "vocabulary"]],
      [["created_at", "expires_at", "held"], "goes", "Request timing and delivery state."],
    ],
    foreignKeys: {
      friend_requests_recipient_fkey: ["recipient → accounts(id)", "goes", "Recipient's shell stays."],
      friend_requests_sender_fkey: ["sender → accounts(id)", "goes", "Sender's shell stays."],
    },
    expressions: {
      "pending_request_pair.1": [["sampled", "opaque-id"], "Lower-sorting opaque account id.", "LEAST(sender, recipient)"],
      "pending_request_pair.2": [["sampled", "opaque-id"], "Higher-sorting opaque account id.", "GREATEST(sender, recipient)"],
    },
  },
  friendships: {
    disposition: "goes", reason: "Keep the bare relationship until either account is erased.", emptiedBy: "final",
    columns: [
      [["id", "account_a", "account_b"], "goes", "Opaque friendship and account ids for final removal.", ["sampled", "opaque-id"]],
      [["since", "removed_at", "chat_erased_at"], "goes", "Bare relationship dates for final removal."],
      [["opener_asked_by"], "emptied", "Opaque account id from the accepted question.", ["sampled", "opaque-id"], "chat"],
      [["opener_interest", "opener_language", "opener_prompt_id"], "emptied", "Fixed catalog codes for the question.", ["sampled", "vocabulary"], "chat"],
      [["consent_confirmed_revision_a", "consent_confirmed_revision_b", "consent_confirmed_value_a", "consent_confirmed_value_b", "warmed_up_at"], "emptied", "Clear projections and warmup.", undefined, "consent"],
      [["consent_generation_a", "consent_generation_b", "consent_write_stamp_a", "consent_write_stamp_b"], "reset", "Zero the ordering counters.", undefined, "consent"],
    ],
    foreignKeys: {
      friendships_account_a_fkey: ["account_a → accounts(id)", "goes", "First account's shell stays."],
      friendships_account_b_fkey: ["account_b → accounts(id)", "goes", "Second account's shell stays."],
    },
  },
  invitations: {
    disposition: "goes", reason: "Registration claims the code by deleting it. Small clean deletes unused codes one day after expiry.", emptiedBy: "receipts",
    columns: [
      [["code_hash"], "goes", "Invitation credential hash.", "off"],
      [["after_account_id"], "goes", "Opaque account id for a linked invitation.", ["sampled", "opaque-id"]],
      [["created_at", "expires_at"], "goes", "Code issuance and expiry times."],
    ],
    foreignKeys: { invitations_after_account_id_fkey: ["after_account_id → accounts(id)", "goes", "Account shell stays."] },
  },
  livekit_inbox: {
    disposition: "operational", reason: "Keep unresolved webhook work until room reconciliation completes.", emptiedBy: null,
    columns: [
      [["event_id", "identity", "participant_sid", "room_name", "room_sid"], "operational", "LiveKit values are stored before Yaarian checks their identifier shape; assumes exclusive Yaarian use of LiveKit.", ["sampled", "external-id"]],
      [["kind", "state", "work"], "operational", "Fixed event and work vocabulary.", ["sampled", "vocabulary"]],
      [["alerted", "attempts", "completed_at", "event_created_at", "received_at", "retry_at"], "operational", "Webhook progress, timing and alerts."],
    ],
  },
  livekit_sweep_cursor: {
    disposition: "stays", reason: "Resume the server-wide room sweep.", emptiedBy: null,
    columns: [
      [["singleton"], "stays", "Singleton key."],
      [["last_room"], "stays", "Opaque room id or initial empty cursor.", ["sampled", "opaque-id"]],
    ],
  },
  messages: {
    disposition: "goes", reason: "Erase both sides of a permanently ended chat.", emptiedBy: "chat",
    columns: [
      [["id", "friendship_id", "sender"], "goes", "Opaque message, friendship and account ids.", ["sampled", "opaque-id"]],
      [["text"], "goes", "Personal message text.", "off"],
      [["sent_at"], "goes", "Message time goes with the chat."],
    ],
    foreignKeys: {
      messages_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove messages before the bare friendship."],
      messages_sender_fkey: ["sender → accounts(id)", "goes", "Sender's shell stays."],
    },
  },
  pair_notice: {
    disposition: "goes", reason: "Notice state for the ended pair.", emptiedBy: "consent",
    columns: [
      [["friendship_id"], "goes", "Opaque friendship id.", ["sampled", "opaque-id"]],
      [["announced_a", "announced_b"], "goes", "Notice state for each side."],
    ],
    foreignKeys: { pair_notice_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove notice before the bare friendship."] },
  },
  report_copies: {
    disposition: "retained", reason: "Evidence stays as long as a report that needs it.", emptiedBy: null,
    columns: [
      [["file_id"], "retained", "Opaque id of the reported file.", ["sampled", "opaque-id"]],
      [["kind"], "retained", "Fixed file kind vocabulary.", ["sampled", "vocabulary"]],
      [["size"], "retained", "Number of bytes."],
      [["bytes"], "retained", "Copied content kept as report evidence.", "off"],
    ],
  },
  reports: {
    disposition: "retained", reason: "Independent report retention and evidence preservation.", emptiedBy: null,
    columns: [
      [["id", "reporter", "target", "message_id", "call_id"], "retained", "Opaque report, account, message and call ids.", ["sampled", "opaque-id"]],
      [["closed_by"], "retained", "Short staff code links and counts an operator’s decisions.", ["sampled", "staff-code"]],
      [["call_kind"], "retained", "Fixed call-kind vocabulary copied into report evidence.", ["sampled", "vocabulary"]],
      [["call_caller"], "retained", "Opaque account id of the caller, copied into report evidence.", ["sampled", "opaque-id"]],
      [["call_at", "call_answered"], "retained", "Call time and answer status copied into report evidence."],
      [["context", "category", "outcome"], "retained", "Fixed report and decision vocabulary.", ["sampled", "vocabulary"]],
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
    disposition: "operational", reason: "Pending cleanup survives until reconciled.", emptiedBy: null,
    columns: [
      [["call_id", "stale_sid"], "operational", "Opaque call and LiveKit room ids.", ["sampled", "opaque-id"]],
      [["alerted", "attempts", "created_at", "retry_at"], "operational", "Cleanup progress, timing and alerts."],
    ],
    foreignKeys: { room_cleanup_call_id_fkey: ["call_id → calls(id)", "operational", "Cleanup must reconcile and clear before the call goes."] },
  },
  room_provisioning: {
    disposition: "operational", reason: "Pending room provisioning survives until reconciled.", emptiedBy: null,
    columns: [
      [["call_id", "nonce"], "operational", "Opaque call and room ids.", ["sampled", "opaque-id"]],
      [["kind", "state"], "operational", "Fixed provisioning vocabulary.", ["sampled", "vocabulary"]],
      [["alerted", "attempts", "released_at", "started_at", "updated_at"], "operational", "Provisioning progress, timing and alerts."],
    ],
    foreignKeys: { room_provisioning_call_id_fkey: ["call_id → calls(id)", "operational", "Provisioning must reconcile and clear before the call goes."] },
  },
  schema_migrations: {
    disposition: "stays", reason: "Record which migrations have run.", emptiedBy: null,
    columns: [[["filename"], "stays", "Version-controlled migration filename.", ["sampled", "vocabulary"]]],
  },
  sessions: {
    disposition: "goes", reason: "Closing already removes sessions; check again before completion.", emptiedBy: "closing",
    columns: [
      [["account_id"], "goes", "Opaque account id.", ["sampled", "opaque-id"]],
      [["expires_at"], "goes", "Session expiry time."],
      [["token_hash"], "goes", "Session credential hash.", "off"],
    ],
    foreignKeys: { sessions_account_id_fkey: ["account_id → accounts(id)", "goes", "Account shell stays."] },
  },
  staff_log: {
    disposition: "stays", reason: "Keep staff decisions and audit history.", emptiedBy: null,
    columns: [
      [["account_id", "report_id"], "stays", "Opaque account and report ids.", ["sampled", "opaque-id"]],
      [["staff"], "stays", "Short staff code links and counts an operator’s actions.", ["sampled", "staff-code"]],
      [["action", "reason"], "stays", "Fixed staff action and reason vocabulary.", ["sampled", "vocabulary"]],
      [["n", "at", "suspended_until"], "stays", "Audit order, action time and suspension deadline."],
    ],
  },
  talk_requests: {
    disposition: "goes", reason: "Practice requests are handled before enabling practice.", emptiedBy: "practice",
    columns: [
      [["id", "requester", "recipient", "idempotency_key"], "goes", "Opaque request and account ids and validated random UUID key.", ["sampled", "opaque-id"]],
      [["kind", "status", "language", "prompt_id"], "goes", "Fixed kind, state, language and prompt codes.", ["sampled", "vocabulary"]],
      [["created_at", "expires_at", "closed_at", "held"], "goes", "Request timing and delivery state."],
    ],
    foreignKeys: {
      talk_requests_recipient_fkey: ["recipient → accounts(id)", "goes", "Recipient's shell stays."],
      talk_requests_requester_fkey: ["requester → accounts(id)", "goes", "Requester's shell stays."],
    },
    expressions: {
      "pending_talk_request_pair.1": [["sampled", "opaque-id"], "Lower-sorting opaque account id.", "LEAST(requester, recipient)"],
      "pending_talk_request_pair.2": [["sampled", "opaque-id"], "Higher-sorting opaque account id.", "GREATEST(requester, recipient)"],
    },
  },
};

// Later, enqueue only a random file name and batch id when erasing its row.
// Finish the account only after its batch has no unconfirmed file deletions.
