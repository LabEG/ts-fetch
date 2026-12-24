import { ResponseTypeError, TsFetch, tfetch } from "../src/index.js";
import { type TestContext, describe, it } from "node:test";

const url = "https://example.test/items";

describe("Buffered responses", () => {
    it("shares the network call without sharing mutable binary data", async (context: TestContext) => {
        const bytes = new Uint8Array([0, 255, 128, 1]);
        const response = new Response(bytes, { headers: [["content-type", "image/png"]] });
        const fetch = context.mock.fn(async () => Promise.resolve(response));
        const client = new TsFetch({ fetch });
        const [first, second, blob] = await Promise.all([
            client.send({ url, returnType: ArrayBuffer }),
            client.send({ url, returnType: ArrayBuffer }),
            client.send({ url, returnType: Blob })
        ]);
        context.assert.strictEqual(fetch.mock.callCount(), 1);
        new Uint8Array(first).fill(0);
        context.assert.deepStrictEqual(new Uint8Array(second), bytes);
        context.assert.strictEqual(blob.type, "image/png");
        context.assert.deepStrictEqual(new Uint8Array(await blob.arrayBuffer()), bytes);
    });

    it("keeps empty binary results and rejects missing JSON", async (context: TestContext) => {
        const client = new TsFetch({ fetch: async (): Promise<Response> => Promise.resolve(new Response(null, { status: 204 })) });
        context.assert.strictEqual((await client.send({ url, returnType: Blob })).size, 0);
        context.assert.strictEqual((await client.send({ url, returnType: ArrayBuffer })).byteLength, 0);
        await context.assert.rejects(client.send({ url, returnType: Number }), ResponseTypeError);
    });

    it("rejects JSON null as an object but preserves the raw text", async (context: TestContext) => {
        const input = "data:application/json,null";
        await context.assert.rejects(tfetch({ url: input, returnType: Object }), ResponseTypeError);
        context.assert.strictEqual(await tfetch({ url: input, returnType: String }), "null");
    });
});

describe("Binary uploads", () => {
    const bytes = new Uint8Array([255, 0, 127]);
    const blob = new Blob([bytes], { type: "application/octet-stream" });

    for (const body of [bytes.buffer, blob, blob.stream()]) {
        it(`round-trips ${body.constructor.name} without JSON encoding`, async (context: TestContext) => {
            const fetch: typeof globalThis.fetch = async (target, init) => {
                const request = new Request(target, init);
                context.assert.strictEqual(request.headers.get("content-type"), body === blob ? blob.type : null);
                return new Response(await request.arrayBuffer());
            };
            const result = await tfetch({ url, fetch, method: "POST", body, returnType: ArrayBuffer });
            context.assert.deepStrictEqual(new Uint8Array(result), bytes);
        });
    }
});
