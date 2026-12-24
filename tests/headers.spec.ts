import { type TestContext, describe, it } from "node:test";
import { TsFetch, type TsRequestInit } from "../src/index.js";

const url = "https://example.test/items";

class HeaderClient extends TsFetch {

    public readonly defaults = new Headers([["x-client", "default"], ["x-source", "client"]]);

    protected override setHeaders (): Headers {
        return this.defaults;
    }

}

const captureRequest = async (context: TestContext, client: TsFetch, options: TsRequestInit<void>): Promise<Request> => {
    const fetchMock = context.mock.method(globalThis, "fetch");
    fetchMock.mock.mockImplementation(async () => Promise.resolve(new Response()));
    await client.send(options);
    return new Request(...fetchMock.mock.calls[0].arguments);
};

describe("TsFetch JSON request headers", () => {
    it("merges client, Request and explicit headers without mutating the originals", async (context: TestContext) => {
        const client = new HeaderClient();
        const input = new Request(url, { method: "POST", headers: [["X-Source", "request"], ["x-token", "old"]] });
        const request = await captureRequest(context, client, {
            url: input,
            headers: [["X-Token", "new"]],
            body: { id: 1 }
        });

        context.assert.strictEqual(request.headers.get("x-client"), "default");
        context.assert.strictEqual(request.headers.get("x-source"), "request");
        context.assert.strictEqual(request.headers.get("x-token"), "new");
        context.assert.strictEqual(request.headers.get("content-type"), "application/json");
        context.assert.strictEqual(await request.text(), JSON.stringify({ id: 1 }));
        context.assert.strictEqual(client.defaults.get("x-source"), "client");
        context.assert.strictEqual(input.headers.get("x-token"), "old");
    });

    it("preserves an explicit JSON media type", async (context: TestContext) => {
        const request = await captureRequest(context, new TsFetch(), {
            url,
            method: "PATCH",
            body: { id: 2 },
            headers: new Headers([["Content-Type", "application/merge-patch+json"]])
        });
        context.assert.strictEqual(request.headers.get("content-type"), "application/merge-patch+json");
    });
});

describe("TsFetch headers for native Fetch bodies", () => {
    it("lets Fetch generate a matching multipart boundary for FormData", async (context: TestContext) => {
        const client = new HeaderClient();
        client.defaults.set("content-type", "application/json");
        const body = new FormData();
        body.set("description", "example");
        const request = await captureRequest(context, client, { url, method: "POST", body });

        const contentType = request.headers.get("content-type") ?? "";
        const prefix = "multipart/form-data; boundary=";
        context.assert.ok(contentType.startsWith(prefix));
        context.assert.ok((await request.text()).startsWith(`--${contentType.slice(prefix.length)}\r\n`));
        context.assert.strictEqual(client.defaults.get("content-type"), "application/json");
    });

    it("does not add a JSON content type to text", async (context: TestContext) => {
        const request = await captureRequest(context, new TsFetch(), { url, method: "POST", body: "text" });
        context.assert.ok(request.headers.get("content-type")?.startsWith("text/plain") ?? false);
    });

    it("sends only the selected bytes of a view without a JSON content type", async (context: TestContext) => {
        const body = new DataView(new Uint8Array([1, 2, 3, 4]).buffer, 1, 2);
        const request = await captureRequest(context, new TsFetch(), { url, method: "POST", body });
        context.assert.strictEqual(request.headers.has("content-type"), false);
        context.assert.deepStrictEqual(new Uint8Array(await request.arrayBuffer()), new Uint8Array([2, 3]));
    });
});
