import pathlib
def swap(path, old, new):
    p = pathlib.Path(path); s = p.read_text(); assert s.count(old) == 1, (path, old); p.write_text(s.replace(old, new))
R, T = "src/files/receive.ts", "src/files/receive.test.ts"
swap(R, 'import type { Readable } from "node:stream";\n', 'import type { IncomingMessage } from "node:http";\nimport type { Readable } from "node:stream";\n')
swap(R, "  times?: Partial<UploadTimes>;", "  times?: Partial<UploadTimes> | undefined;")
swap(R, "scope.addContentTypeParser(type, (_request, payload) => readBody(payload, times));",
     "scope.addContentTypeParser(type,\n        (_request: FastifyRequest, payload: IncomingMessage) => readBody(payload, times));")
swap(T, "person, phone, picture,", "person, picture,")
swap(T, 'const nobody = { id: "",', 'const nobody = { id: newOpaqueId("acct"),')
swap(T, 'import { MAX_FILE_BYTES } from "@yaarian/shared";', 'import { MAX_FILE_BYTES, newOpaqueId } from "@yaarian/shared";')
swap(T, '    for (const types of [undefined, [], ["JPEG"], ["image/jpeg; q=1"]]) {\n      await expect(server({ kind: { ...picture, types } })).rejects.toThrow("a kind of file is wrong");\n    }\n',
     '    const wrong = [[], ["JPEG"], ["image/jpeg; q=1"]].map((types) => ({ ...picture, types }));\n    for (const kind of [{ ...loose, name: "trial" }, ...wrong]) {\n      await expect(server({ kind })).rejects.toThrow("a kind of file is wrong");\n    }\n')
swap(T, 'import { gate, stored, suite }', 'import { gate, loose, stored, suite }')
