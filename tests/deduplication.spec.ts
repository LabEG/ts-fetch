import { NetworkError, ResponseParseError, TsFetch } from "../src/index.js";
import { type TestContext, describe, it } from "node:test";
import { DeserializationError } from "ts-serializable";
import { TestClass } from "./fixtures/TestClass.js";

const url = "https://example.test/items";
const get = { url, method: "GET" };

// eslint-disable-next-line max-lines-per-function
describe("TsFetch request deduplication", { timeout: 5000 }, () => {
    const client = new TsFetch();

    it("shares GET by method and URL but deserializes each result separately", async (context: TestContext) => {
        const body = JSON.stringify(new TestClass());
        const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(new Response(body)));
        const [first, second, text] = await Promise.all([
            client.send({ ...get, headers: { authorization: "A" }, returnType: TestClass }),
            client.send({ ...get, headers: { authorization: "B" }, returnType: TestClass }),
            client.send({ url: new URL(url), returnType: String })
        ]);

        context.assert.strictEqual(fetchMock.mock.callCount(), 1);
        context.assert.strictEqual(text, body);
        context.assert.ok(first instanceof TestClass && second instanceof TestClass);
        context.assert.notStrictEqual(first, second);
        context.assert.notStrictEqual(first.classProp, second.classProp);
        await client.send(get);
        context.assert.strictEqual(fetchMock.mock.callCount(), 2);
    });

    it("shares HEAD separately from GET and never merges POST requests", async (context: TestContext) => {
        const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(new Response()));
        await Promise.all([
            client.send(get),
            client.send({ url: `${url}/2` }),
            client.send({ url: new Request(url, { method: "HEAD" }) }),
            client.send({ url, method: "HEAD" }),
            client.send({ url, method: "POST" }),
            client.send({ url, method: "POST" })
        ]);
        context.assert.strictEqual(fetchMock.mock.callCount(), 5);
    });

    for (const [body, error] of [["{", ResponseParseError], [JSON.stringify({ stringProp: 789 }), DeserializationError]] as const) {
        it(`isolates ${error.name} from text callers and allows a retry`, async (context: TestContext) => {
            const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(new Response(body)));
            const model = client.send({ ...get, returnType: TestClass });
            const text = client.send({ ...get, returnType: String });

            await context.assert.rejects(model, error);
            context.assert.strictEqual(await text, body);
            context.assert.strictEqual(fetchMock.mock.callCount(), 1);
            await client.send(get);
            context.assert.strictEqual(fetchMock.mock.callCount(), 2);
        });
    }

    it("propagates a network failure to both callers and retries", async (context: TestContext) => {
        const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(new Response()));
        fetchMock.mock.mockImplementationOnce(async () => Promise.reject(new TypeError("Offline")));
        await Promise.all([
            context.assert.rejects(client.send(get), NetworkError),
            context.assert.rejects(client.send(get), NetworkError)
        ]);
        await client.send(get);
        context.assert.strictEqual(fetchMock.mock.callCount(), 2);
    });

    it("clears the shared request when the first caller aborts", async (context: TestContext) => {
        const fetchMock = context.mock.method(globalThis, "fetch");
        const request = { url: "data:text/plain,ok", method: "GET" };
        const controller = new AbortController();
        const first = client.send({ ...request, signal: controller.signal });
        const second = client.send(request);
        controller.abort();

        await Promise.all([
            context.assert.rejects(first, { name: "AbortError" }),
            context.assert.rejects(second, { name: "AbortError" })
        ]);
        context.assert.strictEqual(await client.send({ ...request, returnType: String }), "ok");
        context.assert.strictEqual(fetchMock.mock.callCount(), 2);
    });
});
