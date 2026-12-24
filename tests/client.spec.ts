import { type TestContext, describe, it } from "node:test";
import { TsFetch, tfetch } from "../src/index.js";

const baseUrl = "https://example.test/api/";
const url = "items";

const echoUrl: typeof fetch = async (input) => Promise.resolve(new Response(input instanceof Request ? input.url : String(input)));

describe("TsFetch client defaults", () => {
    it("merges headers, evaluates the factory per call and respects explicit credentials", async (context: TestContext) => {
        const requests: Request[] = [];
        let token = "first";
        const client = new TsFetch({
            baseUrl,
            credentials: "include",
            headers: (): RequestInit["headers"] => ({ authorization: token, accept: "application/json" }),
            fetch: async (input, init): Promise<Response> => {
                requests.push(new Request(input, init));
                return Promise.resolve(new Response());
            }
        });
        await client.send({ url });
        token = "second";
        await client.send({ url, credentials: "omit", headers: { accept: "text/plain" } });

        context.assert.deepStrictEqual(requests.map((request) => [
            request.credentials,
            request.headers.get("authorization"),
            request.headers.get("accept")
        ]), [
            ["include", "first", "application/json"],
            ["omit", "second", "text/plain"]
        ]);
    });

    it("accepts per-request overrides for the base URL and transport", async (context: TestContext) => {
        const client = new TsFetch({ baseUrl, fetch: async (): Promise<Response> => Promise.reject(new Error("Wrong transport")) });
        const result = await client.send({ url, baseUrl: "https://other.test/", fetch: echoUrl, returnType: String });
        context.assert.strictEqual(result, "https://other.test/items");
    });
});

describe("TsFetch query parameters", () => {
    it("appends repeated keys, skips missing values and leaves fragments last", async (context: TestContext) => {
        const client = new TsFetch({ baseUrl: new URL(baseUrl), fetch: echoUrl });
        const result = await client.send({
            url: "items?tag=old%20tag#list",
            query: { tag: ["a b", null, "c&d"], page: 0, active: false, term: "", skip: void 0, omit: null, empty: [] },
            returnType: String
        });
        context.assert.strictEqual(result, `${baseUrl}items?tag=old%20tag&tag=a+b&tag=c%26d&page=0&active=false&term=#list`);
    });

    it("preserves relative paths, absolute URLs and caller-owned search params", async (context: TestContext) => {
        const query = new URLSearchParams("id=1&id=2");
        const options = { query, fetch: echoUrl, returnType: String };
        const input = new URL("https://other.test/path");
        context.assert.strictEqual(await tfetch({ ...options, url: "items?" }), "items?id=1&id=2");
        context.assert.strictEqual(await tfetch({ ...options, baseUrl, url: input }), "https://other.test/path?id=1&id=2");
        context.assert.strictEqual(input.search, "");
        context.assert.strictEqual(query.toString(), "id=1&id=2");
    });

    it("retains Request method, body, credentials and header precedence", async (context: TestContext) => {
        const input = new Request(baseUrl, { method: "POST", body: "text", credentials: "omit", headers: { accept: "a" } });
        const client = new TsFetch({
            credentials: "include",
            headers: { accept: "b", authorization: "token" },
            fetch: async (target, init): Promise<Response> => {
                const request = new Request(target, init);
                context.assert.strictEqual(request.url, `${baseUrl}?key=1`);
                context.assert.strictEqual(request.method, "POST");
                context.assert.strictEqual(request.credentials, "omit");
                context.assert.strictEqual(request.headers.get("accept"), "a");
                context.assert.strictEqual(request.headers.get("authorization"), "token");
                return new Response(await request.text());
            }
        });
        context.assert.strictEqual(await client.send({ url: input, query: { key: 1 }, returnType: String }), "text");
    });
});

describe("TsFetch deduplication settings", () => {
    it("shares the final URL only when enabled and evaluates headers on every call", async (context: TestContext) => {
        const headers = context.mock.fn(() => new Headers());
        const transport = context.mock.fn(echoUrl);
        const client = new TsFetch({ baseUrl, fetch: transport, headers, deduplicate: false });
        await Promise.all([client.send({ url }), client.send({ url })]);
        context.assert.strictEqual(transport.mock.callCount(), 2);

        await Promise.all([
            client.send({ url, query: { id: 1 }, deduplicate: true }),
            client.send({ url: `${baseUrl}items?id=1`, deduplicate: true }),
            client.send({ url, query: { id: 2 }, deduplicate: true }),
            client.send({ url, query: { id: 1 }, deduplicate: false })
        ]);
        context.assert.strictEqual(transport.mock.callCount(), 5);
        context.assert.strictEqual(headers.mock.callCount(), 6);
    });
});

describe("TsFetch timeout and cancellation", () => {
    const data = "data:text/plain,ok";

    it("keeps explicit cancellation with an overridden timeout", async (context: TestContext) => {
        const timeout = context.mock.method(AbortSignal, "timeout");
        const controller = new AbortController();
        const client = new TsFetch({ timeout: 500 });
        const first = client.send({ url: data, signal: controller.signal, timeout: 100 });
        controller.abort();
        await context.assert.rejects(first, { name: "AbortError" });
        context.assert.strictEqual(timeout.mock.calls[0].arguments[0], 100);
    });

    it("applies the client deadline to Request and allows retrying without it", async (context: TestContext) => {
        const timeout = context.mock.method(AbortSignal, "timeout");
        timeout.mock.mockImplementation(() => AbortSignal.abort(new DOMException("Timed out", "TimeoutError")));
        const client = new TsFetch({ timeout: 500 });
        await context.assert.rejects(client.send({ url: new Request(data) }), { name: "TimeoutError" });
        context.assert.strictEqual(timeout.mock.calls[0].arguments[0], 500);
        context.assert.strictEqual(await client.send({ url: data, timeout: 0, returnType: String }), "ok");
        context.assert.strictEqual(timeout.mock.callCount(), 1);
    });

    it("keeps the original Request signal when appending query parameters", async (context: TestContext) => {
        const controller = new AbortController();
        const input = new Request(data, { signal: controller.signal });
        const request = tfetch({ url: input, query: { page: 1 }, timeout: 1000 });
        controller.abort();
        await context.assert.rejects(request, { name: "AbortError" });
    });
});
