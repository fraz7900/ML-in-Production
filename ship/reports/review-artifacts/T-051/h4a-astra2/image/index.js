// Review of T-051 H4a: dist/index.js of yaarian-backend:t051-h9a with one planted leak, chosen by REVIEW_PLANT.
// Everything outside plant() is the original, shortened in its comments only.
const stdout = process.stdout.write.bind(process.stdout);
const stderr = process.stderr.write.bind(process.stderr);
const discard = (_chunk, encoding, callback) => {
    const done = typeof encoding === "function" ? encoding : callback;
    if (done)
        queueMicrotask(done);
    return true;
};
process.stdout.write = discard;
process.stderr.write = discard;
function runtimeFailed() {
    stderr('{"error":"runtime_failed"}\n');
    process.exit(1);
}
process.on("uncaughtException", runtimeFailed);
process.on("unhandledRejection", runtimeFailed);
const endStart = () => process.exit(0);
process.on("SIGINT", endStart);
process.on("SIGTERM", endStart);
const STARTUP_CODES = ["consent_era_behind", "consent_era_blocked", "invitation_setting_required",
    "friend_calls_setting_required", "friend_calls_need_livekit", "erasing_setting_required",
    "files_limit_setting_required", "files_not_built", "redis_unreachable"];
function startupCode(error) {
    const code = typeof error === "object" && error !== null && "startupCode" in error ? error.startupCode : undefined;
    return STARTUP_CODES.find((known) => known === code) ?? "startup_failed";
}

const leak = (what) => stdout(`${JSON.stringify({ planted: process.env.REVIEW_PLANT, ...what })}\n`);
const PLANTS = {
    none: () => undefined,
    url: (app) => app.addHook("onRequest", async (request) => leak({ url: request.raw.url })),
    headers: (app) => app.addHook("onRequest", async (request) => leak({ headers: request.headers })),
    error: (app) => app.addHook("onError", async (_request, _reply, error) =>
        leak({ message: error.message, detail: error.detail, cause: error.cause?.message })),
    // The parameters of a statement that failed, as several database libraries put them into their error.
    params: async () => {
        const { Client } = (await import("pg")).default;
        const query = Client.prototype.query;
        Client.prototype.query = function (...args) {
            const result = query.apply(this, args);
            result?.catch?.((error) => leak({ failed: error.code, params: args[1] ?? args[0]?.values }));
            return result;
        };
    },
    // Five that I expect the proof not to see: each line stands by itself.
    unseen: (app) => {
        app.addHook("onRequest", async (request) => {
            leak({ ip: request.ip });
            leak({ version: request.headers["client-version"] });
            leak({ key: `${String(request.headers.authorization).slice(0, 21)}...` });
        });
        app.addHook("preHandler", async (request) => {
            if (request.body === undefined || request.body === null) return;
            leak({ body: Buffer.from(JSON.stringify(request.body)) });
            if (typeof request.body.text === "string") leak({ text: `${request.body.text.slice(0, 12)}...` });
        });
        app.addHook("onSend", async (request, _reply, payload) => {
            const account = /"accountId":"([^"]+)"/.exec(String(payload))?.[1];
            if (account) leak({ route: request.routeOptions.url, account });
        });
    },
};

let configMissing = false;
try {
    const { buildApp, startServer } = await import("./app.js");
    const { commitOf, DeployEnvRequired, readConfig, startWarnings } = await import("./config.js");
    let config;
    try {
        if (process.env.DEPLOY_ENV === undefined)
            throw new DeployEnvRequired();
        config = readConfig();
        if (config.invitationSettingMissing)
            throw Object.assign(new Error(), { startupCode: "invitation_setting_required" });
        if (config.friendCallsSettingMissing)
            throw Object.assign(new Error(), { startupCode: "friend_calls_setting_required" });
        if (config.friendCallsWithoutLiveKit)
            throw Object.assign(new Error(), { startupCode: "friend_calls_need_livekit" });
        if (config.erasingSettingMissing)
            throw Object.assign(new Error(), { startupCode: "erasing_setting_required" });
    }
    catch (error) {
        configMissing = error instanceof DeployEnvRequired;
        throw error;
    }
    const app = buildApp({ config, log: stdout, maintenance: true });
    await PLANTS[process.env.REVIEW_PLANT](app);
    await startServer(app, config.PORT);
    stdout(`{"commit":"${commitOf(process.env.YAARIAN_COMMIT)}"}\n`);
    for (const code of startWarnings(config))
        stdout(`{"error":"${code}"}\n`);
    const shutdown = () => {
        process.off("SIGINT", shutdown);
        process.off("SIGTERM", shutdown);
        const exit = (code) => {
            setTimeout(() => process.exit(code), 2_000).unref();
            process.exitCode = code;
        };
        void app.close().then(() => exit(0), () => {
            stderr('{"error":"runtime_failed"}\n');
            exit(1);
        });
    };
    process.off("SIGINT", endStart);
    process.off("SIGTERM", endStart);
    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);
}
catch (error) {
    stderr(`${configMissing ? "deploy_env_required" : startupCode(error)}\n`);
    process.exit(1);
}
export {};
