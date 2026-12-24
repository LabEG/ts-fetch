import { type TestContext, describe, it } from "node:test";
import { CrudHttpRepository } from "../src/index.js";
import { TestClass } from "./fixtures/TestClass.js";

class TestRepository extends CrudHttpRepository<TestClass> {

    public override apiRoot = "/orgs/{org}/teams/{team}/users";

    protected override modelConstructor = TestClass;

}

describe("CrudHttpRepository URLs", () => {
    it("substitutes keys in order and encodes each key and ID separately", async (context: TestContext) => {
        const repository = new TestRepository();
        const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(Response.json(new TestClass())));

        await repository.getById("a/b", 2, 3);
        await repository.update(0, new TestClass(), "a/b", "x y");
        await repository.delete("?#%", 0, "{team}");

        context.assert.deepStrictEqual(fetchMock.mock.calls.map((call) => call.arguments[0]), [
            "/orgs/2/teams/3/users/a%2Fb",
            "/orgs/a%2Fb/teams/x%20y/users/0",
            "/orgs/0/teams/%7Bteam%7D/users/%3F%23%25"
        ]);
    });

    it("keeps the collection slash for nested and plain roots", async (context: TestContext) => {
        const repository = new TestRepository();
        const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(Response.json(new TestClass())));
        fetchMock.mock.mockImplementationOnce(async () => Promise.resolve(Response.json([])));

        await repository.getAll("a b", 3);
        repository.apiRoot = "https://example.test/users/";
        await repository.create(new TestClass());

        context.assert.strictEqual(fetchMock.mock.calls[0].arguments[0], "/orgs/a%20b/teams/3/users/");
        context.assert.strictEqual(fetchMock.mock.calls[1].arguments[0], "https://example.test/users/");
    });

    it("rejects missing and extra keys before calling fetch", async (context: TestContext) => {
        const repository = new TestRepository();
        const fetchMock = context.mock.method(globalThis, "fetch", async () => Promise.resolve(Response.json([])));

        await context.assert.rejects(repository.getById(1, 2), RangeError);
        await context.assert.rejects(repository.getAll(1, 2, 3), RangeError);
        context.assert.strictEqual(fetchMock.mock.callCount(), 0);
    });
});
