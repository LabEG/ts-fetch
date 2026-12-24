import { after, before, describe, it } from "node:test";
import { DeserializationError } from "ts-serializable";
import { TestClass } from "./fixtures/TestClass.js";
import { assert } from "chai";
import { default as sFastify } from "fastify";
import { tfetch } from "../src/index.js";


// eslint-disable-next-line max-lines-per-function
describe("ts-fetch can work with classes", () => {
    const fastify = sFastify();
    let address: string;

    before(async () => {
        fastify.get("/class", (_req, reply) => reply
            .code(200)
            .header("Content-Type", "application/json")
            .send(JSON.stringify(new TestClass())));

        fastify.get("/class-error", (_req, reply) => reply
            .code(200)
            .header("Content-Type", "application/json")
            .send(JSON.stringify({

                // eslint-disable-next-line @typescript-eslint/no-misused-spread
                ...new TestClass(),
                ...{
                    stringProp: 789
                }
            })));

        fastify.get("/array", (_req, reply) => reply
            .code(200)
            .header("Content-Type", "application/json")
            .send(JSON.stringify([new TestClass()])));

        address = await fastify.listen({ host: "127.0.0.1", port: 0 });
    });

    it("ts-fetch can deserialize class", async () => {
        const result: TestClass = await tfetch({
            url: `${address}/class`,
            returnType: TestClass
        });

        assert.deepEqual(new TestClass(), result, "Result must be deep Equal to TestClass");
        assert.isTrue(result instanceof TestClass, "Result must be instance of TestClass");
    });

    it("ts-fetch propagates deserialization errors for invalid property types", async (context) => {
        await context.assert.rejects(
            tfetch({
                url: `${address}/class-error`,
                returnType: TestClass
            }),
            (error: unknown) => error instanceof DeserializationError &&
                error.path === "stringProp" &&
                error.expectedTypes.includes("String") &&
                error.actualType === "number"
        );
    });

    it("ts-fetch can deserialize array", async () => {
        const result: TestClass[] = await tfetch({
            url: `${address}/array`,
            returnType: [TestClass]
        });

        assert.deepEqual([new TestClass()], result, "Result must be deep Equal to TestClass");
        assert.isTrue(result[0] instanceof TestClass, "Result must be instance of TestClass");
    });

    after(async () => {
        await fastify.close();
    });
});
