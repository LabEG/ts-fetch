import {
    BackError,
    HttpError,
    NetworkError,
    PageMeta,
    ResponseParseError,
    ResponseTypeError,
    TsFetch,
    TsFetchError
} from "../src/index.js";
import { type TestContext, describe, it } from "node:test";

const url = "https://example.test/items";

describe("TsFetchError hierarchy", () => {
    it("provides a common base for transport, HTTP and decoding errors", (context: TestContext) => {
        for (const error of [NetworkError, HttpError, BackError, ResponseParseError, ResponseTypeError]) {
            context.assert.ok(error.prototype instanceof TsFetchError);
        }
        context.assert.ok(TsFetchError.prototype instanceof Error);
        context.assert.ok(BackError.prototype instanceof HttpError);
    });

    it("does not wrap an existing client error from a custom transport", async (context: TestContext) => {
        const cause = new Error("Unavailable");
        const failure = new HttpError("Service unavailable", 503, { cause });
        const client = new TsFetch({ fetch: async (): Promise<Response> => Promise.reject(failure) });
        await context.assert.rejects(client.send({ url }), (error: unknown) => error === failure);
        context.assert.strictEqual(failure.cause, cause);
    });
});

describe("Request error context", () => {
    it("preserves a network cause and the resolved request URL", async (context: TestContext) => {
        const cause = new TypeError("Offline");
        const client = new TsFetch({ fetch: async (): Promise<Response> => Promise.reject(cause) });
        await context.assert.rejects(
            client.send({ url, method: "post", query: { page: 1 } }),
            (error: unknown) => error instanceof NetworkError && error.cause === cause && error.status === null &&
                error.method === "POST" && error.url === `${url}?page=1`
        );
    });

    it("reports body read failures with the HTTP status", async (context: TestContext) => {
        const cause = new Error("Disconnected");
        const body = new ReadableStream({ start: (controller): void => controller.error(cause) });
        const client = new TsFetch({ fetch: async (): Promise<Response> => Promise.resolve(new Response(body)) });
        await context.assert.rejects(
            client.send({ url, returnType: ArrayBuffer }),
            (error: unknown) => error instanceof NetworkError && error.status === 200 && error.cause === cause
        );
    });
});

describe("Response error context", () => {
    it("does not log model warnings to the console", async (context: TestContext) => {
        const warnings = context.mock.method(console, "warn", () => void 0);
        const fetch = context.mock.fn(async () => Promise.resolve(Response.json({ pageNumber: "invalid" })));
        await new TsFetch({ fetch }).send({ url, returnType: PageMeta });
        context.assert.strictEqual(warnings.mock.callCount(), 0);
    });

    it("distinguishes JSON syntax errors from type errors", async (context: TestContext) => {
        const fetch = context.mock.fn(async () => Promise.resolve(new Response("{")));
        const client = new TsFetch({ fetch });
        await context.assert.rejects(
            client.send({ url, returnType: Object }),
            (error: unknown) => error instanceof ResponseParseError && error.cause instanceof SyntaxError &&
                error.status === 200 && error.body === "{" && error.url === url && error.method === "GET"
        );
        fetch.mock.mockImplementation(async () => Promise.resolve(Response.json(false)));
        await context.assert.rejects(client.send({ url, returnType: Number }), {
            name: ResponseTypeError.name,
            method: "GET",
            status: 200,
            body: "false",
            url
        });
    });

    it("recognizes JSON backend errors but leaves server-specific XML untouched", async (context: TestContext) => {
        const xml = "<b>description</b> <u>example</u>";
        const fetch = context.mock.fn(async () => Promise.resolve(new Response(xml, { status: 503 })));
        const client = new TsFetch({ fetch });
        await context.assert.rejects(
            client.send({ url }),
            (error: unknown) => error instanceof HttpError && error.body === xml && !error.message.includes("example") && error.url === url
        );
        fetch.mock.mockImplementation(async () => Promise.resolve(Response.json({ message: "invalid" }, { status: 422 })));
        await context.assert.rejects(client.send({ url }), BackError);
    });
});
