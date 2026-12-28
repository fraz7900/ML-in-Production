import { z } from "zod";
export const ERROR_CODES = [
    "bad_request", "invalid_request", "unauthorized", "not_found", "conflict", "rate_limited", "receipt_expired",
    "internal", "startup_failed", "runtime_failed", "invitation_required", "client_too_old",
];
export const LIST_LIMIT = 200;
export function listResponse(item, items) {
    return z.strictObject({ items: z.array(item).max(LIST_LIMIT) }).parse({ items });
}
export class HttpError extends Error {
    status;
    code;
    commit;
    logCode;
    constructor(status, code, commit = false, 
    /** A fixed code for the log, where the reply must not say why. `talk_insert_met_row`: a fault of a talk create. */
    logCode) {
        super(code);
        this.status = status;
        this.code = code;
        this.commit = commit;
        this.logCode = logCode;
    }
}
export function parse(schema, data) {
    const result = schema.safeParse(data);
    if (!result.success)
        throw new HttpError(400, "invalid_request");
    return result.data;
}
export function param(request, name, schema) {
    return parse(schema, request.params[name]);
}
export function requireSame(actual, expected) {
    if (actual !== expected)
        throw new HttpError(400, "invalid_request");
}
