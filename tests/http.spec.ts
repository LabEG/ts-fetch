import { BackError, HttpError, tfetch } from "../src/index.js";
import { type TestContext, after, before, describe, it } from "node:test";
import fastify from "fastify";

describe("TsFetch HTTP requests", () => {
    const server = fastify();

    before(async () => {
        server.route({
            method: ["POST", "PUT", "DELETE"],
            url: "/items",
            handler: (request, reply) => reply.send({ method: request.method, body: request.body })
        });
        server.get("/unauthorized", (_request, reply) => reply.code(401).send("Unauthorized"));
        server.get("/invalid", (_request, reply) => reply.code(422).send({ message: "Invalid item" }));
        server.get("/unavailable", (_request, reply) => reply.code(503).send("Unavailable"));
        await server.listen({ host: "127.0.0.1", port: 0 });
    });
    after(async () => server.close());

    for (const method of ["POST", "PUT"]) {
        it(`sends the JSON body with ${method}`, async (context: TestContext) => {
            const body = { id: 5, active: false };
            const result = await tfetch({ url: `${server.listeningOrigin}/items`, method, body, returnType: Object });
            context.assert.deepStrictEqual(result, { method, body });
        });
    }

    it("sends DELETE without a request body", async (context: TestContext) => {
        const result = await tfetch({ url: `${server.listeningOrigin}/items`, method: "DELETE", returnType: Object });
        context.assert.deepStrictEqual(result, { method: "DELETE" });
    });

    for (const [path, status, body, errorType] of [
        ["unauthorized", 401, "Unauthorized", HttpError],
        ["invalid", 422, JSON.stringify({ message: "Invalid item" }), BackError],
        ["unavailable", 503, "Unavailable", HttpError]
    ] as const) {
        it(`retains status and response body on ${status.toString()}`, async (context: TestContext) => {
            await context.assert.rejects(
                tfetch({ url: `${server.listeningOrigin}/${path}`, returnType: Object }),
                (error: unknown) => error instanceof errorType && error.status === status && error.body === body
            );
        });
    }
});
